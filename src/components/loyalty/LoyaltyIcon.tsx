import {
  Coffee,
  Scissors,
  PawPrint,
  Heart,
  Star,
  Leaf,
  Sparkles,
  Dumbbell,
  Croissant,
  Droplet,
  Flower2,
  Zap,
} from "lucide-react";
import type { CardConfigV1 } from "@/domains/card_templates/schema";

export function LoyaltyIcon({
  icon,
  className = "w-4 h-4",
}: {
  icon: CardConfigV1["icon"];
  className?: string;
}) {
  switch (icon) {
    case "coffee":
      return <Coffee className={className} />;
    case "scissors":
      return <Scissors className={className} />;
    case "paw":
      return <PawPrint className={className} />;
    case "heart":
      return <Heart className={className} />;
    case "star":
      return <Star className={className} />;
    case "leaf":
      return <Leaf className={className} />;
    case "sparkle":
      return <Sparkles className={className} />;
    case "dumbbell":
      return <Dumbbell className={className} />;
    case "croissant":
      return <Croissant className={className} />;
    case "drop":
      return <Droplet className={className} />;
    case "flower":
      return <Flower2 className={className} />;
    case "bolt":
      return <Zap className={className} />;
  }
}
