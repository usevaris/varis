import { StickyHeaderHeight } from "@/app/_shared/components/sticky-header-height";
import type { Metadata } from "next";
import Link from "next/link";
import { FrameTicks } from "@/app/_shared/components/frame-ticks";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { AdminTabs } from "./admin/_components/admin-tabs";

// The admin portal's shell: outside (sidebar), so no sidebar and no React
// Query provider. The check here only redirects; each page checks again, and
// the database checks every read.

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/">) {
  await requirePlatformAdmin();

  return (
    // The website's frame, as the dashboard has: no box, the portal in one
    // column between two full-height lines, each ticked at its ends.
    <div className="min-h-screen bg-bg px-20">
      <div className="relative flex min-h-screen flex-col border-x border-line">
        <FrameTicks />
        <header className="sticky top-0 z-30 flex items-center gap-10 bg-bg px-10 py-2">
          <StickyHeaderHeight />
          <p className="shrink-0 text-base font-semibold">Varis admin</p>
          <AdminTabs />
          <Link
            href="/a/dashboard"
            className="ml-auto shrink-0 bg-accent hover:opacity-80 text-sm text-black px-3 py-1 transition-colors"
          >
            Dashboard
          </Link>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
