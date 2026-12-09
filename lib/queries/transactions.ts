import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { browserClient } from "@/lib/supabase/client";
import type {
  FailureReason,
  InvocationStatus,
} from "@/lib/queries/invocations";
import { transactionSkillsAction } from "@/app/a/(users)/transactions/actions";
import type { TransactionSkill } from "@/lib/skills/dashboard/transaction-skills";

// The ledger, read by the transactions page and by the recent-activity panel
// on the dashboard home.
//
// The rows go through the user-scoped browser client. RLS
// (transactions_select_own) is the only thing keeping one owner's money out of
// another's dashboard, so no row on this path may come from the admin client.
// The one exception is the skill a row was for, which RLS hides from both
// sides of a sale: it comes from a membership-checked server action
// (transactionSkillsAction) after the rows load.

export const TRANSACTIONS_PAGE_SIZE = 25;

export type TransactionType =
  | "topup"
  | "grant"
  | "invocation"
  | "earning"
  | "payout"
  | "transfer_in"
  | "transfer_out"
  | "reversal"
  | "skill_charge"
  | "skill_earning";

export type TransactionStatus = "hold" | "settled" | "failed";

export const TRANSACTION_TYPES: TransactionType[] = [
  "topup",
  "grant",
  "invocation",
  "earning",
  "payout",
  "transfer_in",
  "transfer_out",
  "reversal",
  "skill_charge",
  "skill_earning",
];

export const TRANSACTION_STATUSES: TransactionStatus[] = [
  "hold",
  "settled",
  "failed",
];

/**
 * The service embed is nullable on purpose. It is reached through the
 * invocation, and services_select_member only exposes a service to non-owners
 * while it is published — so a consumer reading history for a service that was
 * since disabled gets null here, not a row. Callers fall back to a generic
 * description rather than rendering an empty name.
 */
export interface TransactionRow {
  id: string;
  transaction_type: TransactionType;
  credits: number;
  gross_credits: number | null;
  fee_credits: number | null;
  status: TransactionStatus;
  invocation_id: string | null;
  parent_transaction_id: string | null;
  reversal_reason: string | null;
  /** Grants only. Null on a signup grant from before first-action grants. */
  grant_reason: GrantReason | null;
  created_at: string;
  held_at: string | null;
  completed_at: string | null;
  invocation: {
    id: string;
    status: InvocationStatus;
    failure_reason: FailureReason | null;
    /** Set by the provider while an accepted call runs. */
    progress_percent: number | null;
    service: { id: string; name: string } | null;
  } | null;
  parent: { id: string; transaction_type: TransactionType } | null;
  /**
   * The skill a skill charge or skill earning was for, or the one a reversal
   * of either undoes. Null on every other row, and when the lookup failed.
   */
  skill: TransactionSkill | null;
}

/** The row as PostgREST returns it, before the skill is attached. */
type LedgerRow = Omit<TransactionRow, "skill">;

const TRANSACTION_SELECT = `
  id, transaction_type, credits, gross_credits, fee_credits, status,
  invocation_id, parent_transaction_id, reversal_reason, grant_reason,
  created_at, held_at, completed_at,
  invocation:invocations (
    id, status, failure_reason, progress_percent,
    service:services ( id, name )
  ),
  parent:transactions!parent_transaction_id (
    id, transaction_type
  )
`;

export interface TransactionFilters {
  type: TransactionType | null;
  status: TransactionStatus | null;
}

/** Where the next page starts. Keyset, so it is a row, not an offset. */
export interface TransactionCursor {
  created_at: string;
  id: string;
}

export interface TransactionsPage {
  rows: TransactionRow[];
  hasNextPage: boolean;
  /** Cursor for the page after this one, or null at the end of the ledger. */
  nextCursor: TransactionCursor | null;
}

// --- Query keys --------------------------------------------------------------

export const transactionsPageQueryKey = (
  filters: TransactionFilters,
  cursor: TransactionCursor | null,
) =>
  [
    "transactions",
    "list",
    filters.type ?? "all",
    filters.status ?? "all",
    cursor?.id ?? "start",
  ] as const;

export const recentTransactionsQueryKey = ["transactions", "recent"] as const;

