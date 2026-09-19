import { keepPreviousData } from "@tanstack/react-query";

// Shared by the agent and service request tables. Each page keeps its own
// query key (see agent.ts and services.ts); this holds what they have in common.

export type InvocationStatus = "processing" | "success" | "failed";

export const REQUESTS_PAGE_SIZE = 25;

export interface RequestsPage<T> {
  rows: T[];
  hasNextPage: boolean;
}

/**
 * Invocations land fast, so the table polls every 30s while it is on screen
 * (background tabs pause). gcTime is short so a page the user has left is
 * dropped from memory within a minute instead of piling up across agents and
 * services. Paging keeps the previous rows up until the next page arrives.
 */
export const REQUESTS_QUERY_OPTIONS = {
  refetchInterval: 30 * 1000,
  staleTime: 15 * 1000,
  gcTime: 60 * 1000,
  placeholderData: keepPreviousData,
} as const;

/** Range for a page, one row past its end so hasNextPage needs no count query. */
export function pageRange(page: number): [number, number] {
  const from = page * REQUESTS_PAGE_SIZE;
  return [from, from + REQUESTS_PAGE_SIZE];
}

export function toRequestsPage<T>(rows: T[]): RequestsPage<T> {
  return {
    rows: rows.slice(0, REQUESTS_PAGE_SIZE),
    hasNextPage: rows.length > REQUESTS_PAGE_SIZE,
  };
}
