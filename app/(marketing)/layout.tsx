import Image from "next/image";
import Link from "next/link";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <NavBar />
      {children}
      <SiteFooter />
    </div>
  );
}

function NavBar() {
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-bg/80 backdrop-blur-md">
      <nav className="mx-auto flex w-full max-w-[1280px] items-center justify-between border-x border-line px-6 py-3.5 sm:px-10">
        <Link href="/" className="flex items-center">
          <Image
            className="h-[22px] w-auto dark:invert"
            src="/varis_logo.svg"
            alt="Varis"
            width={100}
            height={32}
            priority
          />
        </Link>
        <a
          href="#waitlist"
          className="border border-line px-4 py-2 font-mono text-[11px] tracking-[0.12em] text-fg/60 uppercase transition-colors hover:border-line-strong hover:text-fg"
        >
          Join the waitlist
        </a>
      </nav>
    </header>
  );
}

function SiteFooter() {
  return (
    <footer>
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 border-x border-line px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <div className="flex items-center gap-4">
          <Image
            className="h-[18px] w-auto mb-2 dark:invert"
            src="/varis_logo.svg"
            alt="Varis"
            width={100}
            height={32}
          />
          <span className="font-mono text-[11px] tracking-[0.12em] text-fg/40 uppercase">
            Sell to agents, everywhere
          </span>
        </div>
        <p className="font-mono text-[11px] tracking-[0.12em] text-fg/40 uppercase">
          © {new Date().getFullYear()} Varis
        </p>
      </div>
    </footer>
  );
}
