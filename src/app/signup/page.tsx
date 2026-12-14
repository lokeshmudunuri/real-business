"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Download,
  ExternalLink,
  Mail,
  MapPin,
  QrCode,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  BUSINESS_CATEGORIES,
  CARD_ICONS,
  CARD_PATTERNS,
  CARD_TYPES,
  DEFAULT_CARD_CONFIG,
  STAMP_STYLES,
  categoryDefaultIcon,
  type BusinessCategory,
  type CardConfigV1,
} from "@/domains/card_templates/schema";
import { LoyaltyCardPreview } from "@/components/loyalty/LoyaltyCardPreview";
import { LoyaltyIcon } from "@/components/loyalty/LoyaltyIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const STORAGE_KEY = "sc-signup-v2";
const ATTR_KEY = "sc-attribution-v1";

const STEPS = [
  "type",
  "trade",
  "name",
  "place",
  "look",
  "rules",
  "message",
  "signup",
  "sent",
] as const;

type Step = (typeof STEPS)[number];

const PRESET_THEMES = [
  { name: "Obsidian", bg: "#141619", text: "#f8fafc", accent: "#a3e635" },
  { name: "Espresso", bg: "#2b1d16", text: "#fef3c7", accent: "#f59e0b" },
  { name: "Matcha", bg: "#143326", text: "#ecfdf5", accent: "#6ee7b7" },
  { name: "Cobalt", bg: "#172554", text: "#eff6ff", accent: "#60a5fa" },
  { name: "Porcelain", bg: "#f4f4f5", text: "#18181b", accent: "#18181b" },
];

const TRADE_REWARD_SUGGESTIONS: Record<BusinessCategory, string> = {
  Barber: "Free haircut",
  "Hair salon": "Free blow-dry",
  Nails: "Free gel manicure",
  Beauty: "20% off treatment",
  Café: "Free signature coffee",
  Bakery: "Free pastry box",
  Restaurant: "Free dessert or drink",
  Gym: "Free guest pass",
  "Pet grooming": "Free nail trim",
  Florist: "Free seasonal bouquet",
  Retail: "$10 off next purchase",
  Other: "Free signature item",
};

