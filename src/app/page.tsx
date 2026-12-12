import Link from "next/link";
import { ArrowRight, CheckCircle2, QrCode, ShieldCheck, Smartphone, Sparkles } from "lucide-react";
import { LoyaltyCardPreview } from "@/components/loyalty/LoyaltyCardPreview";
import { DEFAULT_CARD_CONFIG } from "@/domains/card_templates/schema";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#fafaf9] text-zinc-950">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2.5 font-extrabold tracking-tight text-lg">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
            <Sparkles className="h-4 w-4" />
          </span>
          StampCraft
        </Link>
        <nav className="flex items-center gap-3 text-sm font-medium">
          <Link href="/login" className="rounded-xl px-3.5 py-2 text-zinc-700 hover:bg-zinc-100">
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-white hover:bg-zinc-800"
          >
            Create your card <ArrowRight className="h-4 w-4" />
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 pt-10 pb-24">
        <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-semibold text-zinc-700">
              <span className="h-2 w-2 rounded-full bg-lime-500" />
              No app download required for customers
            </span>
            <h1 className="text-4xl font-extrabold tracking-tight text-zinc-950 sm:text-6xl leading-[1.06]">
              Digital loyalty cards built for your counter.
            </h1>
            <p className="max-w-xl text-lg text-zinc-600 leading-relaxed">
              Launch a custom stamp or points card in 2 minutes. Customers scan your counter QR to enroll on any phone; staff issue stamps with one tap.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/signup"
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-zinc-950 px-6 text-base font-semibold text-white hover:bg-zinc-800 shadow-sm"
              >
                Build your loyalty card <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/staff"
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-6 text-base font-semibold text-zinc-900 hover:bg-zinc-50"
              >
                Staff counter
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-4 sm:grid-cols-3 text-xs font-medium text-zinc-600">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-lime-600 shrink-0" />
                100 free stamps
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-lime-600 shrink-0" />
                Atomic ledger
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-lime-600 shrink-0" />
                Multi-tenant RLS
              </div>
            </div>
          </div>

          <div className="flex justify-center">
            <LoyaltyCardPreview
              config={{
                ...DEFAULT_CARD_CONFIG,
                title: "Roast & Co.",
                description: "Every 8th coffee is on us",
                rewardTitle: "Free barista coffee",
              }}
              stamps={5}
              cardCode="FV-9A4C21"
            />
          </div>
        </div>

        <section className="mt-24 grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-zinc-200 bg-white p-6">
            <QrCode className="h-6 w-6 text-zinc-900" />
            <h2 className="mt-4 text-lg font-bold">1. QR Enrollment</h2>
            <p className="mt-1.5 text-sm text-zinc-600">
              Print your business-specific signed QR code. Customers scan and get their mobile web card in seconds.
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-6">
            <Smartphone className="h-6 w-6 text-zinc-900" />
            <h2 className="mt-4 text-lg font-bold">2. Staff Counter</h2>
            <p className="mt-1.5 text-sm text-zinc-600">
              Authenticated staff verify customer cards and issue stamps with idempotent, atomic PostgreSQL transactions.
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-6">
            <ShieldCheck className="h-6 w-6 text-zinc-900" />
            <h2 className="mt-4 text-lg font-bold">3. Tenant Isolation</h2>
            <p className="mt-1.5 text-sm text-zinc-600">
              Every customer, card, transaction, and reward is strictly scoped to your business with Row Level Security.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-white py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-zinc-500">
          <span>StampCraft Digital Loyalty</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-zinc-900 underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-zinc-900 underline">
              Terms of Service
            </Link>
            <Link href="/cookies" className="hover:text-zinc-900 underline">
              Cookie Policy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
