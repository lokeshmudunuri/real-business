"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Mail,
  Printer,
  QrCode,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { CardBuilder } from "@/components/loyalty/CardBuilder";
import {
  BUSINESS_CATEGORIES,
  DEFAULT_CARD_CONFIG,
  type BusinessCategory,
  type CardConfigV1,
} from "@/domains/card_templates/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface DashboardPayload {
  membership: { role: string; displayName: string };
  business: {
    id: string;
    slug: string;
    name: string;
    category: string;
    timezone: string;
    whatsapp: string | null;
    google_reviews_url?: string | null;
    website_url?: string | null;
    menu_url?: string | null;
    contact_phone?: string | null;
    contact_email?: string | null;
    description?: string | null;
    status: string;
  };
  location?: { address: string | null } | null;
  metrics: {
    totalCustomers: number;
    totalStampsAwarded: number;
    totalRewardsRedeemed: number;
    repeatCustomers?: number;
    activeLast30Days?: number;
  };
  recentActivity: Array<{
    id: string;
    transaction_type: string;
    stamps_delta: number;
    points_delta: number;
    created_at: string;
    customer_cards: {
      card_code: string;
      customers: { full_name: string } | null;
    } | null;
  }>;
  customers: Array<{
    id: string;
    card_code: string;
    public_token: string;
    stamp_balance: number;
    points_balance: number;
    customers: { id: string; full_name: string; email: string | null; phone: string | null };
  }>;
  template: { id: string; schema_version: number; config: CardConfigV1 } | null;
  staff: Array<{
    id: string;
    display_name: string;
    email: string;
    role: string;
    is_active: boolean;
  }>;
}

type Tab = "overview" | "card" | "customers" | "messages" | "staff";

