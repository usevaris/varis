import {
  Section,
  SectionError,
} from "@/app/(protected)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { type GrantCoupon, readGrantCoupons } from "@/lib/admin/grant-coupons";
import { GrantCouponsTable } from "./grant-coupons-table";
import { MintGrantCouponModal } from "./mint-grant-coupon-modal";

const TITLE = "Grant coupons";
const DESCRIPTION =
  "Credit for an 8-character code, up to $100. Each code pays once, to whoever redeems it first, before it expires.";

export async function GrantCouponsPanel({
  userId,
  limit,
}: {
  userId: string;
  limit: number;
}) {
  let rows: GrantCoupon[] | null = null;
  try {
    rows = await readGrantCoupons(userId, limit);
  } catch (error) {
    reportError(error, { where: "admin.grant_coupons", userId });
  }

  return (
    <Section
      title={TITLE}
      description={DESCRIPTION}
      action={<MintGrantCouponModal />}
    >
      {rows
        ? <GrantCouponsTable rows={rows} />
        : <SectionError>Could not load coupons.</SectionError>}
    </Section>
  );
}
