import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { AdminTabs } from "./admin/_components/admin-tabs";

// The admin portal's shell: outside (protected), so no sidebar and no React
// Query provider. The check here only redirects; each page checks again, and
// the database checks every read.

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/">) {
  await requirePlatformAdmin();

  return (
    <div className="min-h-screen bg-page p-2">
      <div className="flex min-h-[calc(100vh-1rem)] flex-col border border-line bg-bg">
        <header className="sticky top-0 z-10 flex items-center gap-6 border-b border-line bg-bg px-6 py-2">
          <p className="shrink-0 text-base font-semibold">Varis admin</p>
          <AdminTabs />
          <Link
            href="/dashboard"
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