export default function DashboardPage() {
  const [memberships, setMemberships] = useState<
    Array<{ business_id: string; role: string; businesses: { name: string } | null }>
  >([]);
  const [businessId, setBusinessId] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [qrInfo, setQrInfo] = useState<{ enrollUrl: string; qrDataUrl: string } | null>(
    null
  );
  const [hubQr, setHubQr] = useState<{
    publicCode: string;
    hubUrl: string;
    qrDataUrl: string;
    revokedCount?: number;
  } | null>(null);
  const [regeneratingQr, setRegeneratingQr] = useState(false);
  const [search, setSearch] = useState("");
  const [cardConfig, setCardConfig] = useState<CardConfigV1>(DEFAULT_CARD_CONFIG);
  const [savingCard, setSavingCard] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"staff" | "manager">("staff");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profileCategory, setProfileCategory] = useState<BusinessCategory>("Café");
  const [profileTimezone, setProfileTimezone] = useState("UTC");
  const [profileWhatsapp, setProfileWhatsapp] = useState("");
  const [profileGoogleReviews, setProfileGoogleReviews] = useState("");
  const [profileWebsite, setProfileWebsite] = useState("");
  const [profileMenu, setProfileMenu] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [profileAddress, setProfileAddress] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [notifLogs, setNotifLogs] = useState<
    Array<{
      id: string;
      channel: string;
      subject: string;
      status: string;
      created_at: string;
      full_name?: string;
      customers?: { full_name: string; email: string | null } | null;
    }>
  >([]);
  const [resendConfigured, setResendConfigured] = useState(false);
  const [msgCustomerId, setMsgCustomerId] = useState("");
  const [msgSubject, setMsgSubject] = useState("");
  const [msgBody, setMsgBody] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  useEffect(() => {
    fetch("/api/me/businesses")
      .then((r) => {
        if (r.status === 401) {
          window.location.href = "/login";
          return null;
        }
        return r.json();
      })
      .then((json) => {
        if (json?.memberships?.length) {
          setMemberships(json.memberships);
          setBusinessId(json.memberships[0].business_id);
        }
      });
  }, []);

  async function loadDashboard(bid: string, q = "") {
    if (!bid) return;
    const [dashRes, qrRes, hubRes, notifRes] = await Promise.all([
      fetch(`/api/businesses/${bid}/dashboard?q=${encodeURIComponent(q)}`),
      fetch(`/api/businesses/${bid}/enrollment-qr`),
      fetch(`/api/businesses/${bid}/qr-hub`),
      fetch(`/api/businesses/${bid}/notifications`),
    ]);
    if (notifRes.ok) {
      const nj = await notifRes.json();
      setNotifLogs(nj.logs ?? []);
      setResendConfigured(Boolean(nj.resendConfigured));
    }
    if (dashRes.ok) {
      const json: DashboardPayload = await dashRes.json();
      setData(json);
      if (json.template?.config) {
        setCardConfig(json.template.config);
      }
      if (json.business) {
        setProfileName(json.business.name);
        setProfileCategory(json.business.category as BusinessCategory);
        setProfileTimezone(json.business.timezone);
        setProfileWhatsapp(json.business.whatsapp || "");
        setProfileGoogleReviews(json.business.google_reviews_url || "");
        setProfileWebsite(json.business.website_url || "");
        setProfileMenu(json.business.menu_url || "");
        setProfilePhone(json.business.contact_phone || "");
        setProfileEmail(json.business.contact_email || "");
      }
      if (json.location) {
        setProfileAddress(json.location.address || "");
      }
    }
    if (qrRes.ok) {
      setQrInfo(await qrRes.json());
    }
    if (hubRes.ok) {
      setHubQr(await hubRes.json());
    }
  }

  async function regenerateBusinessQr() {
    if (!businessId) return;
    setRegeneratingQr(true);
    setStatusMessage(null);
    const res = await fetch(`/api/businesses/${businessId}/qr-hub`, {
      method: "POST",
    });
    setRegeneratingQr(false);
    if (res.ok) {
      setHubQr(await res.json());
      setStatusMessage("Business QR regenerated. Previous QR code has been revoked.");
    } else {
      setStatusMessage("Could not regenerate QR code.");
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when the active business changes
    if (businessId) loadDashboard(businessId, search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  async function saveCardDesign() {
    if (!businessId) return;
    setSavingCard(true);
    setStatusMessage(null);
    const res = await fetch("/api/cards/template", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ businessId, config: cardConfig }),
    });
    setSavingCard(false);
    if (res.ok) {
      setStatusMessage("Card design saved.");
      await loadDashboard(businessId, search);
    } else {
      setStatusMessage("Could not save card design.");
    }
  }

  async function inviteStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;
    const res = await fetch(`/api/businesses/${businessId}/staff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: inviteEmail,
        displayName: inviteName,
        role: inviteRole,
      }),
    });
    if (res.ok) {
      const j = await res.json();
      setInviteEmail("");
      setInviteName("");
      setStatusMessage(
        j?.temporaryPassword
          ? `Staff member added. Share this temporary password securely: ${j.temporaryPassword}`
          : "Staff invitation sent."
      );
      await loadDashboard(businessId, search);
    } else {
      const j = await res.json();
      setStatusMessage(j?.error || "Could not invite staff.");
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;
    setSavingProfile(true);
    setStatusMessage(null);
    const res = await fetch(`/api/businesses/${businessId}/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: profileName,
        category: profileCategory,
        timezone: profileTimezone,
        whatsapp: profileWhatsapp,
        googleReviewsUrl: profileGoogleReviews,
        websiteUrl: profileWebsite,
        menuUrl: profileMenu,
        contactPhone: profilePhone,
        contactEmail: profileEmail,
        address: profileAddress,
      }),
    });
    setSavingProfile(false);
    if (res.ok) {
      setStatusMessage("Business profile updated.");
      await loadDashboard(businessId, search);
    } else {
      const j = await res.json();
      setStatusMessage(j?.error || "Could not update profile.");
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2 font-extrabold text-lg">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
                <Sparkles className="h-4 w-4" />
              </span>
              StampCraft
            </Link>
            {memberships.length > 0 ? (
              <select
                value={businessId}
                onChange={(e) => setBusinessId(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-semibold"
              >
                {memberships.map((m) => (
                  <option key={m.business_id} value={m.business_id}>
                    {m.businesses?.name || m.business_id}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/account"
              className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              Account
            </Link>
            <Link
              href="/staff"
              className="rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              Open Staff Counter
            </Link>
            <Button variant="ghost" size="sm" onClick={logout}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8 space-y-8">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["overview", "Overview", LayoutDashboard],
              ["card", "Card Builder", CreditCard],
              ["customers", "Customers", Users],
              ["messages", "Messages", Mail],
              ["staff", "Staff & Profile", QrCode],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold cursor-pointer ${
                tab === id
                  ? "border-zinc-950 bg-zinc-950 text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {statusMessage ? (
          <div className="rounded-xl border border-lime-300 bg-lime-50 px-4 py-2.5 text-sm font-medium text-zinc-900">
            {statusMessage}
          </div>
        ) : null}

        {tab === "overview" && data ? (
          <div className="space-y-8">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Enrolled Customers
                </p>
                <p className="mt-2 text-3xl font-extrabold">{data.metrics.totalCustomers}</p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Stamps Awarded
                </p>
                <p className="mt-2 text-3xl font-extrabold">
                  {data.metrics.totalStampsAwarded}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Rewards Redeemed
                </p>
                <p className="mt-2 text-3xl font-extrabold">
                  {data.metrics.totalRewardsRedeemed}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Repeat Visitors
                </p>
                <p className="mt-2 text-3xl font-extrabold">
                  {data.metrics.repeatCustomers ?? 0}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  {data.metrics.totalCustomers > 0
                    ? `${Math.round(((data.metrics.repeatCustomers ?? 0) / data.metrics.totalCustomers) * 100)}% repeat rate`
                    : "0% repeat rate"}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Active (30d)
                </p>
                <p className="mt-2 text-3xl font-extrabold">
                  {data.metrics.activeLast30Days ?? 0}
                </p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <h2 className="text-base font-bold">Recent Activity</h2>
                {data.recentActivity.length === 0 ? (
                  <p className="mt-3 text-sm text-zinc-500">No loyalty activity yet.</p>
                ) : (
                  <ul className="mt-4 divide-y divide-zinc-100 text-sm">
                    {data.recentActivity.map((item) => (
                      <li key={item.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <p className="font-semibold">
                            {item.customer_cards?.customers?.full_name || "Customer"}
                          </p>
                          <p className="text-xs text-zinc-500 capitalize">
                            {item.transaction_type.replace("_", " ")} ·{" "}
                            {item.customer_cards?.card_code}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-bold">
                          {item.stamps_delta !== 0
                            ? `${item.stamps_delta > 0 ? "+" : ""}${item.stamps_delta} stamps`
                            : `${item.points_delta > 0 ? "+" : ""}${item.points_delta} pts`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {hubQr || qrInfo ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 flex flex-col items-center text-center space-y-4">
                  <h2 className="text-base font-bold">
                    {hubQr ? "Universal Business QR" : "Counter Enrollment QR"}
                  </h2>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={hubQr?.qrDataUrl || qrInfo?.qrDataUrl}
                    alt="Enrollment QR"
                    className="h-48 w-48 rounded-xl border border-zinc-100"
                  />
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          hubQr?.hubUrl || qrInfo?.enrollUrl || ""
                        );
                        setStatusMessage("QR link copied to clipboard.");
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy link
                    </Button>
                    <a
                      href={hubQr?.qrDataUrl || qrInfo?.qrDataUrl}
                      download={`${data.business.slug || "loyalty"}-qr.png`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
                    >
                      <Download className="h-3.5 w-3.5" /> Download PNG
                    </a>
                    <a
                      href={hubQr?.hubUrl || qrInfo?.enrollUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-white hover:bg-zinc-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open Hub
                    </a>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.print()}
                    >
                      <Printer className="h-3.5 w-3.5" /> Print Poster
                    </Button>
                    {hubQr ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={regeneratingQr}
                        onClick={regenerateBusinessQr}
                      >
                        {regeneratingQr ? "Regenerating…" : "Regenerate & Revoke Old"}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === "card" ? (
          <CardBuilder
            value={cardConfig}
            onChange={setCardConfig}
            businessId={businessId}
            businessName={data?.business.name}
            onSave={saveCardDesign}
            saving={savingCard}
          />
        ) : null}

        {tab === "customers" && data ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadDashboard(businessId, search);
              }}
              className="flex gap-2"
            >
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by customer name, email, or card code…"
              />
              <Button type="submit" variant="outline">
                <Search className="h-4 w-4" /> Search
              </Button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="py-2.5">Customer</th>
                    <th className="py-2.5">Card Code</th>
                    <th className="py-2.5">Balance</th>
                    <th className="py-2.5 text-right">Card Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.customers.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 font-medium">
                        {c.customers.full_name}
                        <p className="text-xs text-zinc-500">
                          {c.customers.email || c.customers.phone || "—"}
                        </p>
                      </td>
                      <td className="py-3 font-mono text-xs">{c.card_code}</td>
                      <td className="py-3 font-semibold">
                        {c.stamp_balance} stamps / {c.points_balance} pts
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/staff?code=${encodeURIComponent(c.card_code)}`}
                            className="rounded-lg bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-white hover:bg-zinc-800"
                          >
                            Stamp
                          </Link>
                          <Link
                            href={`/c/${c.public_token}`}
                            target="_blank"
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                          >
                            Open card
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {tab === "messages" && data ? (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold">Send Customer Message</h2>
                <p className="mt-1 text-xs text-zinc-500">
                  {resendConfigured
                    ? "Email delivery is active via Resend. Unsubscribed customers are automatically skipped."
                    : "Resend API is not configured — emails will be queued safely in notification_logs."}
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!businessId || !msgCustomerId) return;
                  setSendingMsg(true);
                  setStatusMessage(null);
                  const res = await fetch(
                    `/api/businesses/${businessId}/notifications`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        customerId: msgCustomerId,
                        channel: "email",
                        subject: msgSubject,
                        message: msgBody,
                        dedupeKey: `dash-${msgCustomerId}-${Date.now()}`,
                      }),
                    }
                  );
                  const j = await res.json().catch(() => null);
                  setSendingMsg(false);
                  if (res.ok) {
                    setStatusMessage(`Message status: ${j?.status || "queued"}`);
                    setMsgSubject("");
                    setMsgBody("");
                    loadDashboard(businessId, search);
                  } else {
                    setStatusMessage(j?.error || "Failed to queue message.");
                  }
                }}
                className="space-y-3"
              >
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Customer
                  </label>
                  <select
                    required
                    value={msgCustomerId}
                    onChange={(e) => setMsgCustomerId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm"
                  >
                    <option value="">Select a customer…</option>
                    {data.customers.map((c) => (
                      <option key={c.customers.id} value={c.customers.id}>
                        {c.customers.full_name} ({c.customers.email || c.card_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Subject
                  </label>
                  <Input
                    required
                    value={msgSubject}
                    onChange={(e) => setMsgSubject(e.target.value)}
                    placeholder="e.g. You are 1 stamp away from a free coffee!"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Message
                  </label>
                  <textarea
                    rows={3}
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    placeholder="Write a short reminder or reward announcement…"
                    className="w-full rounded-xl border border-zinc-200 p-3 text-sm"
                  />
                </div>
                <Button type="submit" disabled={sendingMsg} className="w-full">
                  {sendingMsg ? "Sending…" : resendConfigured ? "Send Email" : "Queue Message"}
                </Button>
              </form>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-bold">Recent Notification Log</h2>
              {notifLogs.length === 0 ? (
                <p className="text-sm text-zinc-500">No messages sent or queued yet.</p>
              ) : (
                <ul className="divide-y divide-zinc-100 text-sm">
                  {notifLogs.map((log) => (
                    <li key={log.id} className="flex items-center justify-between py-2.5 gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{log.subject}</p>
                        <p className="truncate text-xs text-zinc-500">
                          {log.customers?.full_name || log.full_name || "Customer"} ·{" "}
                          {log.channel}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold">
                        {log.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {tab === "staff" && data ? (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-bold">Team Members</h2>
              <ul className="divide-y divide-zinc-100 text-sm">
                {data.staff.map((s) => (
                  <li key={s.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-semibold">{s.display_name}</p>
                      <p className="text-xs text-zinc-500">{s.email}</p>
                    </div>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold capitalize">
                      {s.role}
                    </span>
                  </li>
                ))}
              </ul>

              <form onSubmit={inviteStaff} className="space-y-3 border-t border-zinc-100 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Invite Staff Member
                </h3>
                <Input
                  required
                  placeholder="Staff name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                />
                <Input
                  required
                  type="email"
                  placeholder="staff@business.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "staff" | "manager")}
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm"
                >
                  <option value="staff">Staff (Counter)</option>
                  <option value="manager">Manager</option>
                </select>
                <Button type="submit" className="w-full">
                  Send Invite
                </Button>
              </form>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-bold">Business Profile</h2>
              <form onSubmit={saveProfile} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Business name
                  </label>
                  <Input
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Category
                  </label>
                  <select
                    value={profileCategory}
                    onChange={(e) =>
                      setProfileCategory(e.target.value as BusinessCategory)
                    }
                    className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm"
                  >
                    {BUSINESS_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Timezone
                  </label>
                  <Input
                    required
                    value={profileTimezone}
                    onChange={(e) => setProfileTimezone(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    WhatsApp (optional)
                  </label>
                  <Input
                    value={profileWhatsapp}
                    onChange={(e) => setProfileWhatsapp(e.target.value)}
                    placeholder="+1 555 0199"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Google Reviews URL (optional)
                  </label>
                  <Input
                    type="url"
                    value={profileGoogleReviews}
                    onChange={(e) => setProfileGoogleReviews(e.target.value)}
                    placeholder="https://g.page/r/..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-500">
                      Menu URL
                    </label>
                    <Input
                      type="url"
                      value={profileMenu}
                      onChange={(e) => setProfileMenu(e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-500">
                      Website URL
                    </label>
                    <Input
                      type="url"
                      value={profileWebsite}
                      onChange={(e) => setProfileWebsite(e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-500">
                      Contact Phone
                    </label>
                    <Input
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="+1 555 0100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-500">
                      Contact Email
                    </label>
                    <Input
                      type="email"
                      value={profileEmail}
                      onChange={(e) => setProfileEmail(e.target.value)}
                      placeholder="hello@business.com"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-500">
                    Business Address
                  </label>
                  <Input
                    value={profileAddress}
                    onChange={(e) => setProfileAddress(e.target.value)}
                    placeholder="123 Main St, City"
                  />
                </div>
                <Button type="submit" disabled={savingProfile} className="w-full">
                  {savingProfile ? "Saving…" : "Save Business Profile"}
                </Button>
              </form>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
