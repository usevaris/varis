import { Sidebar } from "@/app/_shared/components/sidebar";
import { Providers } from "./providers";

export default function ProtectedLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      {/* Plain, as the website is: no box around the page. The sidebar
          carries the frame, between two lines in its own margin. */}
      <div className="flex h-dvh overflow-hidden bg-bg">
        <Sidebar />
        <main className="min-w-0 flex-1 h-full">{children}</main>
      </div>
    </Providers>
  );
}
