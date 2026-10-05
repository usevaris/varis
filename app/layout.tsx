import type { Metadata } from "next";
import { Ubuntu, Ubuntu_Mono, Ubuntu_Sans } from "next/font/google";
import { Toaster } from "@/app/_shared/components/toast";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// Three faces from one family: Ubuntu for headings, Ubuntu Sans for body
// text, Ubuntu Mono for code. globals.css maps them to font-heading,
// font-sans, and font-mono.
const ubuntu = Ubuntu({
  variable: "--font-ubuntu",
  weight: ["400", "500", "700"],
  subsets: ["latin"],
});

const ubuntuSans = Ubuntu_Sans({
  variable: "--font-ubuntu-sans",
  subsets: ["latin"],
});

const ubuntuMono = Ubuntu_Mono({
  variable: "--font-ubuntu-mono",
  weight: ["400", "700"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Varis Protocol", template: "%s | Varis Protocol" },
  description: "The world's first machine transactions interface",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${ubuntu.variable} ${ubuntuSans.variable} ${ubuntuMono.variable} h-full antialiased`}
    >
      <body className="h-screen flex flex-col">
        {children}
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}
