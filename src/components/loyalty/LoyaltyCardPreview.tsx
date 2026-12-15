"use client";

import React from "react";
import { MotionConfig, motion } from "framer-motion";
import { Check, Gift } from "lucide-react";
import type { CardConfigV1 } from "@/domains/card_templates/schema";
import { LoyaltyIcon } from "@/components/loyalty/LoyaltyIcon";

interface LoyaltyCardPreviewProps {
  config: CardConfigV1;
  businessName?: string;
  customerName?: string;
  stamps?: number;
  points?: number;
  cardCode?: string;
  qrDataUrl?: string | null;
}

function getPatternStyle(
  pattern: CardConfigV1["pattern"],
  textColor: string
): React.CSSProperties {
  const tint = `${textColor}14`;
  switch (pattern) {
    case "dots":
      return {
        backgroundImage: `radial-gradient(${tint} 1.5px, transparent 1.5px)`,
        backgroundSize: "16px 16px",
      };
    case "grid":
      return {
        backgroundImage: `linear-gradient(to right, ${tint} 1px, transparent 1px), linear-gradient(to bottom, ${tint} 1px, transparent 1px)`,
        backgroundSize: "20px 20px",
      };
    case "lines":
      return {
        backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 10px, ${tint} 10px, ${tint} 11px)`,
      };
    case "rings":
      return {
        backgroundImage: `radial-gradient(circle at 88% 12%, ${tint} 0%, transparent 45%), radial-gradient(circle at 12% 88%, ${tint} 0%, transparent 40%)`,
      };
    case "waves":
      return {
        backgroundImage: `radial-gradient(ellipse at 50% 0%, ${tint} 0%, transparent 65%)`,
      };
    default:
      return {};
  }
}

export function LoyaltyCardPreview({
  config,
  businessName,
  customerName = "Alex Rivera",
  stamps,
  points = 0,
  cardCode,
  qrDataUrl,
}: LoyaltyCardPreviewProps) {
  const activeStamps =
    typeof stamps === "number" ? stamps : config.welcomeStamp ? 1 : 0;
  const totalSlots = config.stampCount;
  const cols = totalSlots <= 6 ? 3 : 4;
  const rewardReady =
    config.cardType === "stamps"
      ? activeStamps >= totalSlots
      : points >= (config.pointsRewardThreshold ?? 100);

  return (
    <MotionConfig reducedMotion="user">
    <motion.div
      layout
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      style={{
        backgroundColor: config.backgroundColor,
        color: config.textColor,
        ...getPatternStyle(config.pattern, config.textColor),
      }}
      className="relative w-full max-w-[360px] overflow-hidden rounded-3xl p-5 shadow-2xl ring-1 ring-black/10 select-none"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {config.businessLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={config.businessLogoUrl}
              alt={businessName || config.title}
              className="h-10 w-10 rounded-xl object-cover ring-1 ring-white/20 shrink-0"
            />
          ) : (
            <div
              style={{
                backgroundColor: config.accentColor || "#a3e635",
                color: "#111827",
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-xs"
            >
              <LoyaltyIcon icon={config.icon} className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-tight">
              {config.title || businessName || "Loyalty Card"}
            </p>
            {config.description ? (
              <p className="truncate text-xs opacity-75">{config.description}</p>
            ) : null}
          </div>
        </div>
        <span
          style={{
            borderColor: `${config.textColor}30`,
          }}
          className="shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider opacity-85"
        >
          {config.cardType === "stamps"
            ? `${Math.min(activeStamps, totalSlots)}/${totalSlots}`
            : `${points} pts`}
        </span>
      </div>

      {/* Stamp Grid or Points Bar */}
      <div className="my-5 rounded-2xl bg-black/15 p-3.5 backdrop-blur-xs">
        {config.cardType === "stamps" ? (
          <div
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            className="grid gap-2.5"
          >
            {Array.from({ length: totalSlots }).map((_, idx) => {
              const filled = idx < activeStamps;
              const isFinal = idx === totalSlots - 1;
              const halfwayIndex = Math.ceil(totalSlots / 2) - 1;
              const isHalfway =
                Boolean(config.halfwayRewardTitle?.trim()) &&
                idx === halfwayIndex &&
                !isFinal;
              return (
                <motion.div
                  key={idx}
                  initial={false}
                  animate={{ scale: filled ? 1 : 0.96 }}
                  title={isHalfway ? `Halfway reward: ${config.halfwayRewardTitle}` : undefined}
                  style={{
                    backgroundColor: filled
                      ? config.accentColor || "#a3e635"
                      : `${config.textColor}15`,
                    color: filled ? "#111827" : config.textColor,
                    borderColor:
                      config.stampAppearance === "ring" || isHalfway
                        ? config.accentColor || "#a3e635"
                        : `${config.textColor}25`,
                  }}
                  className={`flex aspect-square items-center justify-center rounded-full border transition-colors ${
                    config.stampAppearance === "ring" || isHalfway ? "border-2" : "border"
                  }`}
                >
                  {filled ? (
                    config.stampAppearance === "seal" ? (
                      <Check className="h-4 w-4 stroke-[2.75]" />
                    ) : (
                      <LoyaltyIcon icon={config.icon} className="h-4 w-4" />
                    )
                  ) : isFinal ? (
                    <Gift className="h-4 w-4 opacity-50" />
                  ) : (
                    <span className="text-[11px] font-semibold opacity-40">
                      {idx + 1}
                    </span>
                  )}
                </motion.div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2 py-2">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-extrabold">{points} pts</span>
              <span className="text-xs opacity-75">
                Goal: {config.pointsRewardThreshold ?? 100} pts
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (points / Math.max(1, config.pointsRewardThreshold ?? 100)) *
                        100
                    )
                  )}%`,
                  backgroundColor: config.accentColor || "#a3e635",
                }}
                className="h-full rounded-full transition-all"
              />
            </div>
            <p className="text-xs opacity-75">
              Earn {config.pointsPerVisit ?? 10} points every visit
            </p>
          </div>
        )}
      </div>

      {/* Reward Banner */}
      <div
        style={{
          backgroundColor: rewardReady
            ? config.accentColor || "#a3e635"
            : `${config.textColor}12`,
          color: rewardReady ? "#111827" : config.textColor,
        }}
        className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Gift className="h-4 w-4 shrink-0" />
          <span className="truncate font-semibold">
            {rewardReady ? `Reward Ready: ${config.rewardTitle}` : config.rewardTitle}
          </span>
        </div>
        {rewardReady ? (
          <span className="shrink-0 rounded-md bg-black/15 px-1.5 py-0.5 text-[10px] font-bold uppercase">
            Unlocked
          </span>
        ) : null}
      </div>

      {config.halfwayRewardTitle?.trim() || config.customerMessage?.trim() ? (
        <div className="mt-2 space-y-1 text-[11px] opacity-80">
          {config.halfwayRewardTitle?.trim() ? (
            <p className="truncate">
              <span className="font-semibold">Halfway ({Math.ceil(totalSlots / 2)}/{totalSlots}):</span>{" "}
              {config.halfwayRewardTitle}
            </p>
          ) : null}
          {config.customerMessage?.trim() ? (
            <p className="truncate italic">{config.customerMessage}</p>
          ) : null}
        </div>
      ) : null}

      {/* Member & QR Footer */}
      <div className="mt-4 flex items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider opacity-60">Member</p>
          <p className="truncate text-sm font-semibold">{customerName}</p>
          {cardCode ? (
            <p className="font-mono text-[11px] opacity-70">{cardCode}</p>
          ) : null}
        </div>
        {qrDataUrl ? (
          <div className="rounded-xl bg-white p-1.5 shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt="Card QR" className="h-14 w-14" />
          </div>
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-current/25 text-[10px] opacity-60">
            QR Code
          </div>
        )}
      </div>
    </motion.div>
    </MotionConfig>
  );
}