// --- Fetchers ----------------------------------------------------------------

/**
 * KEYSET, NOT OFFSET. A user paging back through their history while their
 * agents keep calling would otherwise see rows shift under them: every new
 * transaction pushes the window down by one, so a row gets read twice or
 * skipped entirely. Ordering by (created_at, id) and asking for everything
 * strictly after the last row read is stable no matter what arrives meanwhile.
 *
 * created_at alone is not unique — two invocations can land in the same
 * microsecond — so id breaks the tie and both go into the cursor.
 */
async function fetchTransactionsPage(
  filters: TransactionFilters,
  cursor: TransactionCursor | null,
): Promise<TransactionsPage> {
  const supabase = browserClient();

  const query = supabase
    .from("transactions")
    .select(TRANSACTION_SELECT)
    // One row past the page, so hasNextPage needs no count query.
    .limit(TRANSACTIONS_PAGE_SIZE + 1);

  if (filters.type) query.eq("transaction_type", filters.type);
  if (filters.status) query.eq("status", filters.status);

  if (cursor) {
    // Values are quoted: a timestamptz carries characters PostgREST would
    // otherwise read as filter syntax.
    query.or(
      `created_at.lt."${cursor.created_at}",` +
        `and(created_at.eq."${cursor.created_at}",id.lt."${cursor.id}")`,
    );
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (error) throw error;

  const all = (data ?? []) as unknown as LedgerRow[];
  const rows = await attachSkills(all.slice(0, TRANSACTIONS_PAGE_SIZE));
  const last = rows[rows.length - 1];

  return {
    rows,
    hasNextPage: all.length > TRANSACTIONS_PAGE_SIZE,
    nextCursor: all.length > TRANSACTIONS_PAGE_SIZE && last
      ? { created_at: last.created_at, id: last.id }
      : null,
  };
}

async function fetchRecentTransactions(
  limit: number,
): Promise<TransactionRow[]> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("transactions")
    .select(TRANSACTION_SELECT)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return attachSkills((data ?? []) as unknown as LedgerRow[]);
}

// --- Skills ------------------------------------------------------------------

const SKILL_TYPES: TransactionType[] = ["skill_charge", "skill_earning"];

/** A row about a skill sale: either side of one, or a reversal of either. */
export function isSkillRow(row: Pick<LedgerRow, "transaction_type" | "parent">) {
  return SKILL_TYPES.includes(row.transaction_type) ||
    (row.transaction_type === "reversal" &&
      row.parent !== null &&
      SKILL_TYPES.includes(row.parent.transaction_type));
}

/**
 * Looks up the skill behind every skill row in one call, and attaches it.
 *
 * A failed lookup leaves skill null rather than failing the ledger: the rows
 * and amounts are what matter, and every description falls back to generic
 * text. The server action's own error reporting sees the failure.
 */
async function attachSkills(rows: LedgerRow[]): Promise<TransactionRow[]> {
  const ids = rows.filter(isSkillRow).map((row) => row.id);
  let skills: TransactionSkill[] = [];
  if (ids.length > 0) {
    try {
      skills = await transactionSkillsAction(ids);
    } catch {
      skills = [];
    }
  }
  const byTransaction = new Map(skills.map((s) => [s.transactionId, s]));
  return rows.map((row) => ({ ...row, skill: byTransaction.get(row.id) ?? null }));
}

// --- Queries -----------------------------------------------------------------

/** While a call on screen is running, poll fast enough to show its progress. */
const RUNNING_POLL_MS = 5 * 1000;

function hasRunningCall(rows: TransactionRow[] | undefined): boolean {
  return rows?.some((row) => row.invocation?.status === "processing") ?? false;
}

/**
 * Holds settle within seconds, so the ledger is refetched on a slow poll while
 * it is on screen, and a fast one while a call on the page is running.
 * Keeping the previous page up during a fetch stops the table blanking every
 * time the user changes a filter or turns a page.
 */
export function transactionsPageQuery(
  filters: TransactionFilters,
  cursor: TransactionCursor | null,
) {
  return useQuery({
    queryKey: transactionsPageQueryKey(filters, cursor),
    queryFn: () => fetchTransactionsPage(filters, cursor),
    refetchInterval: (query) =>
      hasRunningCall(query.state.data?.rows) ? RUNNING_POLL_MS : 30 * 1000,
    staleTime: 15 * 1000,
    gcTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });
}

