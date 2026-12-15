"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    fetch("/api/telemetry/error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: error.message?.slice(0, 300) || "Unknown UI error",
        digest: error.digest || null,
        path: typeof window !== "undefined" ? window.location.pathname : "/",
      }),
    }).catch(() => {});
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#fafaf9] px-6 text-center text-zinc-950">
      <div className="max-w-md space-y-4 rounded-3xl border border-rose-200 bg-white p-8 shadow-xs">
        <span className="inline-block rounded-full bg-rose-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-rose-700">
          Unexpected Error
        </span>
        <h1 className="text-2xl font-extrabold">Something went wrong</h1>
        <p className="text-sm text-zinc-600">
          We&apos;ve logged this error for investigation. You can retry the action or return home.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-xl bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800 cursor-pointer"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-zinc-200 px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
