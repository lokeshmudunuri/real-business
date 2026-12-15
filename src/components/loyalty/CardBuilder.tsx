"use client";

import React, { useRef } from "react";
import { Upload, X } from "lucide-react";
import {
  CARD_ICONS,
  CARD_PATTERNS,
  CARD_TYPES,
  STAMP_STYLES,
  type CardConfigV1,
} from "@/domains/card_templates/schema";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LoyaltyCardPreview } from "@/components/loyalty/LoyaltyCardPreview";
import { LoyaltyIcon } from "@/components/loyalty/LoyaltyIcon";

interface CardBuilderProps {
  value: CardConfigV1;
  onChange: (next: CardConfigV1) => void;
  businessId?: string;
  businessName?: string;
  onSave?: () => Promise<void>;
  saving?: boolean;
  saveLabel?: string;
}

const PRESET_THEMES = [
  { name: "Obsidian", bg: "#141619", text: "#f8fafc", accent: "#a3e635" },
  { name: "Espresso", bg: "#2b1d16", text: "#fef3c7", accent: "#f59e0b" },
  { name: "Matcha", bg: "#143326", text: "#ecfdf5", accent: "#6ee7b7" },
  { name: "Cobalt", bg: "#172554", text: "#eff6ff", accent: "#60a5fa" },
  { name: "Porcelain", bg: "#f4f4f5", text: "#18181b", accent: "#18181b" },
];

export function CardBuilder({
  value,
  onChange,
  businessId,
  businessName,
  onSave,
  saving = false,
  saveLabel = "Save card design",
}: CardBuilderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function patch(partial: Partial<CardConfigV1>) {
    onChange({ ...value, ...partial });
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (businessId) {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/businesses/${businessId}/logo`, {
        method: "POST",
        body: fd,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.logoUrl) {
          patch({ businessLogoUrl: json.logoUrl });
          return;
        }
      }
    }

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
        patch({ businessLogoUrl: canvas.toDataURL("image/png") });
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_380px] lg:items-start">
      <div className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs">
        {/* Card Type */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Program Type
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {CARD_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => patch({ cardType: type })}
                className={`rounded-xl border px-4 py-2.5 text-left text-sm font-semibold transition cursor-pointer ${
                  value.cardType === type
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                {type === "stamps" ? "Stamp Card (4–12)" : "Points Card"}
              </button>
            ))}
          </div>
        </div>

        {/* Title & Description */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-800">
              Card title
            </label>
            <Input
              value={value.title}
              maxLength={60}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder="e.g. Morning Brew Club"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-800">
              Reward title
            </label>
            <Input
              value={value.rewardTitle}
              maxLength={60}
              onChange={(e) => patch({ rewardTitle: e.target.value })}
              placeholder="e.g. Free flat white"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-800">
              Card description
            </label>
            <Input
              value={value.description}
              maxLength={140}
              onChange={(e) => patch({ description: e.target.value })}
              placeholder="Collect stamps on every visit"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-800">
              Business logo (optional)
            </label>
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
                className="flex-1"
              >
                <Upload className="h-4 w-4" />
                {value.businessLogoUrl ? "Replace logo" : "Upload PNG / JPG"}
              </Button>
              {value.businessLogoUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => patch({ businessLogoUrl: null })}
                  title="Remove logo"
                >
                  <X className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Colors */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Color Theme
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {PRESET_THEMES.map((t) => (
              <button
                key={t.name}
                type="button"
                onClick={() =>
                  patch({
                    backgroundColor: t.bg,
                    textColor: t.text,
                    accentColor: t.accent,
                  })
                }
                className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium hover:bg-zinc-50 cursor-pointer"
              >
                <span
                  style={{ backgroundColor: t.bg }}
                  className="h-3.5 w-3.5 rounded-full border border-black/15"
                />
                {t.name}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <label className="flex items-center justify-between rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium">
              <span>Background</span>
              <input
                type="color"
                value={value.backgroundColor}
                onChange={(e) => patch({ backgroundColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium">
              <span>Text</span>
              <input
                type="color"
                value={value.textColor}
                onChange={(e) => patch({ textColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium">
              <span>Accent</span>
              <input
                type="color"
                value={value.accentColor}
                onChange={(e) => patch({ accentColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>
          </div>
        </div>

        {/* Pattern & Stamp Style */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Background Pattern
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {CARD_PATTERNS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => patch({ pattern: p })}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                    value.pattern === p
                      ? "border-zinc-950 bg-zinc-950 text-white"
                      : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Stamp Appearance
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {STAMP_STYLES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => patch({ stampAppearance: s })}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                    value.stampAppearance === s
                      ? "border-zinc-950 bg-zinc-950 text-white"
                      : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Icon Picker */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Card Icon
          </label>
          <div className="flex flex-wrap gap-2">
            {CARD_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => patch({ icon })}
                title={icon}
                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition cursor-pointer ${
                  value.icon === icon
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                <LoyaltyIcon icon={icon} className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>

        {/* Stamp Count / Points & Welcome Stamp */}
        {value.cardType === "stamps" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-zinc-800">
                Stamps required for reward
              </label>
              <span className="rounded-lg bg-zinc-100 px-2.5 py-1 font-mono text-xs font-bold">
                {value.stampCount} stamps
              </span>
            </div>
            <input
              type="range"
              min={4}
              max={12}
              value={value.stampCount}
              onChange={(e) => patch({ stampCount: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-800">
                Points per visit
              </label>
              <Input
                type="number"
                min={1}
                max={1000}
                value={value.pointsPerVisit}
                onChange={(e) =>
                  patch({ pointsPerVisit: Math.max(1, Number(e.target.value) || 10) })
                }
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-800">
                Points for reward
              </label>
              <Input
                type="number"
                min={10}
                max={100000}
                value={value.pointsRewardThreshold}
                onChange={(e) =>
                  patch({
                    pointsRewardThreshold: Math.max(10, Number(e.target.value) || 100),
                  })
                }
              />
            </div>
          </div>
        )}

        <label className="flex items-center justify-between rounded-xl border border-zinc-200 p-3.5 cursor-pointer">
          <div>
            <p className="text-sm font-semibold text-zinc-900">Welcome stamp</p>
            <p className="text-xs text-zinc-500">
              Give new customers 1 free stamp immediately when they enroll.
            </p>
          </div>
          <input
            type="checkbox"
            checked={value.welcomeStamp}
            onChange={(e) => patch({ welcomeStamp: e.target.checked })}
            className="h-5 w-5 accent-zinc-950"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-800">
              Halfway reward (optional)
            </label>
            <Input
              value={value.halfwayRewardTitle ?? ""}
              maxLength={60}
              onChange={(e) => patch({ halfwayRewardTitle: e.target.value })}
              placeholder="e.g. Free cookie at 50%"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-800">
              Customer-facing message (optional)
            </label>
            <Input
              value={value.customerMessage ?? ""}
              maxLength={160}
              onChange={(e) => patch({ customerMessage: e.target.value })}
              placeholder="e.g. Show this card on every visit!"
            />
          </div>
        </div>

        {onSave ? (
          <Button onClick={onSave} disabled={saving} size="lg" className="w-full">
            {saving ? "Saving…" : saveLabel}
          </Button>
        ) : null}
      </div>

      {/* Live Preview */}
      <div className="lg:sticky lg:top-8 flex flex-col items-center space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Live Customer Preview
        </p>
        <LoyaltyCardPreview config={value} businessName={businessName} />
      </div>
    </div>
  );
}
