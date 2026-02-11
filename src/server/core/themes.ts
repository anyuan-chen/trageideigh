import type { SubredditTheme } from '../../shared/types';

/** Hardcoded bold colors for well-known subreddits. */
const THEME_MAP: Record<string, { primaryColor: string }> = {
  nba: { primaryColor: '#1D428A' },
  leagueoflegends: { primaryColor: '#C89B3C' },
  soccer: { primaryColor: '#326338' },
  nfl: { primaryColor: '#013369' },
  formula1: { primaryColor: '#E10600' },
  baseball: { primaryColor: '#002D72' },
  hockey: { primaryColor: '#041E42' },
  mma: { primaryColor: '#D20A0A' },
  movies: { primaryColor: '#8B0000' },
  music: { primaryColor: '#6B21A8' },
  gaming: { primaryColor: '#10B981' },
  anime: { primaryColor: '#E91E90' },
  hiphopheads: { primaryColor: '#F59E0B' },
  technology: { primaryColor: '#0284C7' },
  science: { primaryColor: '#0D9488' },
  worldnews: { primaryColor: '#1E40AF' },
  politics: { primaryColor: '#7C3AED' },
  cfb: { primaryColor: '#8B4513' },
  cooking: { primaryColor: '#DC2626' },
};

const DEFAULT_PRIMARY = '#d93900';

const TEST_SUFFIXES = ['_tdh', '_tragedeightest', '_trageideightest'];

/** Relative luminance (WCAG formula). Returns 0–1, higher = lighter. */
function luminance(hex: string): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = toLinear(parseInt(hex.slice(1, 3), 16));
  const g = toLinear(parseInt(hex.slice(3, 5), 16));
  const b = toLinear(parseInt(hex.slice(5, 7), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Darken a hex color until it meets a minimum contrast against white. */
function enforceContrast(hex: string): string {
  let r = parseInt(hex.slice(1, 3), 16);
  let g = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);
  // WCAG contrast ratio against white (#fff, luminance=1): (1.05) / (L+0.05)
  // We want at least 3:1 for large text / UI elements → L ≤ 0.3
  while (luminance(`#${[r, g, b].map(c => c.toString(16).padStart(2, '0')).join('')}`) > 0.3) {
    r = Math.round(r * 0.9);
    g = Math.round(g * 0.9);
    b = Math.round(b * 0.9);
  }
  return `#${[r, g, b].map(c => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Derive a light tint background from a bold hex color.
 * Produces ~12% opacity equivalent by blending toward white.
 */
export function deriveAccentBg(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * 0.88);
  return `#${[mix(r), mix(g), mix(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Strip test suffixes to get the display name. */
export function getDisplayName(rawName: string): string {
  for (const suffix of TEST_SUFFIXES) {
    if (rawName.endsWith(suffix)) {
      return rawName.slice(0, -suffix.length);
    }
  }
  return rawName;
}

/**
 * Resolve the theme for a subreddit.
 * Priority: hardcoded map → dynamic LLM color → default orange.
 */
export function getTheme(rawName: string, dynamicColor?: string | null): SubredditTheme {
  const displayName = getDisplayName(rawName);
  const key = displayName.toLowerCase();

  const hardcoded = THEME_MAP[key];
  const primaryColor = enforceContrast(hardcoded?.primaryColor ?? dynamicColor ?? DEFAULT_PRIMARY);

  return {
    subredditName: rawName,
    displayName,
    primaryColor,
    accentBg: deriveAccentBg(primaryColor),
  };
}
