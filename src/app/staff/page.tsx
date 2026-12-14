"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import jsQR from "jsqr";
import { Camera, CameraOff, CheckCircle2, Gift, QrCode, ShieldCheck, Sparkles, Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Membership {
  business_id: string;
  role: string;
  businesses: { id: string; name: string; category: string } | null;
}

interface VerifiedCardPayload {
  card: {
    id: string;
    business_id: string;
    card_code: string;
    stamp_balance: number;
    points_balance: number;
    customers: { id: string; full_name: string; email: string | null; phone: string | null } | null;
    loyalty_programs: {
      id: string;
      name: string;
      program_type: "stamps" | "points";
      stamps_required: number;
      points_reward_threshold: number;
      reward_title: string;
    } | null;
  };
  rewards: Array<{
    id: string;
    title: string;
    status: string;
    unlocked_at: string;
  }>;
  transactions: Array<{
    id: string;
    transaction_type: string;
    stamps_delta: number;
    points_delta: number;
    created_at: string;
  }>;
}

export default function StaffCounterPage() {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [businessId, setBusinessId] = useState<string>("");
  const [qrInput, setQrInput] = useState("");
  const [amount, setAmount] = useState(1);
  const [verified, setVerified] = useState<VerifiedCardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  async function startCameraScanner() {
    setFeedback(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setScanning(true);

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => null);
        }
      });

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      const tick = () => {
        if (!streamRef.current || !videoRef.current) return;
        const v = videoRef.current;
        if (v.readyState === v.HAVE_ENOUGH_DATA && ctx) {
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code?.data) {
            stopCameraScanner();
            setQrInput(code.data);
            void verifyCardValue(code.data);
            return;
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch {
      setFeedback({
        type: "err",
        text: "Camera unavailable or permission denied. Enter the card code manually below.",
      });
    }
  }

  function stopCameraScanner() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  }

  useEffect(() => {
    const initialCode =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("code") || ""
        : "";
    if (initialCode) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- prefill from the scanned QR URL
      setQrInput(initialCode);
    }

    fetch("/api/me/businesses")
      .then((r) => {
        if (r.status === 401) {
          window.location.href = "/login";
          return null;
        }
        return r.json();
      })
      .then((json) => {
        if (json?.memberships) {
          setMemberships(json.memberships);
          const firstBid = json.memberships[0]?.business_id;
          if (firstBid) {
            setBusinessId(firstBid);
          }
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (businessId && qrInput && !verified) {
      void verifyCardValue(qrInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  async function verifyCardValue(tokenOrCode: string) {
    if (!businessId || !tokenOrCode.trim()) return;
    setBusy(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/staff/verify-card", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessId,
          qrTokenOrCode: tokenOrCode.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setVerified(null);
        setFeedback({ type: "err", text: json?.error || "Card verification failed" });
      } else {
        setVerified(json);
      }
    } catch {
      setFeedback({ type: "err", text: "Network error verifying card." });
    } finally {
      setBusy(false);
    }
  }

  async function verifyCard(e?: React.FormEvent) {
    if (e) e.preventDefault();
    await verifyCardValue(qrInput);
  }

  async function issueStamps() {
    if (!verified || !businessId) return;
    setBusy(true);
    setFeedback(null);
    const idempotencyKey = `staff-${crypto.randomUUID()}`;

    try {
      const res = await fetch("/api/staff/transactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessId,
          customerCardId: verified.card.id,
          amount,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: "err", text: json?.error || "Transaction failed" });
      } else {
        setFeedback({
          type: "ok",
          text: json.unlockedRewardId
            ? "Stamp added and reward unlocked!"
            : "Stamp added successfully.",
        });
        await verifyCard();
      }
    } catch {
      setFeedback({ type: "err", text: "Network error issuing stamp." });
    } finally {
      setBusy(false);
    }
  }

  async function redeemReward(rewardId: string) {
    if (!verified || !businessId) return;
    setBusy(true);
    setFeedback(null);
    const idempotencyKey = `redeem-${crypto.randomUUID()}`;

    try {
      const res = await fetch("/api/staff/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessId,
          rewardId,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: "err", text: json?.error || "Redemption failed" });
      } else {
        setFeedback({ type: "ok", text: "Reward redeemed!" });
        await verifyCard();
      }
    } catch {
      setFeedback({ type: "err", text: "Network error redeeming reward." });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-sm text-zinc-500">
        Loading staff counter…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link href="/dashboard" className="flex items-center gap-2 font-extrabold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
              <Sparkles className="h-4 w-4" />
            </span>
            Staff Counter
          </Link>
          <div className="flex items-center gap-3">
            <select
              value={businessId}
              onChange={(e) => {
                setBusinessId(e.target.value);
                setVerified(null);
              }}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium"
            >
              {memberships.map((m) => (
                <option key={m.business_id} value={m.business_id}>
                  {m.businesses?.name || m.business_id} ({m.role})
                </option>
              ))}
            </select>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold hover:bg-zinc-50"
            >
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-8 space-y-6">
        <form
          onSubmit={verifyCard}
          className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold">
              <QrCode className="h-4 w-4" /> Verify Customer Card
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={scanning ? stopCameraScanner : startCameraScanner}
            >
              {scanning ? (
                <>
                  <CameraOff className="h-3.5 w-3.5" /> Stop Camera
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" /> Scan QR with Camera
                </>
              )}
            </Button>
          </div>

          {scanning ? (
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="mx-auto max-h-64 w-full object-cover"
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row">
            <Input
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Scan QR or enter card code (e.g. FV-A1B2C3D4)"
            />
            <Button type="submit" disabled={busy || !qrInput.trim()}>
              Verify card
            </Button>
          </div>
        </form>

        {feedback ? (
          <div
            className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold ${
              feedback.type === "ok"
                ? "border-lime-300 bg-lime-50 text-zinc-900"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback.text}
          </div>
        ) : null}

        {verified ? (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Verified Member
                  </p>
                  <h2 className="text-xl font-extrabold">
                    {verified.card.customers?.full_name || "Customer"}
                  </h2>
                  <p className="font-mono text-xs text-zinc-500">
                    {verified.card.card_code}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-lime-100 px-2.5 py-1 text-xs font-bold text-lime-800">
                  <ShieldCheck className="h-3.5 w-3.5" /> Active
                </span>
              </div>

              <div className="rounded-xl bg-zinc-50 p-4 flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-600">Current Balance</span>
                <span className="text-2xl font-extrabold">
                  {verified.card.loyalty_programs?.program_type === "points"
                    ? `${verified.card.points_balance} pts`
                    : `${verified.card.stamp_balance} / ${
                        verified.card.loyalty_programs?.stamps_required ?? 8
                      } stamps`}
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold uppercase text-zinc-500">
                    Amount
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={12}
                    value={amount}
                    onChange={(e) =>
                      setAmount(Math.max(1, Math.min(12, Number(e.target.value) || 1)))
                    }
                    className="w-24"
                  />
                </div>
                <Button onClick={issueStamps} disabled={busy} size="lg" className="w-full">
                  <Stamp className="h-4 w-4" />
                  Issue {amount}{" "}
                  {verified.card.loyalty_programs?.program_type === "points"
                    ? "visit(s)"
                    : amount === 1
                    ? "stamp"
                    : "stamps"}
                </Button>
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Gift className="h-4 w-4" /> Eligible Rewards
                </div>
                {verified.rewards.filter((r) => r.status === "unlocked").length === 0 ? (
                  <p className="mt-3 text-xs text-zinc-500">
                    No unlocked rewards ready to redeem yet.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {verified.rewards
                      .filter((r) => r.status === "unlocked")
                      .map((r) => (
                        <li
                          key={r.id}
                          className="flex items-center justify-between rounded-xl border border-lime-300 bg-lime-50 p-3"
                        >
                          <span className="text-sm font-bold">{r.title}</span>
                          <Button
                            size="sm"
                            onClick={() => redeemReward(r.id)}
                            disabled={busy}
                          >
                            Redeem
                          </Button>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                <h3 className="text-sm font-bold">Recent Card Ledger</h3>
                <ul className="mt-3 divide-y divide-zinc-100 text-xs">
                  {verified.transactions.map((tx) => (
                    <li key={tx.id} className="flex justify-between py-2">
                      <span className="capitalize text-zinc-600">
                        {tx.transaction_type.replace("_", " ")}
                      </span>
                      <span className="font-mono font-bold">
                        {tx.stamps_delta !== 0
                          ? `${tx.stamps_delta > 0 ? "+" : ""}${tx.stamps_delta} stamps`
                          : `${tx.points_delta > 0 ? "+" : ""}${tx.points_delta} pts`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
