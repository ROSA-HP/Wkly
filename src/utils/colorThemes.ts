import { AllowedColorName, Category, Task } from '../types';

export interface TaskThemeTokens {
  cardClasses: string;
  badgeClasses: string;
  swatchBg: string;
  accentHex: string;
}

export const ALLOWED_COLOR_LIST: AllowedColorName[] = [
  'Pink',
  'Blue',
  'Green',
  'Yellow',
  'Lavender',
  'Peach',
  'Mint',
  'Coral',
  'Lilac',
  'Soft Gray',
];

export const COLOR_NAME_THEMES: Record<AllowedColorName, TaskThemeTokens> = {
  Pink: {
    cardClasses: 'bg-[#FFD1DC] border-black dark:bg-[#2A161D] dark:border-[#F472B6]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#F472B6] dark:border-[#F472B6]',
    swatchBg: 'bg-[#FFD1DC]',
    accentHex: '#F472B6',
  },
  Blue: {
    cardClasses: 'bg-[#BAE6FD] border-black dark:bg-[#132637] dark:border-[#38BDF8]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#38BDF8] dark:border-[#38BDF8]',
    swatchBg: 'bg-[#BAE6FD]',
    accentHex: '#38BDF8',
  },
  Green: {
    cardClasses: 'bg-[#BBF7D0] border-black dark:bg-[#122A21] dark:border-[#4ADE80]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#4ADE80] dark:border-[#4ADE80]',
    swatchBg: 'bg-[#BBF7D0]',
    accentHex: '#4ADE80',
  },
  Yellow: {
    cardClasses: 'bg-[#FEF08A] border-black dark:bg-[#292312] dark:border-[#FBBF24]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#FBBF24] dark:border-[#FBBF24]',
    swatchBg: 'bg-[#FEF08A]',
    accentHex: '#FBBF24',
  },
  Lavender: {
    cardClasses: 'bg-[#E9D5FF] border-black dark:bg-[#2E1850] dark:border-[#C084FC]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#C084FC] dark:border-[#C084FC]',
    swatchBg: 'bg-[#E9D5FF]',
    accentHex: '#C084FC',
  },
  Peach: {
    cardClasses: 'bg-[#FED7AA] border-black dark:bg-[#2E190B] dark:border-[#FB923C]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#FB923C] dark:border-[#FB923C]',
    swatchBg: 'bg-[#FED7AA]',
    accentHex: '#FB923C',
  },
  Mint: {
    cardClasses: 'bg-[#A7F3D0] border-black dark:bg-[#122A21] dark:border-[#34D399]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#34D399] dark:border-[#34D399]',
    swatchBg: 'bg-[#A7F3D0]',
    accentHex: '#34D399',
  },
  Coral: {
    cardClasses: 'bg-[#FECDD3] border-black dark:bg-[#2A161D] dark:border-[#FB7185]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#FB7185] dark:border-[#FB7185]',
    swatchBg: 'bg-[#FECDD3]',
    accentHex: '#FB7185',
  },
  Lilac: {
    cardClasses: 'bg-[#F5D0FE] border-black dark:bg-[#2E1850] dark:border-[#E879F9]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#E879F9] dark:border-[#E879F9]',
    swatchBg: 'bg-[#F5D0FE]',
    accentHex: '#E879F9',
  },
  'Soft Gray': {
    cardClasses: 'bg-[#E2E8F0] border-black dark:bg-[#1E232E] dark:border-[#94A3B8]',
    badgeClasses:
      'bg-white text-slate-900 border-black dark:bg-[#0B0D11] dark:text-[#94A3B8] dark:border-[#94A3B8]',
    swatchBg: 'bg-[#E2E8F0]',
    accentHex: '#94A3B8',
  },
};

export const COLOR_NAME_TO_TINT_CLASS: Record<AllowedColorName, string> = {
  Pink: 'bg-[#FFD1DC]',
  Blue: 'bg-[#BAE6FD]',
  Green: 'bg-[#BBF7D0]',
  Yellow: 'bg-[#FEF08A]',
  Lavender: 'bg-[#E9D5FF]',
  Peach: 'bg-[#FED7AA]',
  Mint: 'bg-[#A7F3D0]',
  Coral: 'bg-[#FECDD3]',
  Lilac: 'bg-[#F5D0FE]',
  'Soft Gray': 'bg-[#E2E8F0]',
};

export function getTaskTheme(task: Task): TaskThemeTokens {
  const explicitColor = (task.color || task.details?.color) as AllowedColorName | undefined;
  if (explicitColor && COLOR_NAME_THEMES[explicitColor]) {
    return COLOR_NAME_THEMES[explicitColor];
  }

  const tint = (task.colorTint || '').toLowerCase();
  if (
    task.category === 'RECOVERY' ||
    tint.includes('dcfce7') ||
    tint.includes('bbf7d0') ||
    tint.includes('a7f3d0')
  ) {
    return COLOR_NAME_THEMES.Mint;
  }
  if (tint.includes('ede9fe') || tint.includes('f3e8ff') || tint.includes('e9d5ff')) {
    return COLOR_NAME_THEMES.Lavender;
  }
  if (tint.includes('fed7aa')) return COLOR_NAME_THEMES.Peach;
  if (tint.includes('f5d0fe')) return COLOR_NAME_THEMES.Lilac;
  if (tint.includes('e2e8f0')) return COLOR_NAME_THEMES['Soft Gray'];
  if (tint.includes('ffd1dc') || tint.includes('fce7f3') || tint.includes('ffe4e6')) {
    return COLOR_NAME_THEMES.Pink;
  }
  if (tint.includes('bae6fd') || tint.includes('e0f2fe')) return COLOR_NAME_THEMES.Blue;

  if (task.category === 'TRAINING') return COLOR_NAME_THEMES.Coral;
  if (task.category === 'STUDYING') return COLOR_NAME_THEMES.Blue;
  return COLOR_NAME_THEMES.Yellow;
}

export function getCategoryMaterialIcon(cat?: Pick<Category, 'icon' | 'kind'> | null): string {
  if (!cat) return 'label';
  const icon = (cat.icon || '').toLowerCase();
  if (icon === 'dumbbell' || icon === 'fitness_center') return 'fitness_center';
  if (icon === 'book-open' || icon === 'menu_book') return 'menu_book';
  if (icon === 'sparkles' || icon === 'auto_awesome') return 'auto_awesome';
  if (icon === 'briefcase' || icon === 'work') return 'work';
  if (icon === 'calculate' || icon === 'math') return 'calculate';
  if (icon === 'science' || icon === 'biotech') return 'biotech';
  if (icon === 'spa' || icon === 'recovery') return 'spa';
  if (icon === 'settings') return 'settings';
  if (cat.kind === 'training') return 'fitness_center';
  if (cat.kind === 'studying') return 'menu_book';
  return 'settings';
}
