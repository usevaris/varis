import Link from "next/link";
import { getLogo } from "@/lib/brand";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 py-12">
      <Link href="/" className="mb-10" aria-label="Varis home">
        {getLogo()}
      </Link>
      {children}
    </div>
  );
}
