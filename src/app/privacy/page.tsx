import Link from "next/link";

export default function PrivacyPage() {
  const contactEmail =
    process.env.NEXT_PUBLIC_CONTACT_EMAIL || "privacy@example.com";

  return (
    <div className="min-h-screen bg-[#fafaf9] px-6 py-12">
      <article className="mx-auto max-w-3xl rounded-3xl border border-zinc-200 bg-white p-8 shadow-xs space-y-6 text-sm text-zinc-700 leading-relaxed">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
          <h1 className="text-3xl font-extrabold text-zinc-950">Privacy Policy</h1>
          <Link href="/" className="text-xs font-semibold underline">
            Back to home
          </Link>
        </div>

        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Legal Review Notice:</strong> This document is a structured template and includes configurable placeholders. Have a qualified legal professional review it before public launch.
        </p>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">1. Data We Collect</h2>
          <p>
            When you register a business or join a business loyalty programme on StampCraft, we collect your name, email address or phone number, business details, and optional marketing consent preferences.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">2. Loyalty Transactions &amp; Balances</h2>
          <p>
            Every stamp, point award, and reward redemption is stored in an immutable ledger scoped strictly to the issuing business. Other businesses on StampCraft cannot access your card or transaction history.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">3. Google Wallet &amp; Location Features</h2>
          <p>
            If a business enables Google Wallet, your card code and balance are synced to your Google Wallet pass. Businesses may configure store coordinates so your device OS can display passive nearby reminders if you have granted location permissions; entering a location never automatically awards points.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">4. Third-Party Services</h2>
          <p>
            StampCraft relies on Supabase (PostgreSQL database, authentication, and file storage), Vercel (application hosting), Google Wallet (when enabled), and optional privacy-friendly analytics (loaded only after cookie consent).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">5. Retention, Deletion &amp; Contact</h2>
          <p>
            Loyalty records are retained while the business programme is active. You may unsubscribe from promotional notifications anytime or request data deletion by contacting{" "}
            <a href={`mailto:${contactEmail}`} className="font-semibold underline">
              {contactEmail}
            </a>
            .
          </p>
        </section>
      </article>
    </div>
  );
}
