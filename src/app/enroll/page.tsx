"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function EnrollForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/enroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          fullName,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || "Enrollment failed.");
        setLoading(false);
        return;
      }
      router.push(json.cardUrl);
    } catch {
      setError("Network error. Please try again.");
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="rounded-3xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-extrabold">Invalid QR Code</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Please scan the loyalty QR code at the business counter to enroll.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm">
      <h1 className="text-2xl font-extrabold tracking-tight">Join Loyalty Club</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Get your digital loyalty card instantly—no app download needed.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label className="mb-1.5 block text-sm font-medium">Full name</label>
          <Input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Alex Rivera"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium">Email</label>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="alex@example.com"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium">
            Phone number (or provide email above)
          </label>
          <Input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+1 555 0142"
          />
        </div>

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
            {error}
          </div>
        ) : null}

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? "Creating your card…" : "Get my loyalty card"}
        </Button>
      </form>
    </div>
  );
}

export default function EnrollPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#fafaf9] px-5 py-10">
      <div className="mb-6 flex items-center gap-2 font-extrabold text-lg">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
          <Sparkles className="h-4 w-4" />
        </span>
        StampCraft
      </div>
      <div className="w-full max-w-md">
        <Suspense fallback={<div className="p-8 text-center text-sm">Loading…</div>}>
          <EnrollForm />
        </Suspense>
      </div>
    </div>
  );
}
