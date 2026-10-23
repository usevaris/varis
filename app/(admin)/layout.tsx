import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/admin/gate";

// The admin portal's shell: outside (protected), so no sidebar and no React
// Query provider. The check here only redirects; the page checks again, and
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
        <header className="flex items-center justify-between border-b border-line px-6 py-3">
          <p className="text-sm font-medium">Varis admin</p>
          <Link
            href="/dashboard"
            className="text-xs text-fg/60 transition-colors hover:text-fg"
          >
            Dashboard
          </Link>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
