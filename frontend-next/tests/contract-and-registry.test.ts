import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ANALYTICAL_SCHEMA_VERSION } from '@/types/visualization';
import { VisualizationDataError, validateAnalyticalTable } from '@/lib/visualizations/validation';
import { VISUALIZATION_REGISTRY } from '@/lib/visualizations/registry';

const root = process.cwd();

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name === 'out' || name === 'tests') continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|js|mjs|json)$/.test(name)) out.push(full);
  }
  return out;
}

const validTable = {
  schema_version: ANALYTICAL_SCHEMA_VERSION,
  entity: 'correlations',
  title: 'Correlation pairs',
  description: 'Pearson correlations',
  dataset_id: 'ds_1',
  analysis_id: 'an_1',
  generated_at: '2026-01-01T00:00:00Z',
  available: true,
  columns: [{ name: 'pearson_r', dtype: 'number', role: 'metric', nullable: false }],
  records: [
    {
      schema_version: ANALYTICAL_SCHEMA_VERSION,
      dataset_id: 'ds_1',
      analysis_id: 'an_1',
      metric_id: 'pearson_r',
      metric_value: 0.42,
      dimension_values: { column_a: 'a', column_b: 'b' },
      sampling: { sampled: false },
      source: { system: 'decisioniq', endpoint: '/api/v1/datasets/ds_1/relationships' },
    },
  ],
  sampling: { sampled: false },
  source: { system: 'decisioniq', endpoint: '/api/v1/datasets/ds_1/relationships' },
  metadata: {},
};

describe('canonical analytical contract validation', () => {
  it('accepts a valid analytical table and zero metric values', () => {
    expect(validateAnalyticalTable(validTable).records).toHaveLength(1);
    const zeroTable = JSON.parse(JSON.stringify(validTable));
    zeroTable.records[0].metric_value = 0;
    expect(validateAnalyticalTable(zeroTable).records[0].metric_value).toBe(0);
  });

  it('rejects unsupported versions, malformed sources, and non-finite values', () => {
    expect(() => validateAnalyticalTable({ ...validTable, schema_version: 'other.v2' })).toThrow(VisualizationDataError);
    const badSource = JSON.parse(JSON.stringify(validTable));
    badSource.source = { system: 'decisioniq' };
    expect(() => validateAnalyticalTable(badSource)).toThrow(VisualizationDataError);
    const nonFinite = JSON.parse(JSON.stringify(validTable));
    nonFinite.records[0].p_value = Number.POSITIVE_INFINITY;
    expect(() => validateAnalyticalTable(nonFinite)).toThrow(VisualizationDataError);
  });
});

describe('visualization registry and ECharts removal', () => {
  it('registers every migrated visualization with a unique chart id', () => {
    expect(VISUALIZATION_REGISTRY.length).toBeGreaterThanOrEqual(20);
    const ids = VISUALIZATION_REGISTRY.map((entry) => entry.chartId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of VISUALIZATION_REGISTRY) {
      expect(entry.component).toBeTruthy();
      expect(entry.adapter).toBeTruthy();
      expect(entry.endpoint.startsWith('/api/v1/')).toBe(true);
    }
  });

  it('has no ECharts dependency or runtime import in frontend-next', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    expect(pkg.dependencies?.echarts).toBeUndefined();
    expect(pkg.devDependencies?.echarts).toBeUndefined();

    for (const file of sourceFiles(root)) {
      if (file.endsWith('package-lock.json')) continue;
      const text = readFileSync(file, 'utf8');
      expect(text, `${file} references ECharts`).not.toMatch(/from ['"]echarts['"]|require\(['"]echarts['"]\)|EChartBox|echarts-for-react/);
    }
  });

  it('no longer contains the retired legacy Vite app or dashboard folder', () => {
    const rootEntries = readdirSync(join(root, '..'));
    expect(rootEntries).not.toContain('dashboard');
    expect(rootEntries).not.toContain('frontend');
  });
});
