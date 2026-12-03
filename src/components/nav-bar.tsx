"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import type { Market } from "@/core/types";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/suggest", label: "Suggest" },
  { href: "/journal", label: "Journal" },
  { href: "/settings", label: "Settings" },
];

export function NavBar({ market }: { market: Market }) {
  const pathname = usePathname();
  const router = useRouter();

  async function switchMarket(next: Market) {
    if (next === market) return;
    await fetch("/api/market", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ market: next }),
    });
    router.refresh();
  }

  return (
    <header className="border-b">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <Link href="/" className="inline-flex min-h-10 items-center gap-2 text-base font-semibold tracking-tight">
            {/* Aiyo, inline SVG so tile follows light/dark theme, otherwise dark tile disappear on dark page lah */}
            <svg viewBox="0 0 96 96" width="24" height="24" aria-hidden="true">
              <rect width="96" height="96" rx="22" className="fill-foreground" />
              <path
                d="M66 36C62 26 34 26 34 40C34 54 62 44 62 58C62 72 34 70 30 60"
                fill="none"
                strokeWidth="9"
                strokeLinecap="round"
                className="stroke-background"
              />
              <circle cx="70" cy="24" r="7" fill="#0a6cf0" />
            </svg>
            StockAI
          </Link>
          <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Main">
            {LINKS.map((l) => {
              const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:text-foreground",
                    active && "bg-muted font-medium text-foreground",
                  )}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-2">
        <div role="group" aria-label="Market" className="inline-flex rounded-lg border p-0.5 text-sm">
          {(["US", "MY"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMarket(m)}
              aria-pressed={market === m}
              className={cn(
                "rounded-md px-3 py-1 transition-colors",
                market === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "US" ? "US" : "Bursa"}
            </button>
          ))}
        </div>
        <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
