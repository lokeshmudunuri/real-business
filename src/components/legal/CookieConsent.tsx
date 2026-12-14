"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { Button } from "@/components/ui/button";

const CONSENT_KEY = "sc-cookie-consent";

export function CookieConsent({
  umamiId,
  umamiUrl,
}: {
  umamiId?: string;
  umamiUrl?: string;
}) {
  const [consent, setConsent] = useState<"essential" | "all" | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe mounted flag
    setMounted(true);
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      if (saved === "essential" || saved === "all") {
        setConsent(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  function choose(choice: "essential" | "all") {
    try {
      localStorage.setItem(CONSENT_KEY, choice);
      document.cookie = `sc_consent=${choice}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore
    }
    setConsent(choice);
  }

  return (
    <>
      {consent === "all" && umamiId && umamiUrl ? (
        <Script src={umamiUrl} data-website-id={umamiId} strategy="afterInteractive" />
      ) : null}

      {mounted && consent === null ? (
        <div
          role="dialog"
          aria-label="Cookie preferences"
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-2xl border border-zinc-200 bg-white p-4 shadow-xl sm:flex sm:items-center sm:justify-between sm:gap-4"
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            We use essential cookies for authentication and session security. Optional analytics help us improve StampCraft. See our{" "}
            <Link href="/cookies" className="font-semibold text-zinc-950 underline">
              Cookie Policy
            </Link>
            .
          </p>
          <div className="mt-3 flex shrink-0 items-center gap-2 sm:mt-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => choose("essential")}
            >
              Essential only
            </Button>
            <Button size="sm" onClick={() => choose("all")}>
              Accept all
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
