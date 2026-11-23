import { CookieNotice } from "./_components/cookie-notice";
import { SiteFooter } from "./_components/site-footer";
import { SiteSidebar } from "./_components/site-sidebar";
import "./site.css";

/**
 * The website's frame: the sidebar on the left and the page in a ruled main
 * column, then the footer across the whole frame, under both. On a phone the
 * sidebar becomes a header with a menu. Always light; see site.css.
 */
export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    // shrink-0: the root layout's body is a fixed-height flex column, which
    // would otherwise squeeze this to the window's height.
    <div className="site min-h-screen shrink-0">
      <div className="mx-auto max-w-[82rem] lg:px-6 xl:px-10">
        <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
          <SiteSidebar />
          <div className="site-tick-right site-tick-end min-h-screen min-w-0 lg:border-r lg:border-line">
            {children}
          </div>
        </div>
        <SiteFooter />
      </div>
      <CookieNotice />
    </div>
  );
}