export function recentTransactionsQuery(limit: number) {
  return useQuery({
    queryKey: [...recentTransactionsQueryKey, limit] as const,
    queryFn: () => fetchRecentTransactions(limit),
    staleTime: 15 * 1000,
    refetchInterval: (query) =>
      hasRunningCall(query.state.data) ? RUNNING_POLL_MS : 60 * 1000,
  });
}

// --- Detail ------------------------------------------------------------------

export const transactionDetailQueryKey = (transactionId: string) =>
  ["transactions", transactionId, "detail"] as const;

/**
 * One row by id, for the detail panel.
 *
 * The panel is addressable by URL (?tx=…), and a reversal links to the row it
 * reverses — which is usually on a different page of a keyset list. Fetching
 * by id is what makes both work without holding the whole ledger in memory.
 */
async function fetchTransaction(
  transactionId: string,
): Promise<TransactionRow> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("transactions")
    .select(TRANSACTION_SELECT)
    .eq("id", transactionId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Transaction not found");
  const [row] = await attachSkills([data as unknown as LedgerRow]);
  return row;
}

/** A settled row never changes again, so this only polls while it is a hold. */
export function transactionDetailQuery(transactionId: string | null) {
  return useQuery({
    queryKey: transactionDetailQueryKey(transactionId ?? ""),
    queryFn: () => fetchTransaction(transactionId!),
    enabled: transactionId !== null,
    staleTime: 15 * 1000,
    gcTime: 60 * 1000,
    refetchInterval: (query) =>
      query.state.data?.status === "hold" ? 5 * 1000 : false,
  });
}

// --- Presentation ------------------------------------------------------------

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  topup: "Top-up",
  grant: "Grant",
  invocation: "Service call",
  earning: "Earning",
  payout: "Payout",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  reversal: "Reversal",
  skill_charge: "Skill purchase",
  skill_earning: "Skill earning",
};

export type GrantReason =
  | "first_publish"
  | "first_top_up"
  | "first_invocation"
  | "coupon";

/**
 * Why a grant was given, for the side panel. The table shows only "Free
 * credit", to keep rows short. A null reason is a signup grant from before
 * first-action grants.
 */
export function grantReasonLabel(reason: GrantReason | null): string {
  switch (reason) {
    case "first_publish":
      return "Your first published service";
    case "first_top_up":
      return "Your first top-up";
    case "first_invocation":
      return "Your first paid call";
    case "coupon":
      return "A coupon you redeemed";
    case null:
      return "Signing up";
  }
}

/**
 * What the row says it is, in words a user recognises.
 *
 * A reversal reads differently depending on which side it undoes: a consumer
 * whose charge was reversed got a refund, a provider whose earning was clawed
 * back did not. The parent row's type is the only thing that distinguishes
 * them, which is why it is embedded.
 */
export function transactionDescription(row: TransactionRow): string {
  const serviceName = row.invocation?.service?.name ?? null;
  const skillName = row.skill?.handle ?? row.skill?.name ?? null;
  // What a reversal undoes: a call or a skill sale.
  const subject = serviceName ?? skillName;

  switch (row.transaction_type) {
    case "topup":
      return "Credits purchased";
    case "grant":
      return "Free credit";
    case "invocation":
      return serviceName ?? "Service call";
    case "earning":
      return serviceName ? `Earned from ${serviceName}` : "Service earning";
    case "payout":
      return "Payout to bank account";
    case "transfer_in":
      return "Transferred in from earnings";
    case "transfer_out":
      return "Transferred out to credits";
    case "skill_charge":
      return skillName ?? "Skill purchase";
    case "skill_earning":
      return skillName ? `Earned from ${skillName}` : "Skill earning";
    case "reversal":
      if (
        row.parent?.transaction_type === "earning" ||
        row.parent?.transaction_type === "skill_earning"
      ) {
        return subject ? `Earning reversed — ${subject}` : "Earning reversed";
      }
      return subject ? `Refund — ${subject}` : "Refund";
  }
}
