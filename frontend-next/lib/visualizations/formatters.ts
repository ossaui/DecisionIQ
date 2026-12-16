/**
 * Shared numerical formatting. Null, unavailable, and non-finite values are
 * never shown as zero. Zero is shown as zero.
 */

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatNumeric(
  value: number | null | undefined,
  options: { maximumFractionDigits?: number; minimumFractionDigits?: number; compact?: boolean } = {},
): string {
  if (value === null || value === undefined) return 'Not available';
  if (!Number.isFinite(value)) return 'Invalid value';
  const normalized = Object.is(value, -0) ? 0 : value;
  const { maximumFractionDigits = 3, minimumFractionDigits = 0, compact = false } = options;
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits,
    minimumFractionDigits,
    notation: compact ? 'compact' : 'standard',
  }).format(normalized);
}

export function formatCount(value: number | null | undefined): string {
  return formatNumeric(value, { maximumFractionDigits: 0 });
}

export function formatPercent(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined) return 'Not available';
  if (!Number.isFinite(value)) return 'Invalid value';
  return `${formatNumeric(value, { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;
}

export function formatCoefficient(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined) return 'Not available';
  if (!Number.isFinite(value)) return 'Invalid value';
  const normalized = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;
  const text = formatNumeric(normalized, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  return normalized > 0 ? `+${text}` : text;
}

export function formatPValue(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'Not available';
  if (!Number.isFinite(value) || value < 0) return 'Invalid value';
  if (value === 0 || value < 0.0001) return '< 0.0001';
  if (value < 0.001) return value.toExponential(2);
  return formatNumeric(value, { maximumFractionDigits: 4 });
}

export function formatChartValue(value: number | null | undefined, unit?: string | null, displayValue?: string | null): string {
  if (displayValue) return displayValue;
  if (value === null || value === undefined) return 'Not available';
  if (!Number.isFinite(value)) return 'Invalid value';
  if (unit === 'correlation_coefficient') return formatCoefficient(value);
  if (unit === 'percent') return formatPercent(value, 2);
  if (unit === 'rows' || unit === 'columns' || unit === 'cells' || unit === 'values' || unit === 'periods') {
    return `${formatNumeric(value, { maximumFractionDigits: 0 })} ${unit}`;
  }
  if (unit === 'budget_units' || unit === 'currency') {
    return formatCurrency(value, 2);
  }
  if (unit === 'outcome_value') {
    return formatNumeric(value, { maximumFractionDigits: 2 });
  }
  return formatUnit(value, unit);
}

export function formatUnit(value: number | null | undefined, unit?: string | null, digits = 3): string {
  if (value === null || value === undefined) return 'Not available';
  if (unit === 'percent') return formatPercent(value, Math.min(digits, 2));
  if (unit === 'currency' || unit === 'budget_units') {
    if (!Number.isFinite(value)) return 'Invalid value';
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
  }
  const text = formatNumeric(value, { maximumFractionDigits: digits });
  if (!unit || unit === 'value' || unit === 'score') return unit === 'score' ? text : text;
  return `${text} ${unit}`;
}

export function formatCurrency(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined) return 'Not available';
  if (!Number.isFinite(value)) return 'Invalid value';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return 'Not available';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-US', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return 'Not available';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: '2-digit' });
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'object') {
    const text = JSON.stringify(value);
    return `"${text.replace(/"/g, '""')}"`;
  }
  let text = String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildCsv(rows: Array<Record<string, unknown>>, columns?: string[]): string {
  if (rows.length === 0) return '';
  const keys = columns && columns.length > 0 ? columns : Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const header = keys.map(csvCell).join(',');
  const body = rows.map((row) => keys.map((key) => csvCell(row[key])).join(',')).join('\n');
  return `${header}\n${body}\n`;
}

export function sanitizeFilename(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'chart';
}

export function samplingSummary(sampling?: { sampled?: boolean; sample_size?: number | null; population_size?: number | null; method?: string | null; note?: string | null } | null): string | null {
  if (!sampling?.sampled) return null;
  const parts: string[] = [];
  if (sampling.sample_size != null && sampling.population_size != null) {
    parts.push(`Showing ${formatCount(sampling.sample_size)} of ${formatCount(sampling.population_size)} records.`);
  } else if (sampling.sample_size != null) {
    parts.push(`Showing a sample of ${formatCount(sampling.sample_size)} records.`);
  } else {
    parts.push('This view uses a sample of the data.');
  }
  if (sampling.method) parts.push(`Method: ${sampling.method.replace(/_/g, ' ')}.`);
  if (sampling.note) parts.push(sampling.note);
  return parts.join(' ');
}
