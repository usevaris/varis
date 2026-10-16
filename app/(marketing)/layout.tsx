import { CookieNotice } from "./_components/cookie-notice";
import { EarlyAccessBanner } from "./_components/early-access-banner";
import { SiteFooter } from "./_components/site-footer";
import { SiteNav } from "./_components/site-nav";
import "./site.css";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="site flex min-h-screen flex-col">
      <EarlyAccessBanner />
      <SiteNav />
      {children}
      <SiteFooter />
      <CookieNotice />
    </div>
  );
}
