import type { ColorRole } from '@/types/visualization';

/** CSS custom properties are defined in app/globals.css for light and dark themes. */
export const VIZ_CSS_VARS = {
  primary: '--viz-primary',
  secondary: '--viz-secondary',
  warning: '--viz-warning',
  error: '--viz-error',
  tertiary: '--viz-tertiary',
  muted: '--viz-muted',
  grid: '--viz-grid',
  axis: '--viz-axis',
  surface: '--viz-surface',
  positive: '--viz-positive',
  negative: '--viz-negative',
  neutral: '--viz-neutral',
  threshold: '--viz-threshold',
} as const;

export function vizColor(role: ColorRole): string {
  return `var(${VIZ_CSS_VARS[role]})`;
}

export const ROLE_LABELS: Record<ColorRole, string> = {
  primary: 'Measured / primary series',
  secondary: 'Safeguard / baseline-comparison series',
  warning: 'Warning / inferred proxy',
  error: 'Failed / critical',
  tertiary: 'Stressed / alternate series',
  muted: 'Neutral / comparison',
  threshold: 'Threshold / attention marker',
};

/** Stable semantic scale. Positive = primary blue, negative = safeguard teal. */
export const DIVERGING = {
  negative: [0, 106, 97] as const,
  neutral: [244, 246, 251] as const,
  positive: [0, 50, 199] as const,
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function mix(a: readonly [number, number, number], b: readonly [number, number, number], t: number): string {
  const k = clamp01(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r}, ${g}, ${bl})`;
}

/**
 * Diverging color for signed correlation coefficients in [-1, 1].
 * Sign is encoded by hue (teal negative, blue positive), magnitude by intensity.
 * Numeric labels and significance markers are always rendered too, so color is
 * never the only carrier of meaning.
 */
export function divergingColor(coefficient: number | null): string {
  if (coefficient === null || !Number.isFinite(coefficient)) return 'var(--viz-surface)';
  const value = Math.max(-1, Math.min(1, coefficient));
  if (value === 0) return `rgb(${DIVERGING.neutral.join(', ')})`;
  return value < 0 ? mix(DIVERGING.neutral, DIVERGING.negative, Math.abs(value)) : mix(DIVERGING.neutral, DIVERGING.positive, value);
}

export function divergingTextColor(coefficient: number | null): string {
  if (coefficient === null || !Number.isFinite(coefficient)) return 'var(--viz-axis)';
  return Math.abs(coefficient) >= 0.55 ? '#FFFFFF' : '#111827';
}

/** Sequential scale for magnitude bars (0..1). */
export function sequentialColor(t: number): string {
  return mix([219, 230, 255], DIVERGING.positive, clamp01(t));
}

export function qualityRole(score: number | null, inferred = false, status?: string | null): ColorRole {
  if (status === 'not_applicable' || score === null) return 'muted';
  if (inferred) return 'warning';
  if (score >= 90) return 'secondary';
  if (score < 60) return 'error';
  return 'primary';
}

export function severityRole(severity: string | null | undefined): ColorRole {
  switch ((severity || '').toLowerCase()) {
    case 'critical':
    case 'failed':
    case 'high':
    case 'empty':
      return 'error';
    case 'warning':
    case 'medium':
      return 'warning';
    case 'low':
    case 'passed':
    case 'complete':
      return 'secondary';
    default:
      return 'primary';
  }
}

export const CLUSTER_ROLES: ColorRole[] = ['primary', 'secondary', 'warning', 'tertiary', 'error', 'muted'];

export const CHART_HEIGHTS = {
  compact: 220,
  standard: 280,
  tall: 340,
  heatmapCell: 34,
} as const;
