import { CookieNotice } from "./_components/cookie-notice";
import { EarlyAccessBanner } from "./_components/early-access-banner";
import { SiteFooter } from "./_components/site-footer";
import { SiteNav } from "./_components/site-nav";
import "./site.css";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    // shrink-0: the root layout's body is a fixed-height flex column, which
    // would otherwise squeeze this to the window's height and collapse the
    // early access band, the one child with overflow hidden, to nothing.
    <div className="site flex min-h-screen shrink-0 flex-col">
      <EarlyAccessBanner />
      <SiteNav />
      {children}
      <SiteFooter />
      <CookieNotice />
    </div>
  );
}
