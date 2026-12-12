import Link from "next/link";

export default function TermsPage() {
  const contactEmail =
    process.env.NEXT_PUBLIC_CONTACT_EMAIL || "support@example.com";

  return (
    <div className="min-h-screen bg-[#fafaf9] px-6 py-12">
      <article className="mx-auto max-w-3xl rounded-3xl border border-zinc-200 bg-white p-8 shadow-xs space-y-6 text-sm text-zinc-700 leading-relaxed">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
          <h1 className="text-3xl font-extrabold text-zinc-950">Terms of Service</h1>
          <Link href="/" className="text-xs font-semibold underline">
            Back to home
          </Link>
        </div>

        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Legal Review Notice:</strong> These terms are a launch template and must be reviewed by qualified legal counsel for your jurisdiction before commercial operation.
        </p>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">1. Platform Role</h2>
          <p>
            StampCraft provides digital loyalty card software for independent businesses. Each participating business is solely responsible for honoring the rewards it configures.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">2. Fair Use &amp; Security</h2>
          <p>
            Stamps and points may only be issued by authorized staff members. Attempting to forge QR tokens, replay transactions, or access another business&apos;s data is prohibited.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">3. Reviews &amp; Rewards</h2>
          <p>
            Links to external review platforms (such as Google Reviews) are strictly optional and never required to earn or redeem loyalty rewards.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-zinc-950">4. Contact</h2>
          <p>
            Questions regarding these terms may be directed to{" "}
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
