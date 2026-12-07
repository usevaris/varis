"use client";

import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import { useState } from "react";
import { Badge } from "@/app/_shared/components/badge";
import { Button } from "@/app/_shared/components/button";
import { ConfirmModal } from "@/app/_shared/components/confirm-modal";
import {
  CopyableText,
  MetadataItem,
} from "@/app/_shared/components/metadata-item";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { showToast } from "@/app/_shared/components/toast";
import { creditsToUsdDecimal, creditToUsd } from "@/lib/money";
import { serviceCategoriesQuery } from "@/lib/queries/agent";
import {
  useDeprecateSkill,
  useDisconnectSkillRepository,
  useSkillDetail,
} from "@/lib/queries/skills";
import type { SkillDetail } from "@/lib/skills/dashboard/dashboard";
import { SkillLinkRequestNotice } from "./link-requests";
import { SkillReviews } from "./skill-reviews";
import { SkillVersions } from "./skill-versions";
import { skillState } from "./skills-table";
import { DateTime } from "@/app/_shared/components/date-time";

// One skill: how agents name and install it, its figures, its versions, and
// what agents reported after using it. Actions depend on its source: a
// dashboard skill can be retired here; a repository skill can be handed back
// to the dashboard (L4), and is retired by deleting its folder.
export function SkillDetailView({ skillId }: { skillId: string }) {
  const { data: skill, isPending, isError } = useSkillDetail(skillId);

  if (isPending) return <DetailSkeleton />;
  if (isError) {
    return <p className="p-6 text-sm text-danger">Could not load the skill.</p>;
  }
  if (!skill) {
    return (
      <p className="p-6 text-sm text-fg/70">
        No skill here. It may belong to another workspace.
      </p>
    );
  }

  const state = skillState(skill);
  return (
    <div className="px-6 pb-16 h-full flex flex-col overflow-y-auto">
      <div className="sticky top-0 bg-bg z-50 py-3 flex items-center justify-between gap-4">
        <StickyHeaderHeight />
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-medium truncate">{skill.name}</h1>
          {state.label !== "Live" && (
            <Badge tone={state.tone === "danger" ? "critical" : "warning"}>
              {state.label}
            </Badge>
          )}
        </div>
        <SkillActions skill={skill} />
      </div>

      {skill.linkRequest && (
        <div className="pt-2">
          <SkillLinkRequestNotice request={skill.linkRequest} />
        </div>
      )}
      <div className="flex flex-col gap-14 pb-10">
        <SkillMetadata skill={skill} />
        <SkillVersions versions={skill.versions} />
        <SkillReviews reviews={skill.reviews} />
      </div>
    </div>
  );
}

function SkillMetadata({ skill }: { skill: SkillDetail }) {
  const { data: categories } = serviceCategoriesQuery();
  const labels = skill.categories
    .map((slug) => categories?.find((c) => c.slug === slug)?.label ?? slug)
    .join(", ");

  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-6 pt-4 sm:grid-cols-4">
      <MetadataItem label="Handle">
        {skill.handle
          ? <CopyableText value={skill.handle} />
          : "Pick a handle on Skills"}
      </MetadataItem>
      <MetadataItem label="Last updated">
        <DateTime value={skill.updatedAt} />
      </MetadataItem>
      <MetadataItem label="ID">
        <CopyableText value={skill.id} />
      </MetadataItem>
      <MetadataItem label="Source">
        {skill.repository ?? "Dashboard"}
      </MetadataItem>

      <MetadataItem label="Install price (USD)">
        {skill.priceCredits === 0 ? "Free" : creditToUsd(skill.priceCredits)}
      </MetadataItem>
      <MetadataItem label="Installs">{skill.liveInstalls}</MetadataItem>
      <MetadataItem label="Earned (USD)">
        {creditsToUsdDecimal(skill.earnedCredits)}
      </MetadataItem>
      <MetadataItem label="Categories">{labels || "None"}</MetadataItem>

      <div className="sm:col-span-4">
        <MetadataItem label="Description">{skill.description}</MetadataItem>
      </div>
    </div>
  );
}

function SkillActions({ skill }: { skill: SkillDetail }) {
  const [confirming, setConfirming] = useState<
    "deprecate" | "disconnect" | null
  >(null);
  const deprecate = useDeprecateSkill();
  const disconnect = useDisconnectSkillRepository();
  const close = () => setConfirming(null);
  const onError = (error: Error) => showToast("error", error.message);

  if (skill.deprecated) return null;
  return (
    <>
      {skill.repository
        ? (
          <Button
            variant="secondary"
            onClick={() => setConfirming("disconnect")}
          >
            Disconnect repository
          </Button>
        )
        : (
          <Button
            variant="secondary"
            onClick={() => setConfirming("deprecate")}
          >
            Deprecate
          </Button>
        )}

      <ConfirmModal
        open={confirming === "deprecate"}
        onClose={close}
        tone="danger"
        title={`Deprecate ${skill.name}?`}
        description="Agents that have it keep their version. Nobody new can install it, and it leaves search. You can't undo this here."
        confirmLabel="Deprecate"
        isLoading={deprecate.isPending}
        onConfirm={() =>
          deprecate.mutate(skill.id, {
            onError,
            onSuccess: () => {
              close();
              showToast("success", `${skill.name} is deprecated.`);
            },
          })}
      />
      <ConfirmModal
        open={confirming === "disconnect"}
        onClose={close}
        title={`Disconnect ${skill.repository}?`}
        description="The skill moves to the dashboard with its versions and installs. Later pushes from the repository fail for it until you approve the repository again."
        confirmLabel="Disconnect"
        isLoading={disconnect.isPending}
        onConfirm={() =>
          disconnect.mutate(skill.id, {
            onError,
            onSuccess: () => {
              close();
              showToast("success", `${skill.name} is on the dashboard now.`);
            },
          })}
      />
    </>
  );
}

function DetailSkeleton() {
  return (
    <div className="px-6 py-3 flex flex-col gap-6">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
