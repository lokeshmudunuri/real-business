"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ExternalLink,
  Gift,
  Globe,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  Star,
  Utensils,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface BusinessHubData {
  business: {
    name: string;
    category: string;
    logo_url: string | null;
    google_reviews_url: string | null;
    website_url: string | null;
    menu_url: string | null;
    contact_phone: string | null;
    contact_email: string | null;
    description: string | null;
  };
  location: {
    name: string;
    address: string | null;
  } | null;
  program: {
    id: string;
    name: string;
    program_type: "stamps" | "points";
    stamps_required: number;
    points_per_visit: number;
    points_reward_threshold: number;
    reward_title: string;
    reward_description: string | null;
    welcome_stamp: boolean | number;
  };
  enrollToken: string;
  walletStatus: {
    google: { configured: boolean; reason: string | null };
  };
}

function BusinessHubContent() {
  const params = useParams<{ publicCode: string }>();
  const router = useRouter();
  const [data, setData] = useState<BusinessHubData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [savedCardToken, setSavedCardToken] = useState<string | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(`sc_card_${params.publicCode}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage
      if (stored) setSavedCardToken(stored);
    } catch {
      // ignore
    }

    fetch(`/api/b/${encodeURIComponent(params.publicCode)}`, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) {
          setError(json?.error || "Business QR unavailable");
        } else {
          setData(json);
        }
      })
      .catch(() => setError("Could not load business page."))
      .finally(() => setLoading(false));
  }, [params.publicCode]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setEnrolling(true);
    setEnrollError(null);

    try {
      const res = await fetch("/api/enroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: data.enrollToken,
          fullName,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          marketingConsent,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setEnrollError(json?.error || "Could not join loyalty programme.");
        setEnrolling(false);
        return;
      }
      try {
        localStorage.setItem(`sc_card_${params.publicCode}`, json.publicToken);
      } catch {
        // ignore
      }
      router.push(json.cardUrl);
    } catch {
      setEnrollError("Network error. Please try again.");
      setEnrolling(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-sm text-zinc-500">
        Loading loyalty hub…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] px-6">
        <div className="max-w-md rounded-3xl border border-zinc-200 bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold">QR Code Unavailable</h1>
          <p className="mt-2 text-sm text-zinc-600">{error || "Business not found."}</p>
        </div>
      </div>
    );
  }

  const { business, location, program } = data;

  return (
    <div className="min-h-screen bg-[#fafaf9] px-4 py-8">
      <div className="mx-auto max-w-md space-y-5">
        {/* 1. Business Header & Logo */}
        <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-3.5">
            {business.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={business.logo_url}
                alt={business.name}
                className="h-14 w-14 rounded-2xl object-cover ring-1 ring-zinc-200"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-950 text-lime-400">
                <Sparkles className="h-6 w-6" />
              </div>
            )}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                {business.category}
              </p>
              <h1 className="text-2xl font-extrabold tracking-tight">{business.name}</h1>
            </div>
          </div>
          {business.description ? (
            <p className="mt-3 text-sm text-zinc-600">{business.description}</p>
          ) : null}
        </div>

        {/* Returning Customer Card Link */}
        {savedCardToken ? (
          <Link
            href={`/c/${savedCardToken}`}
            className="flex items-center justify-between rounded-2xl border border-lime-300 bg-lime-50 px-5 py-4 text-sm font-bold text-zinc-950 hover:bg-lime-100"
          >
            <span>Open my existing loyalty card &amp; balance</span>
            <ExternalLink className="h-4 w-4" />
          </Link>
        ) : null}

        {/* 2. Loyalty Programme Summary */}
        <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-lime-700">
            <Gift className="h-4 w-4" /> Loyalty Programme
          </div>
          <h2 className="text-lg font-extrabold">{program.name}</h2>
          <p className="text-sm text-zinc-600">
            {program.program_type === "stamps"
              ? `Collect ${program.stamps_required} stamps to unlock: `
              : `Earn ${program.points_per_visit} pts/visit (goal ${program.points_reward_threshold} pts): `}
            <strong className="text-zinc-950">{program.reward_title}</strong>
          </p>
          {Boolean(program.welcome_stamp) ? (
            <p className="text-xs font-semibold text-lime-700">
              Includes 1 free welcome stamp when you join!
            </p>
          ) : null}
        </div>

        {/* 3. Join Loyalty Programme Form */}
        <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
          <h2 className="text-lg font-extrabold">Join Loyalty Programme</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Get your digital loyalty card immediately—no app download required.
          </p>

          <form onSubmit={handleJoin} className="mt-4 space-y-3">
            <Input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your full name"
            />
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
            />
            <Input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number (or provide email above)"
            />

            <label className="flex items-start gap-2.5 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600 cursor-pointer">
              <input
                type="checkbox"
                checked={marketingConsent}
                onChange={(e) => setMarketingConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-zinc-950"
              />
              <span>
                I agree to receive loyalty updates and reward notifications from{" "}
                {business.name}. You can unsubscribe anytime.
              </span>
            </label>

            {enrollError ? (
              <p className="text-xs font-medium text-red-600">{enrollError}</p>
            ) : null}

            <Button type="submit" size="lg" className="w-full" disabled={enrolling}>
              {enrolling ? "Creating your card…" : "Join & get my loyalty card"}
            </Button>
          </form>
        </div>

        {/* 4. Actions: Google Reviews, Menu, Website */}
        <div className="grid gap-2.5">
          {business.google_reviews_url ? (
            <a
              href={business.google_reviews_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white px-5 py-3.5 text-sm font-semibold text-zinc-900 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2.5">
                <Star className="h-4 w-4 text-amber-500" /> Leave a Google Review
              </span>
              <ExternalLink className="h-4 w-4 text-zinc-400" />
            </a>
          ) : null}

          {business.menu_url ? (
            <a
              href={business.menu_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white px-5 py-3.5 text-sm font-semibold text-zinc-900 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2.5">
                <Utensils className="h-4 w-4 text-zinc-600" /> View Menu
              </span>
              <ExternalLink className="h-4 w-4 text-zinc-400" />
            </a>
          ) : null}

          {business.website_url ? (
            <a
              href={business.website_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white px-5 py-3.5 text-sm font-semibold text-zinc-900 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2.5">
                <Globe className="h-4 w-4 text-zinc-600" /> Visit Website
              </span>
              <ExternalLink className="h-4 w-4 text-zinc-400" />
            </a>
          ) : null}
        </div>

        {/* 5. Address & Contact */}
        {(location?.address || business.contact_phone || business.contact_email) ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-2 text-xs text-zinc-600">
            {location?.address ? (
              <p className="flex items-start gap-2">
                <MapPin className="h-4 w-4 shrink-0 text-zinc-500" />
                <span>{location.address}</span>
              </p>
            ) : null}
            {business.contact_phone ? (
              <p className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-zinc-500" />
                <a href={`tel:${business.contact_phone}`} className="underline">
                  {business.contact_phone}
                </a>
              </p>
            ) : null}
            {business.contact_email ? (
              <p className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-zinc-500" />
                <a href={`mailto:${business.contact_email}`} className="underline">
                  {business.contact_email}
                </a>
              </p>
            ) : null}
          </div>
        ) : null}

        <p className="text-center text-[11px] text-zinc-400">
          Powered by StampCraft ·{" "}
          <Link href="/privacy" className="underline">
            Privacy
          </Link>{" "}
          ·{" "}
          <Link href="/terms" className="underline">
            Terms
          </Link>{" "}
          ·{" "}
          <Link href="/cookies" className="underline">
            Cookies
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function BusinessHubPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-sm text-zinc-500">
          Loading…
        </div>
      }
    >
      <BusinessHubContent />
    </Suspense>
  );
}
