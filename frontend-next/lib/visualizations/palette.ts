export const CHART_COLORS = {
  primary: '#0032C7',
  primaryDark: '#BAC3FF',
  secondary: '#006A61',
  warning: '#B45309',
  error: '#BA1A1A',
  neutral: '#747688',
  grid: 'rgba(116, 118, 136, 0.18)',
} as const;

export function qualityColor(score: number, inferred = false): string {
  if (inferred) return CHART_COLORS.warning;
  return score >= 90 ? CHART_COLORS.secondary : CHART_COLORS.primary;
}