interface PlaceResult {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export default function SignupPage() {
  const [step, setStep] = useState<Step>("type");
  const [category, setCategory] = useState<BusinessCategory>("Café");
  const [businessName, setBusinessName] = useState("");
  const [addressQuery, setAddressQuery] = useState("");
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<PlaceResult | null>(null);
  const [nearbyMessage, setNearbyMessage] = useState(
    "You're nearby! Show your card to earn a stamp."
  );
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [cardConfig, setCardConfig] = useState<CardConfigV1>(DEFAULT_CARD_CONFIG);
  const [attributionKey, setAttributionKey] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdQr, setCreatedQr] = useState<{
    enrollUrl: string;
    qrDataUrl: string;
    verificationRequired: boolean;
  } | null>(null);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  async function handleResendEmail() {
    setResending(true);
    setResendMsg(null);
    try {
      const res = await fetch("/api/auth/resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = await res.json();
      if (!res.ok) {
        setResendMsg(json?.error || "Could not resend verification email.");
      } else {
        setResendMsg("Verification email sent! Check your inbox and spam folder.");
      }
    } catch {
      setResendMsg("Network error resending email.");
    } finally {
      setResending(false);
    }
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function patchCard(partial: Partial<CardConfigV1>) {
    setCardConfig((prev) => ({ ...prev, ...partial }));
  }

  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser timezone is only known on the client
      if (tz) setTimezone(tz);
    } catch {
      // ignore
    }

    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.businessName) setBusinessName(parsed.businessName);
        if (parsed.selectedPlace) setSelectedPlace(parsed.selectedPlace);
        if (parsed.addressQuery) setAddressQuery(parsed.addressQuery);
        if (parsed.nearbyMessage) setNearbyMessage(parsed.nearbyMessage);
        if (parsed.ownerName) setOwnerName(parsed.ownerName);
        if (parsed.email) setEmail(parsed.email);
        if (parsed.whatsapp) setWhatsapp(parsed.whatsapp);
        if (parsed.cardConfig) setCardConfig(parsed.cardConfig);
        if (parsed.step && STEPS.includes(parsed.step) && parsed.step !== "sent") {
          setStep(parsed.step);
        }
      }
    } catch {
      // ignore
    }

    const params = new URLSearchParams(window.location.search);
    const utm_source = params.get("utm_source");
    const utm_medium = params.get("utm_medium");
    const utm_campaign = params.get("utm_campaign");
    const utm_content = params.get("utm_content");
    const referral_code = params.get("ref") || params.get("referral");

    try {
      const existingAttr = localStorage.getItem(ATTR_KEY);
      if (existingAttr) {
        const parsed = JSON.parse(existingAttr);
        if (parsed?.key && Date.now() - parsed.at < 30 * 24 * 3600 * 1000) {
          setAttributionKey(parsed.key);
        }
      }
    } catch {
      // ignore
    }

    if (utm_source || utm_medium || utm_campaign || utm_content || referral_code) {
      fetch("/api/landing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          utm_source,
          utm_medium,
          utm_campaign,
          utm_content,
          referral_code,
          referrer: document.referrer || null,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.key) {
            setAttributionKey(data.key);
            localStorage.setItem(
              ATTR_KEY,
              JSON.stringify({ key: data.key, at: Date.now() })
            );
          }
        })
        .catch(() => null);
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          step: step === "sent" ? "signup" : step,
          category,
          businessName,
          selectedPlace,
          addressQuery,
          nearbyMessage,
          ownerName,
          email,
          whatsapp,
          cardConfig,
        })
      );
    } catch {
      // ignore
    }
  }, [
    step,
    category,
    businessName,
    selectedPlace,
    addressQuery,
    nearbyMessage,
    ownerName,
    email,
    whatsapp,
    cardConfig,
  ]);

  function goToStep(next: Step) {
    setErrorMsg(null);
    setStep(next);
  }

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 192;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        patchCard({ businessLogoUrl: canvas.toDataURL("image/png") });
      };
      if (typeof reader.result === "string") img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function searchPlaces(e: React.FormEvent) {
    e.preventDefault();
    if (addressQuery.trim().length < 2) return;
    setSearchingPlaces(true);
    try {
      const res = await fetch("/api/places", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: addressQuery.trim() }),
      });
      const json = await res.json();
      setPlaces(json.places || []);
    } catch {
      setPlaces([]);
    } finally {
      setSearchingPlaces(false);
    }
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          businessName: businessName.trim(),
          ownerName: ownerName.trim(),
          email: email.trim(),
          password,
          category,
          timezone,
          whatsapp: whatsapp.trim() || undefined,
          attributionKey,
          nearbyMessage: nearbyMessage.trim() || undefined,
          location: selectedPlace
            ? {
                address: selectedPlace.address,
                latitude: selectedPlace.latitude,
                longitude: selectedPlace.longitude,
              }
            : addressQuery.trim()
            ? { address: addressQuery.trim() }
            : undefined,
          cardConfig: {
            ...cardConfig,
            title: cardConfig.title || businessName.trim(),
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error?.message || "Could not complete signup.");
        setSubmitting(false);
        return;
      }
      sessionStorage.removeItem(STORAGE_KEY);
      setCreatedQr({
        enrollUrl: json.enrollUrl || "",
        qrDataUrl: json.qrDataUrl || "",
        verificationRequired: Boolean(json.verificationRequired),
      });
      setStep("sent");
    } catch {
      setErrorMsg("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const stepIndex = STEPS.indexOf(step);
  const progressPct = Math.round(((stepIndex + 1) / STEPS.length) * 100);
  const isIndia =
    timezone.includes("Kolkata") || timezone.includes("Calcutta");

  return (
    <div className="min-h-screen bg-[#fafaf9]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2 font-extrabold text-lg">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
            <Sparkles className="h-4 w-4" />
          </span>
          StampCraft
        </Link>
        <Link
          href="/login"
          className="text-sm font-semibold text-zinc-700 hover:text-zinc-950"
        >
          Already have an account? Sign in
        </Link>
      </header>

      {/* Progress Bar */}
      {step !== "sent" ? (
        <div className="mx-auto max-w-6xl px-6 pb-4">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
            <div
              style={{ width: `${progressPct}%` }}
              className="h-full rounded-full bg-zinc-950 transition-all duration-300"
            />
          </div>
        </div>
      ) : null}

      <main className="mx-auto max-w-6xl px-6 pb-20 pt-4">
        {step === "sent" ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
            {createdQr?.qrDataUrl ? (
              <>
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lime-100 text-lime-700">
                  <QrCode className="h-6 w-6" />
                </div>
                <h1 className="mt-4 text-2xl font-extrabold">
                  Your card &amp; QR code are live!
                </h1>
                <p className="mt-2 text-sm text-zinc-600">
                  Customers can scan this QR code at your counter to get their digital loyalty card immediately.
                </p>
                <div className="mt-6 flex justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={createdQr.qrDataUrl}
                    alt="Counter Enrollment QR Code"
                    className="h-52 w-52 rounded-2xl border border-zinc-200 bg-white p-2 shadow-xs"
                  />
                </div>
                <div className="mt-6 flex flex-col gap-2.5">
                  <Link
                    href="/dashboard"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-zinc-950 px-5 text-sm font-semibold text-white hover:bg-zinc-800"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Open Merchant Dashboard
                  </Link>
                  <div className="grid grid-cols-2 gap-2.5">
                    <a
                      href={createdQr.qrDataUrl}
                      download="loyalty-enrollment-qr.png"
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
                    >
                      <Download className="h-3.5 w-3.5" /> Download QR
                    </a>
                    <a
                      href={createdQr.enrollUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Test Enrollment
                    </a>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lime-100 text-lime-700">
                  <Mail className="h-6 w-6" />
                </div>
                <h1 className="mt-4 text-2xl font-extrabold">Check your email</h1>
                <p className="mt-2 text-sm text-zinc-600">
                  We sent a verification link to <strong>{email}</strong>. Confirm your email to open your merchant dashboard and download your counter QR code.
                </p>
                <div className="mt-6 flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={resending}
                    onClick={handleResendEmail}
                  >
                    {resending ? "Sending…" : "Resend verification email"}
                  </Button>
                  {resendMsg ? (
                    <p className="text-xs font-medium text-zinc-700">{resendMsg}</p>
                  ) : null}
                  <Link
                    href="/login"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-zinc-950 px-5 text-sm font-semibold text-white hover:bg-zinc-800"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Go to sign in
                  </Link>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-10 lg:grid-cols-[1.1fr_380px] lg:items-start">
            {/* Left: Guided Step Panel */}
            <AnimatePresence mode="wait">
              <motion.div
                key={step}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="rounded-3xl border border-zinc-200 bg-white p-7 shadow-xs sm:p-9"
              >
                {step === "type" && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 1 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        Which card do you want?
                      </h1>
                      <p className="mt-1 text-sm text-zinc-500">
                        Pick a loyalty format. You can customize everything next.
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {CARD_TYPES.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => patchCard({ cardType: t })}
                          className={`rounded-2xl border p-5 text-left transition cursor-pointer ${
                            cardConfig.cardType === t
                              ? "border-zinc-950 bg-zinc-950 text-white shadow-sm"
                              : "border-zinc-200 bg-white hover:bg-zinc-50"
                          }`}
                        >
                          <p className="text-base font-bold">
                            {t === "stamps" ? "Stamp Card" : "Points Card"}
                          </p>
                          <p
                            className={`mt-1 text-xs ${
                              cardConfig.cardType === t
                                ? "text-zinc-300"
                                : "text-zinc-500"
                            }`}
                          >
                            {t === "stamps"
                              ? "Collect 4–12 stamps per visit to unlock a reward."
                              : "Earn points every visit toward a reward threshold."}
                          </p>
                        </button>
                      ))}
                    </div>

                    <div className="flex justify-end pt-2">
                      <Button size="lg" onClick={() => goToStep("trade")}>
                        Continue <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {step === "trade" && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 2 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        What kind of place do you run?
                      </h1>
                      <p className="mt-1 text-sm text-zinc-500">
                        Your card icon and reward suggestion adapt to match.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {BUSINESS_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setCategory(cat);
                            patchCard({
                              icon: categoryDefaultIcon(cat),
                              rewardTitle: TRADE_REWARD_SUGGESTIONS[cat],
                            });
                          }}
                          className={`rounded-xl border px-3.5 py-3 text-left text-sm font-semibold transition cursor-pointer ${
                            category === cat
                              ? "border-zinc-950 bg-zinc-950 text-white"
                              : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <Button variant="ghost" onClick={() => goToStep("type")}>
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Button>
                      <Button size="lg" onClick={() => goToStep("name")}>
                        Next <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {step === "name" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (businessName.trim().length >= 2) goToStep("place");
                    }}
                    className="space-y-6"
                  >
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 3 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        What is it called?
                      </h1>
                      <p className="mt-1 text-sm text-zinc-500">
                        This is how it will appear on the loyalty card.
                      </p>
                    </div>

                    <Input
                      autoFocus
                      required
                      minLength={2}
                      maxLength={80}
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value);
                        patchCard({ title: e.target.value || "Loyalty Club" });
                      }}
                      placeholder="e.g. Copper Kettle Café"
                      className="h-12 text-base"
                    />

                    <div className="flex items-center justify-between pt-2">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => goToStep("trade")}
                      >
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Button>
                      <Button
                        type="submit"
                        size="lg"
                        disabled={businessName.trim().length < 2}
                      >
                        Next <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </form>
                )}

                {step === "place" && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 4 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        Where is it?
                      </h1>
                      <p className="mt-1 text-sm text-zinc-500">
                        Search your street address or skip to add it later.
                      </p>
                    </div>

                    <form onSubmit={searchPlaces} className="flex gap-2">
                      <Input
                        value={addressQuery}
                        onChange={(e) => {
                          setAddressQuery(e.target.value);
                          setSelectedPlace(null);
                        }}
                        placeholder="Search street, neighborhood, or city…"
                      />
                      <Button type="submit" variant="outline" disabled={searchingPlaces}>
                        <Search className="h-4 w-4" />
                        {searchingPlaces ? "Searching…" : "Find"}
                      </Button>
                    </form>

                    {places.length > 0 ? (
                      <ul className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 overflow-hidden">
                        {places.map((p, idx) => (
                          <li key={idx}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPlace(p);
                                setAddressQuery(p.address);
                                setPlaces([]);
                              }}
                              className="flex w-full items-start gap-2.5 p-3 text-left text-xs hover:bg-zinc-50 cursor-pointer"
                            >
                              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                              <div>
                                <p className="font-semibold text-zinc-900">{p.name}</p>
                                <p className="text-zinc-500">{p.address}</p>
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {selectedPlace ? (
                      <div className="rounded-xl bg-lime-50 border border-lime-200 px-3.5 py-2.5 text-xs font-medium text-zinc-800 flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-lime-700 shrink-0" />
                        <span className="truncate">{selectedPlace.address}</span>
                      </div>
                    ) : null}

                    <div className="flex items-center justify-between pt-2">
                      <Button variant="ghost" onClick={() => goToStep("name")}>
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Button>
                      <Button size="lg" onClick={() => goToStep("look")}>
                        {selectedPlace || addressQuery.trim() ? "Next" : "Skip for now"}{" "}
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {step === "look" && (
                  <div className="space-y-5">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 5 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        Make it look like yours.
                      </h1>
                    </div>

                    {/* Theme & Colors */}
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                        Colors
                      </label>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {PRESET_THEMES.map((t) => (
                          <button
                            key={t.name}
                            type="button"
                            onClick={() =>
                              patchCard({
                                backgroundColor: t.bg,
                                textColor: t.text,
                                accentColor: t.accent,
                              })
                            }
                            className="flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium hover:bg-zinc-50 cursor-pointer"
                          >
                            <span
                              style={{ backgroundColor: t.bg }}
                              className="h-3.5 w-3.5 rounded-full border border-black/15"
                            />
                            {t.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Pattern & Stamp Style */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                          Pattern
                        </label>
                        <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                          {CARD_PATTERNS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => patchCard({ pattern: p })}
                              className={`rounded-lg border px-2 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                                cardConfig.pattern === p
                                  ? "border-zinc-950 bg-zinc-950 text-white"
                                  : "border-zinc-200 hover:bg-zinc-50"
                              }`}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                          Stamp Style
                        </label>
                        <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                          {STAMP_STYLES.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => patchCard({ stampAppearance: s })}
                              className={`rounded-lg border px-2 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                                cardConfig.stampAppearance === s
                                  ? "border-zinc-950 bg-zinc-950 text-white"
                                  : "border-zinc-200 hover:bg-zinc-50"
                              }`}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Icon & Logo Upload */}
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                        Icon
                      </label>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {CARD_ICONS.map((icon) => (
                          <button
                            key={icon}
                            type="button"
                            onClick={() => patchCard({ icon })}
                            className={`flex h-9 w-9 items-center justify-center rounded-xl border cursor-pointer ${
                              cardConfig.icon === icon
                                ? "border-zinc-950 bg-zinc-950 text-white"
                                : "border-zinc-200 hover:bg-zinc-50"
                            }`}
                          >
                            <LoyaltyIcon icon={icon} className="h-4 w-4" />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-4 w-4" />
                        {cardConfig.businessLogoUrl ? "Replace logo" : "Add your logo"}
                      </Button>
                      {cardConfig.businessLogoUrl ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => patchCard({ businessLogoUrl: null })}
                        >
                          <X className="h-4 w-4" /> Remove
                        </Button>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <Button variant="ghost" onClick={() => goToStep("place")}>
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Button>
                      <Button size="lg" onClick={() => goToStep("rules")}>
                        Next <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {step === "rules" && (
                  <div className="space-y-5">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 6 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        Set your stamps &amp; reward.
                      </h1>
                    </div>

                    {cardConfig.cardType === "stamps" ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-medium">Stamps needed</label>
                          <span className="rounded-lg bg-zinc-100 px-2.5 py-1 font-mono text-xs font-bold">
                            {cardConfig.stampCount} stamps
                          </span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={12}
                          value={cardConfig.stampCount}
                          onChange={(e) =>
                            patchCard({ stampCount: Number(e.target.value) })
                          }
                          className="w-full accent-zinc-950"
                        />
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-sm font-medium">
                            Points per visit
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={cardConfig.pointsPerVisit}
                            onChange={(e) =>
                              patchCard({
                                pointsPerVisit: Math.max(1, Number(e.target.value) || 10),
                              })
                            }
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-sm font-medium">
                            Reward threshold
                          </label>
                          <Input
                            type="number"
                            min={10}
                            value={cardConfig.pointsRewardThreshold}
                            onChange={(e) =>
                              patchCard({
                                pointsRewardThreshold: Math.max(
                                  10,
                                  Number(e.target.value) || 100
                                ),
                              })
                            }
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-sm font-medium">
                        Reward title
                      </label>
                      <Input
                        value={cardConfig.rewardTitle}
                        maxLength={60}
                        onChange={(e) => patchCard({ rewardTitle: e.target.value })}
                      />
                    </div>

                    <label className="flex items-center justify-between rounded-xl border border-zinc-200 p-3.5 cursor-pointer">
                      <div>
                        <p className="text-sm font-semibold">Welcome stamp</p>
                        <p className="text-xs text-zinc-500">
                          Start new customers with 1 free stamp on enrollment.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={cardConfig.welcomeStamp}
                        onChange={(e) =>
                          patchCard({ welcomeStamp: e.target.checked })
                        }
                        className="h-5 w-5 accent-zinc-950"
                      />
                    </label>

                    <div className="flex items-center justify-between pt-2">
                      <Button variant="ghost" onClick={() => goToStep("look")}>
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Button>
                      <Button size="lg" onClick={() => goToStep("message")}>
                        Next <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {step === "message" && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                        Step 7 of 8
                      </p>
                      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
                        What should it say when they walk by?
                      </h1>
                      <p className="mt-1 text-sm text-zinc-500">
                        Tap a preset or write your own lock-screen reminder.
                      </p>
                    </div>

                    <div className="grid gap-2">
                      {[
                        "You're nearby! Show your card to earn a stamp.",
                        `Drop in to ${businessName || "us"} for your next visit!`,
                        `Collect ${cardConfig.stampCount} stamps for ${cardConfig.rewardTitle}.`,
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNearbyMessage(preset)}
                          className={`rounded-xl border px-4 py-3 text-left text-sm font-medium transition cursor-pointer ${
                            nearbyMessage === preset
                              ? "border-zinc-950 bg-zinc-950 text-white"
                              : "border-zinc-200 hover:bg-zinc-50"
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                        Custom message
                      </label>
                      <Input
                        maxLength={120}
                        value={nearbyMessage}
                        onChange={(e) => setNearbyMessage(e.target.value)}
                      />
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <Button variant="ghost" onClick={() => goToStep("rules")}>
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Button>
                      <Button size="lg" onClick={() => goToStep("signup")}>
                        Make my card <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {step === "signup" && (
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
                      Step 8 of 8
                    </p>
                    <h1 className="mt-1 text-2xl font-extrabold tracking-tight">
                      Your card is ready. Where should we keep it?
                    </h1>
                    <p className="mt-1 text-sm text-zinc-500">
                      Make an account and your card + QR code are ready to use.
                    </p>

                    <form onSubmit={handleSignup} className="mt-6 space-y-4">
                      <div>
                        <label className="mb-1 block text-sm font-medium">
                          Your name
                        </label>
                        <Input
                          required
                          value={ownerName}
                          onChange={(e) => setOwnerName(e.target.value)}
                          placeholder="Maya Patel"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-sm font-medium">
                          Work email
                        </label>
                        <Input
                          required
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="maya@business.com"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-sm font-medium">
                          {isIndia
                            ? "WhatsApp number (optional)"
                            : "WhatsApp contact (optional)"}
                        </label>
                        <Input
                          type="tel"
                          value={whatsapp}
                          onChange={(e) => setWhatsapp(e.target.value)}
                          placeholder={isIndia ? "98765 43210" : "+1 555 0199"}
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-sm font-medium">
                          Choose a password
                        </label>
                        <Input
                          required
                          type="password"
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="At least 8 characters"
                        />
                      </div>

                      {errorMsg ? (
                        <div
                          role="alert"
                          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                        >
                          {errorMsg}
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between pt-2">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => goToStep("message")}
                        >
                          <ArrowLeft className="h-4 w-4" /> Back
                        </Button>
                        <Button type="submit" size="lg" disabled={submitting}>
                          {submitting ? "Saving…" : "Save my card"}
                        </Button>
                      </div>
                    </form>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Right: Sticky Live Preview */}
            <div className="lg:sticky lg:top-8 flex flex-col items-center space-y-4">
              {step === "message" ? (
                <div className="w-full max-w-[360px] rounded-3xl border border-zinc-200 bg-zinc-950 p-5 text-white shadow-xl space-y-4">
                  <p className="text-center text-xs text-zinc-400">
                    Lock Screen Preview
                  </p>
                  <div className="rounded-2xl bg-white/15 p-3.5 backdrop-blur-md">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-bold">
                        <Bell className="h-3.5 w-3.5 text-lime-400" />
                        {businessName || cardConfig.title}
                      </span>
                      <span className="text-zinc-300">now</span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-100">{nearbyMessage}</p>
                  </div>
                </div>
              ) : null}

              <LoyaltyCardPreview
                config={{
                  ...cardConfig,
                  title: cardConfig.title || businessName || "Your Business",
                }}
                businessName={businessName || "Your Business"}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
