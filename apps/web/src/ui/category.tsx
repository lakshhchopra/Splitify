import {
  Bus,
  Gift,
  GraduationCap,
  HeartPulse,
  KeyRound,
  Plane,
  Popcorn,
  Shapes,
  ShoppingBag,
  ShoppingBasket,
  Sofa,
  Utensils,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';

import type { Category } from '@domain';

const LOOK: Record<Category, readonly [LucideIcon, string]> = {
  food: [Utensils, '#d9651f'],
  groceries: [ShoppingBasket, '#3f8f2f'],
  rent: [KeyRound, '#5561c9'],
  utilities: [Zap, '#b98900'],
  transport: [Bus, '#2477c9'],
  travel: [Plane, '#0c8fa8'],
  entertainment: [Popcorn, '#c43d7f'],
  household: [Sofa, '#8c6239'],
  health: [HeartPulse, '#cc3b3b'],
  shopping: [ShoppingBag, '#8a4fc4'],
  education: [GraduationCap, '#0f857c'],
  gifts: [Gift, '#bf4560'],
  other: [Shapes, '#6a7670'],
};

export function CategoryTile({ category, size = 40 }: { category: Category; size?: number }) {
  const [Icon, hue] = LOOK[category] ?? LOOK.other;
  return (
    <span
      className="tile"
      style={
        { '--hue': hue, width: size, height: size, borderRadius: size * 0.32 } as CSSProperties
      }
    >
      <Icon size={size * 0.5} strokeWidth={2} aria-hidden />
    </span>
  );
}
