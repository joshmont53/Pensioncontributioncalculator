// The design tokens (FAT-150) as values, for SVG charts and inline styles
// where a Tailwind class can't reach. Same values as the CSS variables in
// src/styles/theme.css; tests/kitTokens.test.ts keeps the two in step.

export const color = {
  ink: '#14171c',
  ink2: '#374151',
  ink3: '#4b5563',
  inkMuted: '#6b7280',
  surface: '#ffffff',
  surfaceMuted: '#f9fafb',
  surfaceSunken: '#f3f4f6',
  line: '#e5e7eb',
  lineSoft: '#f0f1f3',
  brand: '#1d4e3a',
  brandHover: '#123426',
  brandSoft: '#e8f2ec',
  brandLine: '#b8d4c4',
  warn: '#7a5410',
  warnSoft: '#fdf3dc',
  warnLine: '#f2d9a6',
  danger: '#b42318',
  dangerSoft: '#fef3f2',
  dangerLine: '#f4c7c3',
  info: '#24519a',
  infoSoft: '#eaf1fb',
  seriesNet: '#257de0',
  seriesTax: '#f47230',
  seriesCapital: '#00b894',
  /** Gifts, inheritances and payouts (FAT-99): violet, categorical slot 7; yellow (slot 4) is too close to the tax orange it sits under. */
  seriesInflow: '#6a4ce2',
  /** Drawn from the cash reserves (FAT-105): slate, part of money in; closest to the sales green under deuteranopia (ΔE 25), 4.8:1 on white. */
  seriesCash: '#64748b',
  tintMint: '#eef5f0',
  tintSand: '#fbefd5',
  tintTeal: '#1f6670',
  tintBlue: '#24519a',
} as const;

/** CSS variable name for each token, e.g. inkMuted → --ink-muted. */
export const cssVar = (name: keyof typeof color) => `--${name.replace(/[A-Z]|\d/g, (c) => `-${c.toLowerCase()}`)}`;
