import Link from "next/link";

export default function CookiesPage() {
  return (
    <div className="min-h-screen bg-[#fafaf9] px-6 py-12">
      <article className="mx-auto max-w-3xl rounded-3xl border border-zinc-200 bg-white p-8 shadow-xs space-y-6 text-sm text-zinc-700 leading-relaxed">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
          <h1 className="text-3xl font-extrabold text-zinc-950">Cookie Policy</h1>
          <Link href="/" className="text-xs font-semibold underline">
            Back to home
          </Link>
        </div>

        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Legal Review Notice:</strong> Review cookie disclosures with legal counsel for GDPR/ePrivacy/CCPA applicability in your target regions.
        </p>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">1. Essential Cookies</h2>
          <p>
            We use strictly necessary HTTP-only session cookies (`sb-*` for Supabase Auth or `sc_session` in local development) and `sc_consent` to remember your cookie choice. These are required for secure login and staff counter operations.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">2. Optional Analytics</h2>
          <p>
            If configured and consented to via the cookie banner, StampCraft loads Umami analytics to measure aggregate page views. Non-essential analytics scripts are not loaded unless you select &ldquo;Accept all&rdquo;.
          </p>
        </section>
      </article>
    </div>
  );
}
