import Link from "next/link";
import Image from "next/image";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <NavBar />
      {children}
    </div>
  );
}

function NavBar() {
  return (
    <nav className="flex w-full items-center justify-between px-6 py-3 sm:px-10 sticky top-0">
      <Link href="/" className="flex items-center">
        <Image
          className="h-6 w-auto dark:invert"
          src="/varis_logo.svg"
          alt="Varis"
          width={100}
          height={32}
          priority
        />
      </Link>
      {/* Dev navigation only: quick shortcut into the auth flow until real gating exists. */}
      <Link
        href="/sign-up"
        className="rounded-full bg-fg px-5 py-2 text-sm font-medium text-bg transition-colors hover:opacity-90"
      >
        Get started
      </Link>
    </nav>
  );
}
