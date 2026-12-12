"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldAlert, Sparkles } from "lucide-react";

interface AdminOverview {
  stats: {
    totalBusinesses: number;
    totalCustomers: number;
    totalCards: number;
    totalTransactions: number;
    totalRedemptions: number;
  };
  businesses: Array<{
    id: string;
    slug: string;
    name: string;
    category: string;
    timezone: string;
    status: string;
    created_at: string;
  }>;
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/overview")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) {
          setError(json?.error || "Access denied");
        } else {
          setData(json);
        }
      })
      .catch(() => setError("Could not load platform overview."));
  }, []);

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 font-extrabold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
              <Sparkles className="h-4 w-4" />
            </span>
            StampCraft Admin
          </Link>
          <Link href="/dashboard" className="text-xs font-semibold underline">
            Merchant Dashboard
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {error ? (
          <div className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-6 text-sm font-semibold text-red-700">
            <ShieldAlert className="h-5 w-5 shrink-0" />
            {error}
          </div>
        ) : !data ? (
          <p className="text-sm text-zinc-500">Loading platform statistics…</p>
        ) : (
          <div className="space-y-8">
            <div className="grid gap-4 sm:grid-cols-5">
              {[
                ["Businesses", data.stats.totalBusinesses],
                ["Customers", data.stats.totalCustomers],
                ["Cards", data.stats.totalCards],
                ["Transactions", data.stats.totalTransactions],
                ["Redemptions", data.stats.totalRedemptions],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="rounded-2xl border border-zinc-200 bg-white p-5"
                >
                  <p className="text-xs font-semibold uppercase text-zinc-500">{label}</p>
                  <p className="mt-1 text-2xl font-extrabold">{val}</p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-6">
              <h2 className="text-base font-bold">Registered Businesses</h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
                    <tr>
                      <th className="py-2">Name</th>
                      <th className="py-2">Category</th>
                      <th className="py-2">Timezone</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.businesses.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 font-semibold">{b.name}</td>
                        <td className="py-2.5 text-zinc-600">{b.category}</td>
                        <td className="py-2.5 text-zinc-600">{b.timezone}</td>
                        <td className="py-2.5 capitalize">{b.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
