import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { Disclaimer } from "@/components/disclaimer";
import { NavBar } from "@/components/nav-bar";
import { getMarket } from "@/lib/server";
import { NO_FLASH_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "StockAI",
  description: "A calm short list of stocks, with one label and one reason each.",
};

// The market comes from a cookie, so every page is rendered per request.
export const dynamic = "force-dynamic";

// children typed by hand (not LayoutProps) so `tsc` works before Next has generated its route types.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const market = await getMarket();
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {/* Runs before first paint so a dark-theme visitor never sees a white flash. */}
        <Script id="theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: NO_FLASH_SCRIPT }} />
        <NavBar market={market} />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t">
          <div className="mx-auto w-full max-w-5xl px-4 py-4">
            <Disclaimer />
          </div>
        </footer>
      </body>
    </html>
  );
}
