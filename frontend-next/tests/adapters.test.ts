import { describe, expect, it } from 'vitest';
import {
  adaptCorrelationMatrix,
  adaptForecast,
  adaptHistogram,
  adaptSensitivity,
  adaptTemporalSeries,
} from '@/lib/visualizations/adapters';
import { VisualizationDataError } from '@/lib/visualizations/validation';
import { buildCsv, csvCell, formatChartValue, formatNumeric, formatPValue, formatPercent, samplingSummary } from '@/lib/visualizations/formatters';

describe('formatters', () => {
  it('keeps null separate from zero', () => {
    expect(formatNumeric(null)).toBe('Not available');
    expect(formatNumeric(0)).toBe('0');
    expect(formatPercent(null)).toBe('Not available');
    expect(formatPercent(0)).toBe('0.00%');
    expect(formatPValue(0)).toBe('< 0.0001');
    expect(formatPValue(0.00045)).toBe('4.50e-4');
    expect(formatPValue(0.05)).toBe('0.05');
  });

  it('formats non-finite numeric values as invalid instead of zero', () => {
    expect(formatNumeric(Number.NaN)).toBe('Invalid value');
    expect(formatNumeric(Number.POSITIVE_INFINITY)).toBe('Invalid value');
    expect(formatChartValue(Number.NaN, 'percent')).toBe('Invalid value');
  });

  it('formats chart units without inventing a currency for outcome values', () => {
    expect(formatChartValue(12.5, 'outcome_value')).toBe('12.5');
    expect(formatChartValue(1200, 'budget_units')).toBe('$1,200.00');
  });

  it('protects CSV cells against formula injection and quotes special characters', () => {
    expect(csvCell('=cmd()')).toBe("'=cmd()");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(0)).toBe('0');
    expect(buildCsv([{ a: '=1', b: 2 }], ['a', 'b'])).toBe("a,b\n'=1,2\n");
  });

  it('describes sampling only when a sample is used', () => {
    expect(samplingSummary({ sampled: false })).toBeNull();
    expect(samplingSummary({ sampled: true, sample_size: 100, population_size: 100000, method: 'first_n' })).toContain('Showing 100 of 100,000 records.');
  });
});

describe('histogram adapter', () => {
  it('uses backend bin edges and keeps zero counts', () => {
    const data = adaptHistogram({
      column_name: 'age',
      row_count: 10,
      missing_count: 2,
      missing_pct: 20,
      distribution: [
        { bin: '20 – 30', count: 5 },
        { bin: '30 – 40', count: 0 },
      ],
      distribution_bins: [
        { index: 0, label: '20 – 30', lower: 20, upper: 30, count: 5, percentage: 50 },
        { index: 1, label: '30 – 40', lower: 30, upper: 40, count: 0, percentage: 0 },
      ],
      distribution_metadata: {
        kind: 'histogram',
        method: 'numpy.histogram_equal_width',
        bin_edges: [20, 30, 40],
        observations: 5,
        sampled: false,
      },
    });
    expect(data.kind).toBe('histogram');
    expect(data.binEdges).toEqual([20, 30, 40]);
    expect(data.bins[1].count).toBe(0);
    expect(data.observations).toBe(5);
    expect(data.missingRows).toBe(2);
  });

  it('handles categorical distributions with other_count metadata', () => {
    const data = adaptHistogram({
      column_name: 'country',
      distribution_bins: [{ bin: 'A', count: 9 }],
      distribution_metadata: { kind: 'categorical', truncated: true, categories_total: 25, categories_shown: 1, other_count: 16 },
    }, 'country');
    expect(data.kind).toBe('categorical');
    expect(data.truncatedCategories).toBe(true);
    expect(data.otherCount).toBe(16);
  });

  it('rejects malformed histogram data', () => {
    expect(() => adaptHistogram(null)).toThrow(VisualizationDataError);
    expect(() => adaptHistogram({ distribution_bins: [{ label: 'x', count: -1 }] })).toThrow(VisualizationDataError);
  });
});

