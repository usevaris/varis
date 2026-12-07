import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase/admin";

// What /a/skills shows and does: the steps to start publishing, the owner's
// skills, one skill's versions, figures, and reviews, and retiring a
// dashboard skill. Approving and declining source links, and disconnecting
// a repository, live in source-links.ts.
//
// Read on service_role, because the page needs rows members can't read
// through RLS: the repository names (github_deliveries), the GitHub identity
// on the user (auth.identities), and the seller-side figures, which only the
// membership-checked functions return. Every read is scoped to the actor's
// owner, which resolveActor took from the session.

type Actor = { userId: string; ownerId: string };

// OVERVIEW -----------------------------------------------------------------------

/** Where the owner stands with publishing from GitHub. */
export type SetupState = {
  /** The owner's handle, the first half of every `owner/name`. */
  slug: string | null;
  /** The signed-in user linked a GitHub account, so their pushes publish. */
  githubLinked: boolean;
  /** GitHub accounts the publishing app is installed on for this owner. */
  installations: { login: string; suspended: boolean }[];
};

export type SkillSummary = {
  id: string;
  name: string;
  handle: string | null;
  description: string;
  priceCredits: number;
  deprecated: boolean;
  /** `owner/repo` when a repository publishes it; null for the dashboard. */
  repository: string | null;
  latestVersion:
    | { number: number; status: VersionStatus; createdAt: string }
    | null;
  /** Installs on any version now. */
  liveInstalls: number;
  earnedCredits: number;
  updatedAt: string;
};

export type LinkRequest = {
  id: number;
  skillId: string;
  skillName: string;
  repository: string;
  createdAt: string;
};

export type SkillsOverview = {
  setup: SetupState;
  linkRequests: LinkRequest[];
  skills: SkillSummary[];
};

export type VersionStatus = "approved" | "held" | "blocked";

type SkillRow = {
  id: string;
  name: string;
  description: string;
  price_credits: number;
  deprecated_at: string | null;
  github_repository_id: number | null;
  updated_at: string;
};

const SKILL_COLUMNS =
  "id, name, description, price_credits, deprecated_at, github_repository_id, updated_at";

export async function skillsOverview(actor: Actor): Promise<SkillsOverview> {
  const db = adminClient();
  const [setup, skills] = await Promise.all([
    setupState(db, actor),
    read(
      db.from("skills").select(SKILL_COLUMNS).eq("owner_id", actor.ownerId)
        .order("name")
        .overrideTypes<SkillRow[], { merge: false }>(),
      "skills",
    ),
  ]);
  const skillIds = skills.map((s) => s.id);

  const [versions, repositories, requests, stats] = await Promise.all([
    skillIds.length
      ? read(
        db.from("skill_versions").select("skill_id, number, status, created_at")
          .in("skill_id", skillIds)
          .overrideTypes<
            {
              skill_id: string;
              number: number;
              status: VersionStatus;
              created_at: string;
            }[],
            { merge: false }
          >(),
        "skill_versions",
      )
      : [],
    repositoryNames(
      db,
      actor.ownerId,
      skills.map((s) => s.github_repository_id),
    ),
    skillIds.length
      ? read(
        db.from("skill_link_requests").select(
          "id, skill_id, github_delivery_id, created_at",
        )
          .in("skill_id", skillIds).eq("status", "pending").order("created_at")
          .overrideTypes<
            {
              id: number;
              skill_id: string;
              github_delivery_id: string;
              created_at: string;
            }[],
            { merge: false }
          >(),
        "skill_link_requests",
      )
      : [],
    installStats(db, actor, null),
  ]);

  const latest = new Map<string, SkillSummary["latestVersion"]>();
  for (const v of versions) {
    const current = latest.get(v.skill_id);
    if (!current || v.number > current.number) {
      latest.set(v.skill_id, {
        number: v.number,
        status: v.status,
        createdAt: v.created_at,
      });
    }
  }

  const requestRepositories = await deliveryRepositories(
    db,
    requests.map((r) => r.github_delivery_id),
  );
  const names = new Map(skills.map((s) => [s.id, s.name]));

  return {
    setup,
    linkRequests: requests.map((r) => ({
      id: r.id,
      skillId: r.skill_id,
      skillName: names.get(r.skill_id) ?? r.skill_id,
      repository: requestRepositories.get(r.github_delivery_id) ??
        "a repository",
      createdAt: r.created_at,
    })),
    skills: skills.map((s) => {
      const figures = stats.bySkill.get(s.id);
      return {
        id: s.id,
        name: s.name,
        handle: setup.slug ? `${setup.slug}/${s.name}` : null,
        description: s.description,
        priceCredits: s.price_credits,
        deprecated: s.deprecated_at !== null,
        repository: s.github_repository_id
          ? repositories.get(s.github_repository_id) ?? "a repository"
          : null,
        latestVersion: latest.get(s.id) ?? null,
        liveInstalls: figures?.liveInstalls ?? 0,
        earnedCredits: figures?.earnedCredits ?? 0,
        updatedAt: s.updated_at,
      };
    }),
  };
}

