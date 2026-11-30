import { Sidebar } from "@/app/_shared/components/sidebar";
import { Providers } from "./providers";

export default function ProtectedLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <div className="min-h-screen bg-page overflow-hidden p-2">
        <div className="flex h-full border border-line bg-bg">
          <Sidebar />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </Providers>
  );
}
