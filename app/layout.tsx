import type { Metadata, Viewport } from "next";
import { Geologica, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/app/_shared/components/toast";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// The brand's two faces. Geologica for all text, numbers included, set
// sharp through its SHRP axis (globals.css), so that axis ships with it.
// JetBrains Mono for code only. globals.css maps them to font-sans and
// font-mono.
const geologica = Geologica({
  variable: "--font-geologica",
  subsets: ["latin"],
  axes: ["SHRP"],
});

const jetBrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  weight: ["400", "500"],
  subsets: ["latin"],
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
      className={`${geologica.variable} ${jetBrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-screen flex flex-col">
        {children}
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}