async function setupState(
  db: SupabaseClient,
  actor: Actor,
): Promise<SetupState> {
  const [owner, user, installations] = await Promise.all([
    read(
      db.from("owners").select("slug").eq("id", actor.ownerId).single()
        .overrideTypes<{ slug: string | null }, { merge: false }>(),
      "owners",
    ),
    db.auth.admin.getUserById(actor.userId),
    read(
      db.from("github_installations").select("account_login, suspended_at")
        .eq("owner_id", actor.ownerId).is("removed_at", null).order(
          "created_at",
        )
        .overrideTypes<
          { account_login: string; suspended_at: string | null }[],
          { merge: false }
        >(),
      "github_installations",
    ),
  ]);
  if (user.error) {
    throw new Error(`auth user read failed: ${user.error.message}`);
  }

  return {
    slug: owner.slug,
    githubLinked: (user.data.user?.identities ?? []).some((i) =>
      i.provider === "github"
    ),
    installations: installations.map((i) => ({
      login: i.account_login,
      suspended: i.suspended_at !== null,
    })),
  };
}

// ONE SKILL ----------------------------------------------------------------------

export type VersionDetail = {
  id: string;
  number: number;
  status: VersionStatus;
  tier: "free" | "qualifying" | "overhaul" | null;
  /** How much changed from the version before, in basis points. */
  changeBasisPoints: number | null;
  licence: string | null;
  createdAt: string;
  liveInstalls: number;
  earnedCredits: number;
  /** Checks for an update made on this version: an estimate of use. */
  usageCount: number;
};

export type Review = {
  id: string;
  versionNumber: number;
  createdAt: string;
  failures: number;
  workaroundsApplied: number;
  userExchanges: number;
  usageTokens: number | null;
  usageMicroUsd: number | null;
  whatWorks: string | null;
  needsImprovement: string | null;
  notUsed: string | null;
};

export type SkillDetail = SkillSummary & {
  categories: string[];
  linkRequest: LinkRequest | null;
  versions: VersionDetail[];
  reviews: Review[];
};

/** One of the owner's skills, or null when the owner has none with that ID. */
export async function skillDetail(
  actor: Actor,
  skillId: string,
): Promise<SkillDetail | null> {
  const overview = await skillsOverview(actor);
  const summary = overview.skills.find((s) => s.id === skillId);
  if (!summary) return null;

  const db = adminClient();
  const [versions, categories, stats, usage, reviews] = await Promise.all([
    read(
      db.from("skill_versions")
        .select(
          "id, number, status, tier, change_basis_points, license_spdx_id, license_file, created_at",
        )
        .eq("skill_id", skillId).order("number", { ascending: false })
        .overrideTypes<{
          id: string;
          number: number;
          status: VersionStatus;
          tier: VersionDetail["tier"];
          change_basis_points: number | null;
          license_spdx_id: string | null;
          license_file: string | null;
          created_at: string;
        }[], { merge: false }>(),
      "skill_versions",
    ),
    read(
      db.from("skill_category_assignments").select("category_slug").eq(
        "skill_id",
        skillId,
      )
        .overrideTypes<{ category_slug: string }[], { merge: false }>(),
      "skill_category_assignments",
    ),
    installStats(db, actor, skillId),
    rpc<{ skill_version_id: string; usage_count: number }[]>(
      db,
      "skill_version_usage",
      { arg_skill_id: skillId, arg_user_id: actor.userId },
    ),
    rpc<{
      review_id: string;
      version_number: number;
      created_at: string;
      failures: number;
      workarounds_applied: number;
      user_exchanges: number;
      usage_tokens: number | null;
      usage_micro_usd: number | null;
      what_works: string | null;
      needs_improvement: string | null;
      not_used: string | null;
    }[]>(db, "skill_reviews_for_creator", {
      arg_skill_id: skillId,
      arg_user_id: actor.userId,
    }),
  ]);
  const usageByVersion = new Map(
    usage.map((u) => [u.skill_version_id, Number(u.usage_count)]),
  );

  return {
    ...summary,
    categories: categories.map((c) => c.category_slug).sort(),
    linkRequest: overview.linkRequests.find((r) => r.skillId === skillId) ??
      null,
    versions: versions.map((v) => {
      const figures = stats.byVersion.get(v.id);
      return {
        id: v.id,
        number: v.number,
        status: v.status,
        tier: v.tier,
        changeBasisPoints: v.change_basis_points,
        licence: v.license_spdx_id ?? (v.license_file ? "custom" : null),
        createdAt: v.created_at,
        liveInstalls: figures?.liveInstalls ?? 0,
        earnedCredits: figures?.earnedCredits ?? 0,
        usageCount: usageByVersion.get(v.id) ?? 0,
      };
    }),
    reviews: reviews.map((r) => ({
      id: r.review_id,
      versionNumber: r.version_number,
      createdAt: r.created_at,
      failures: r.failures,
      workaroundsApplied: r.workarounds_applied,
      userExchanges: r.user_exchanges,
      usageTokens: r.usage_tokens === null ? null : Number(r.usage_tokens),
      usageMicroUsd: r.usage_micro_usd === null
        ? null
        : Number(r.usage_micro_usd),
      whatWorks: r.what_works,
      needsImprovement: r.needs_improvement,
      notUsed: r.not_used,
    })),
  };
}

