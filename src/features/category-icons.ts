import type { IconName } from '@/components/icon';
import { CATEGORIES, type Category } from '@/domain/records';

const ICONS: Record<Category, IconName> = {
  food: 'silverware-fork-knife',
  groceries: 'cart-outline',
  rent: 'home-city-outline',
  utilities: 'lightning-bolt-outline',
  transport: 'bus',
  travel: 'airplane',
  entertainment: 'movie-open-outline',
  household: 'sofa-outline',
  health: 'heart-pulse',
  shopping: 'shopping-outline',
  education: 'school-outline',
  other: 'dots-horizontal',
};

export const categoryIcon = (category: string): IconName =>
  category in ICONS ? ICONS[category as Category] : ICONS.other;

export const CATEGORY_OPTIONS = Object.entries(CATEGORIES).map(([value, label]) => ({
  value: value as Category,
  label,
  icon: categoryIcon(value),
}));
