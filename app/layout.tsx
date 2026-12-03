import type { Metadata, Viewport } from "next";
import { Geologica } from "next/font/google";
import { Toaster } from "@/app/_shared/components/toast";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// The brand's two faces. Geologica for all text, numbers included, set
// sharp through its SHRP axis (globals.css), so that axis ships with it.
// Code is set in Menlo, a system font, so nothing downloads for it
// (globals.css, --font-mono). globals.css maps Geologica to font-sans.
const geologica = Geologica({
  variable: "--font-geologica",
  subsets: ["latin"],
  axes: ["SHRP"],
});

export const metadata: Metadata = {
  title: { default: "Varis Protocol", template: "%s | Varis Protocol" },
  description: "The world's first machine transactions interface",
};

// Signal orange, for the browser chrome that takes a colour.
export const viewport: Viewport = {
  themeColor: "#FF5B14",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geologica.variable} h-full antialiased`}
    >
      <body className="min-h-screen flex flex-col">
        {children}
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}
