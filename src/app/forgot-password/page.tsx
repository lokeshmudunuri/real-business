"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"link" | "otp">("link");
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === "link") {
        const res = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error || "Could not send password reset email.");
        } else {
          setMessage("If an account exists for that email, a reset link has been sent.");
        }
      } else if (!otpSent) {
        const res = await fetch("/api/auth/otp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "send", email, purpose: "reset" }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error || "Could not send verification code.");
        } else {
          setOtpSent(true);
          setMessage(json?.message || "Verification code sent.");
        }
      } else {
        const res = await fetch("/api/auth/otp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "verify_and_reset",
            email,
            code,
            newPassword,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error || "Could not verify code.");
        } else {
          setMessage(json?.message || "Password updated. You can now sign in.");
        }
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#fafaf9] px-6">
      <Link href="/" className="mb-8 flex items-center gap-2 font-extrabold text-xl">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-950 text-lime-400">
          <Sparkles className="h-4 w-4" />
        </span>
        StampCraft
      </Link>

      <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-extrabold tracking-tight">Reset your password</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Choose a recovery link or a 6-digit email verification code.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-zinc-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode("link");
              setError(null);
              setMessage(null);
            }}
            className={`rounded-lg py-2 cursor-pointer ${
              mode === "link" ? "bg-white text-zinc-950 shadow-xs" : "text-zinc-600"
            }`}
          >
            Reset Link
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("otp");
              setError(null);
              setMessage(null);
            }}
            className={`rounded-lg py-2 cursor-pointer ${
              mode === "otp" ? "bg-white text-zinc-950 shadow-xs" : "text-zinc-600"
            }`}
          >
            6-Digit Email Code
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@business.com"
          />

          {mode === "otp" && otpSent ? (
            <>
              <Input
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit verification code"
              />
              <Input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 characters)"
              />
            </>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
              {error}
            </div>
          ) : null}

          {message ? (
            <div className="rounded-xl border border-lime-300 bg-lime-50 px-3.5 py-2.5 text-sm font-medium text-zinc-900">
              {message}
            </div>
          ) : null}

          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading
              ? "Please wait…"
              : mode === "link"
              ? "Send reset link"
              : otpSent
              ? "Verify code & set password"
              : "Send 6-digit code"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-500">
          <Link href="/login" className="font-semibold text-zinc-950 underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
