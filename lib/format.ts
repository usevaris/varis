import { CREDITS_PER_USD } from "@/lib/constants";

const usd = (display: "none" | "code" | "symbol" = "code") =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currencyDisplay: display === "none" ? undefined : display,
    currency: "USD",
    minimumFractionDigits: 2,
    // One credit is $0.0001, so four places keeps every price exact.
    maximumFractionDigits: 4,
  });

export function formatCreditsAsUsd(
  credits: number,
  display: "none" | "code" | "symbol" = "code",
): string {
  return usd(display).format(credits / CREDITS_PER_USD);
}

export function formatDateTime(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
