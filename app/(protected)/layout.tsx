import { Sidebar } from "@/app/_shared/components/sidebar";
import { Providers } from "./providers";

export default function ProtectedLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <div className="min-h-screen bg-fg/5 overflow-hidden p-2">
        <div className="flex h-full bg-bg rounded-2xl shadow-lg">
          <Sidebar />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </Providers>
  );
}
