"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ShieldAlert, Sparkles, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface AccountResponse {
  account: {
    id: string;
    email: string;
    displayName: string;
    phone: string;
    createdAt: string | null;
  };
  subscriptions: Array<{
    businessId: string;
    businessName: string;
    role: string;
    plan: string;
    status: string;
    currentPeriodEnd?: string | null;
  }>;
}

export default function AccountPage() {
  const [data, setData] = useState<AccountResponse | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me/account")
      .then((r) => {
        if (r.status === 401) {
          window.location.href = "/login";
          return null;
        }
        return r.json();
      })
      .then((json: AccountResponse | null) => {
        if (json?.account) {
          setData(json);
          setDisplayName(json.account.displayName || "");
          setPhone(json.account.phone || "");
        }
      });
  }, []);

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    const res = await fetch("/api/me/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName, phone }),
    });
    const j = await res.json().catch(() => null);
    setSaving(false);
    if (res.ok) {
      setStatus("Account details updated.");
    } else {
      setStatus(j?.error || "Could not update account.");
    }
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (deleteConfirm !== "DELETE") {
      setStatus("Type DELETE exactly to confirm account deletion.");
      return;
    }
    setDeleting(true);
    setStatus(null);
    const res = await fetch("/api/me/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    });
    const j = await res.json().catch(() => null);
    setDeleting(false);
    if (res.ok) {
      window.location.href = "/";
    } else {
      setStatus(j?.error || "Could not delete account.");
    }
  }

  return (
    <div className="min-h-screen bg-[#fafaf9] text-zinc-950">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 font-extrabold text-lg">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
              <Sparkles className="h-4 w-4" />
            </span>
            StampCraft
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-1.5 text-sm font-semibold hover:bg-zinc-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Dashboard
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <div className="flex items-center gap-2">
          <UserCog className="h-6 w-6" />
          <h1 className="text-2xl font-extrabold">Account &amp; Subscriptions</h1>
        </div>

        {status ? (
          <div className="rounded-xl border border-lime-300 bg-lime-50 px-4 py-2.5 text-sm font-medium text-zinc-900">
            {status}
          </div>
        ) : null}

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-bold">Profile Details</h2>
            <form onSubmit={saveAccount} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-500">
                  Email
                </label>
                <Input disabled value={data?.account.email || ""} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-500">
                  Display Name
                </label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-500">
                  Phone Number
                </label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </div>
              <Button type="submit" disabled={saving || !data} className="w-full">
                {saving ? "Saving…" : "Save Changes"}
              </Button>
            </form>
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-bold">Subscriptions &amp; Workspaces</h2>
            {!data || data.subscriptions.length === 0 ? (
              <p className="text-sm text-zinc-500">No active business subscriptions found.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {data.subscriptions.map((sub) => (
                  <li key={sub.businessId} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-semibold">{sub.businessName}</p>
                      <p className="text-xs text-zinc-500 capitalize">
                        Role: {sub.role} · Plan: {sub.plan}
                      </p>
                    </div>
                    <span className="rounded-full bg-lime-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-900 capitalize">
                      {sub.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="rounded-2xl border border-rose-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-5 w-5" />
            <h2 className="text-base font-bold">Delete Account</h2>
          </div>
          <p className="text-sm text-zinc-600">
            Deleting your account permanently removes your login credentials and deactivates your workspace memberships. This cannot be undone.
          </p>
          <form onSubmit={deleteAccount} className="flex flex-wrap items-center gap-3">
            <Input
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder='Type "DELETE" to confirm'
              className="max-w-xs"
            />
            <Button
              type="submit"
              disabled={deleting}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {deleting ? "Deleting…" : "Delete My Account"}
            </Button>
          </form>
        </section>
      </main>
    </div>
  );
}
