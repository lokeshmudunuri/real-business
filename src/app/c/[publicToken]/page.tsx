"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Gift, History, RefreshCw, Smartphone } from "lucide-react";
import { LoyaltyCardPreview } from "@/components/loyalty/LoyaltyCardPreview";
import { DEFAULT_CARD_CONFIG, type CardConfigV1 } from "@/domains/card_templates/schema";
import { Button } from "@/components/ui/button";

interface CustomerCardData {
  card: {
    id: string;
    cardCode: string;
    stampBalance: number;
    pointsBalance: number;
    lifetimeStamps: number;
    lifetimePoints: number;
    status: string;
  };
  business: { id: string; name: string; category: string } | null;
  customer: { id: string; full_name: string } | null;
  program: {
    id: string;
    name: string;
    program_type: "stamps" | "points";
    stamps_required: number;
    points_reward_threshold: number;
    reward_title: string;
  } | null;
  template: { schema_version: number; config: CardConfigV1 } | null;
  rewards: Array<{
    id: string;
    title: string;
    status: string;
    unlocked_at: string;
    redeemed_at: string | null;
  }>;
  transactions: Array<{
    id: string;
    transaction_type: string;
    stamps_delta: number;
    points_delta: number;
    note: string | null;
    created_at: string;
  }>;
  qrDataUrl: string;
  walletStatus: {
    apple: { configured: boolean; reason: string | null };
    google: { configured: boolean; reason: string | null };
  };
}

function CustomerCardContent() {
  const params = useParams<{ publicToken: string }>();
  const [data, setData] = useState<CustomerCardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState<"apple" | "google" | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  async function handleAddToWallet(platform: "apple" | "google") {
    setWalletBusy(platform);
    setWalletError(null);
    try {
      const res = await fetch(
        `/api/c/${encodeURIComponent(params.publicToken)}/wallet/${platform}`,
        { method: "POST" }
      );
      const json = await res.json();
      if (!res.ok) {
        setWalletError(json?.error || `Could not open ${platform} wallet.`);
        return;
      }
      if (platform === "google" && json.saveUrl) {
        window.open(json.saveUrl, "_blank", "noopener,noreferrer");
      } else if (platform === "apple" && json.passJson) {
        const blob = new Blob([JSON.stringify(json.passJson, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${data?.card.cardCode || "pass"}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      setWalletError("Network error communicating with wallet service.");
    } finally {
      setWalletBusy(null);
    }
  }

  async function loadCard() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/c/${encodeURIComponent(params.publicToken)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || "Card not found");
        setData(null);
      } else {
        setData(json);
      }
    } catch {
      setError("Could not load loyalty card.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / token change
    loadCard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.publicToken]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-sm text-zinc-500">
        Loading your loyalty card…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] px-6">
        <div className="max-w-md rounded-3xl border border-zinc-200 bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold">Card Unavailable</h1>
          <p className="mt-2 text-sm text-zinc-600">{error || "Card not found."}</p>
        </div>
      </div>
    );
  }

  const config: CardConfigV1 = data.template?.config ?? {
    ...DEFAULT_CARD_CONFIG,
    title: data.program?.name || data.business?.name || "Loyalty Card",
    cardType: data.program?.program_type || "stamps",
    stampCount: data.program?.stamps_required || 8,
    rewardTitle: data.program?.reward_title || "Free reward",
  };

  const unlockedRewards = data.rewards.filter((r) => r.status === "unlocked");

  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-8">
      <div className="mx-auto max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              {data.business?.category || "Loyalty Card"}
            </p>
            <h1 className="text-lg font-extrabold">{data.business?.name}</h1>
          </div>
          <Button variant="outline" size="sm" onClick={loadCard}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>

        <div className="flex justify-center">
          <LoyaltyCardPreview
            config={config}
            businessName={data.business?.name}
            customerName={data.customer?.full_name || "Member"}
            stamps={data.card.stampBalance}
            points={data.card.pointsBalance}
            cardCode={data.card.cardCode}
            qrDataUrl={data.qrDataUrl}
          />
        </div>

        <p className="text-center text-xs text-zinc-500">
          Show this QR code or card code{" "}
          <span className="font-mono font-semibold text-zinc-800">
            {data.card.cardCode}
          </span>{" "}
          to staff at checkout.
        </p>

        {/* Unlocked Rewards */}
        {unlockedRewards.length > 0 ? (
          <div className="rounded-2xl border border-lime-300 bg-lime-50 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-950">
              <Gift className="h-4 w-4 text-lime-700" />
              {unlockedRewards.length} Reward Ready to Redeem
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-zinc-700">
              {unlockedRewards.map((r) => (
                <li key={r.id} className="flex items-center justify-between">
                  <span className="font-semibold">{r.title}</span>
                  <span>Ask staff to redeem</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Wallet Integration Status (Never fake!) */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-500">
            <Smartphone className="h-3.5 w-3.5" /> Mobile Wallet
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!data.walletStatus.apple.configured || walletBusy !== null}
              title={data.walletStatus.apple.reason || "Add to Apple Wallet"}
              onClick={() => handleAddToWallet("apple")}
            >
              {walletBusy === "apple"
                ? "Preparing…"
                : `Apple Wallet ${data.walletStatus.apple.configured ? "" : "(Unconfigured)"}`}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!data.walletStatus.google.configured || walletBusy !== null}
              title={data.walletStatus.google.reason || "Save to Google Wallet"}
              onClick={() => handleAddToWallet("google")}
            >
              {walletBusy === "google"
                ? "Opening…"
                : `Google Wallet ${data.walletStatus.google.configured ? "" : "(Unconfigured)"}`}
            </Button>
          </div>
          {walletError ? (
            <p className="text-[11px] font-medium text-red-600">{walletError}</p>
          ) : null}
          {!data.walletStatus.apple.configured && !data.walletStatus.google.configured ? (
            <p className="text-[11px] text-zinc-500">
              Bookmark this page to your home screen — your web card works on any device without wallet certificates.
            </p>
          ) : null}
        </div>

        {/* Transaction History */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-500">
            <History className="h-3.5 w-3.5" /> Recent Activity
          </div>
          {data.transactions.length === 0 ? (
            <p className="mt-3 text-xs text-zinc-500">No stamps or points yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-100 text-xs">
              {data.transactions.map((tx) => (
                <li key={tx.id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="font-semibold text-zinc-900 capitalize">
                      {tx.transaction_type.replace("_", " ")}
                    </p>
                    {tx.note ? <p className="text-zinc-500">{tx.note}</p> : null}
                  </div>
                  <div className="text-right font-mono font-bold">
                    {tx.stamps_delta !== 0
                      ? `${tx.stamps_delta > 0 ? "+" : ""}${tx.stamps_delta} stamps`
                      : `${tx.points_delta > 0 ? "+" : ""}${tx.points_delta} pts`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CustomerCardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-sm text-zinc-500">
          Loading your loyalty card…
        </div>
      }
    >
      <CustomerCardContent />
    </Suspense>
  );
}