// RETIRING ----------------------------------------------------------------------

export type DeprecateResult = { ok: true } | {
  ok: false;
  reason: "not_found" | "linked" | "forbidden";
};

/**
 * Retires a dashboard skill: agents that have it keep it, nobody new can
 * install it. A repository skill is retired by deleting its folder instead.
 */
export async function deprecateSkill(
  actor: Actor,
  skillId: string,
): Promise<DeprecateResult> {
  const { data, error } = await adminClient().rpc("deprecate_skill", {
    arg_skill_id: skillId,
    arg_user_id: actor.userId,
  });
  if (error) {
    if (error.code === "42501") return { ok: false, reason: "forbidden" };
    if (error.message === "skill_linked_to_repository") {
      return { ok: false, reason: "linked" };
    }
    throw new Error(`deprecate_skill failed: ${error.code}`);
  }
  return data ? { ok: true } : { ok: false, reason: "not_found" };
}

// SHARED READS -------------------------------------------------------------------

type Figures = { liveInstalls: number; earnedCredits: number };

/**
 * skill_install_stats, summed over every day: installs on each version now
 * (arrivals less departures) and what each earned. Self-purchases count too;
 * the creator's own agents are installs like any other here.
 */
async function installStats(
  db: SupabaseClient,
  actor: Actor,
  skillId: string | null,
): Promise<{ bySkill: Map<string, Figures>; byVersion: Map<string, Figures> }> {
  const rows = await rpc<{
    skill_id: string;
    skill_version_id: string;
    installs: number;
    updates: number;
    departures: number;
    earned_credits: number;
  }[]>(db, "skill_install_stats", {
    arg_owner_id: actor.ownerId,
    arg_user_id: actor.userId,
    arg_skill_id: skillId,
  });

  const bySkill = new Map<string, Figures>();
  const byVersion = new Map<string, Figures>();
  const add = (
    map: Map<string, Figures>,
    key: string,
    live: number,
    earned: number,
  ) => {
    const current = map.get(key) ?? { liveInstalls: 0, earnedCredits: 0 };
    map.set(key, {
      liveInstalls: current.liveInstalls + live,
      earnedCredits: current.earnedCredits + earned,
    });
  };
  for (const r of rows) {
    const live = Number(r.installs) + Number(r.updates) - Number(r.departures);
    add(bySkill, r.skill_id, live, Number(r.earned_credits));
    add(byVersion, r.skill_version_id, live, Number(r.earned_credits));
  }
  return { bySkill, byVersion };
}

/** `owner/repo` for each repository, from the owner's newest push from it. */
async function repositoryNames(
  db: SupabaseClient,
  ownerId: string,
  repositoryIds: (number | null)[],
): Promise<Map<number, string>> {
  const ids = [
    ...new Set(repositoryIds.filter((id): id is number => id !== null)),
  ];
  if (ids.length === 0) return new Map();
  const rows = await read(
    db.from("github_deliveries").select("repository_id, repository_full_name")
      .eq("owner_id", ownerId).in("repository_id", ids).order("received_at", {
        ascending: false,
      })
      .overrideTypes<
        { repository_id: number; repository_full_name: string }[],
        { merge: false }
      >(),
    "github_deliveries",
  );
  const names = new Map<number, string>();
  for (const r of rows) {
    if (!names.has(r.repository_id)) {
      names.set(r.repository_id, r.repository_full_name);
    }
  }
  return names;
}

/** `owner/repo` for each push. */
async function deliveryRepositories(
  db: SupabaseClient,
  deliveryIds: string[],
): Promise<Map<string, string>> {
  if (deliveryIds.length === 0) return new Map();
  const rows = await read(
    db.from("github_deliveries").select("id, repository_full_name").in(
      "id",
      deliveryIds,
    )
      .overrideTypes<
        { id: string; repository_full_name: string }[],
        { merge: false }
      >(),
    "github_deliveries",
  );
  return new Map(rows.map((r) => [r.id, r.repository_full_name]));
}

/** A typed read's rows, or a thrown error naming the table. */
async function read<T>(
  query: PromiseLike<{ data: T | null; error: { code?: string } | null }>,
  table: string,
): Promise<T> {
  const { data, error } = await query;
  if (error || data === null) {
    throw new Error(`${table} read failed: ${error?.code}`);
  }
  return data;
}

async function rpc<T>(
  db: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.code} ${error.message}`);
  return (data ?? []) as T;
}