describe('correlation adapter', () => {
  const report = {
    base_relationships: {
      numeric_columns: ['a', 'b', 'c'],
      settings: { significance_level: 0.05, multiple_testing_method: 'benjamini_hochberg' },
      numeric_relationships: [
        { method: 'pearson', column_a: 'a', column_b: 'b', coefficient: -0.62, p_value: 0.001, adjusted_p_value: 0.002, statistically_significant: true, observations: 50, strength: 'moderate' },
      ],
    },
  };

  it('builds a symmetric matrix and preserves missing pairs as null', () => {
    const data = adaptCorrelationMatrix(report, ['a', 'b', 'c']);
    expect(data.cells).toHaveLength(9);
    const ab = data.cells.find((cell) => cell.row === 'a' && cell.column === 'b');
    const ba = data.cells.find((cell) => cell.row === 'b' && cell.column === 'a');
    const ac = data.cells.find((cell) => cell.row === 'a' && cell.column === 'c');
    expect(ab?.coefficient).toBe(-0.62);
    expect(ba?.coefficient).toBe(-0.62);
    expect(ac?.coefficient).toBeNull();
    expect(ac?.reason).toContain('Not available');
  });

  it('marks truncated matrices when more numeric columns exist', () => {
    const data = adaptCorrelationMatrix(report, ['a', 'b'], 2);
    expect(data.truncated).toBe(true);
    expect(data.columns).toEqual(['a', 'b']);
  });
});

describe('temporal and forecast adapters', () => {
  it('downsamples large series while keeping the first and last points', () => {
    const series = Array.from({ length: 720 }, (_, index) => ({ timestamp: `2024-01-${String(index % 28 + 1).padStart(2, '0')}`, value: Math.sin(index), rolling_mean: 0 }));
    const data = adaptTemporalSeries({ series, total_periods: 2000, metric_label: 'count', date_column: 'date', trend: { direction: 'increasing', p_value: 0.01 } }, 120);
    expect(data.points.length).toBeLessThanOrEqual(122);
    expect(data.sampled.sampled).toBe(true);
    expect(data.backendTruncated).toBe(true);
    expect(data.points[0].timestamp).toBe(series[0].timestamp);
    expect(data.points[data.points.length - 1].timestamp).toBe(series[series.length - 1].timestamp);
  });

  it('rejects a forecast that did not complete', () => {
    expect(() => adaptForecast({ status: 'insufficient_data' })).toThrow(VisualizationDataError);
  });

  it('keeps forecast history and bands separate', () => {
    const data = adaptForecast({
      status: 'completed',
      target_label: 'sales',
      best_model: 'holt_winters',
      history: [{ timestamp: '2024-01-01', actual: 10 }],
      forecast: [{ timestamp: '2024-02-01', forecast: 12, lower_95: 10, upper_95: 14, lower_80: 11, upper_80: 13 }],
      models: [{ model_name: 'holt_winters', backtest_metrics: { rmse: 1.5 } }],
    });
    expect(data.rows).toHaveLength(2);
    expect(data.rows[0].forecast).toBeNull();
    expect(data.rows[1].history).toBeNull();
    expect(data.rows[1].band95).toBe(4);
    expect(data.backtestMetrics.rmse).toBe(1.5);
  });
});

describe('sensitivity adapter', () => {
  it('sorts levers by swing and rejects non-completed simulations', () => {
    const data = adaptSensitivity({
      status: 'completed',
      metric_name: 'profit',
      baseline_outcome: 100,
      proposed_outcome: 120,
      sensitivity_tornado: [
        { lever: 'small', low_minus_10pp: 119, high_plus_10pp: 121, swing: 2 },
        { lever: 'large', low_minus_10pp: 100, high_plus_10pp: 140, swing: 40 },
      ],
    });
    expect(data.levers[0].lever).toBe('large');
    expect(() => adaptSensitivity({ status: 'failed' })).toThrow(VisualizationDataError);
  });
});
