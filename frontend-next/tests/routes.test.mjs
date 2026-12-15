import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const workspaceDir = fileURLToPath(new URL('../app/(workspace)', import.meta.url));

const EXPECTED = [
  'overview',
  'projects',
  'datasets',
  'explorer',
  'quality',
  'contracts',
  'consistency',
  'anomalies',
  'drift',
  'statistics',
  'missing',
  'relationships',
  'temporal',
  'business',
  'diagnostics',
  'ml-studio',
  'forecasting',
  'explainability',
  'decision-studio',
  'decision-trust',
  'ai-analyst',
  'reports',
  'benchmark',
  'docs',
];

test('all 24 workspace routes have a page', () => {
  const routes = readdirSync(workspaceDir).filter((name) => statSync(join(workspaceDir, name)).isDirectory());
  assert.equal(routes.length, 24);
  for (const route of EXPECTED) {
    assert.ok(routes.includes(route), `missing route: ${route}`);
  }
});

test('no Vite-only environment access remains', async () => {
  const { readFileSync } = await import('node:fs');
  const files = [
    'lib/api/client.ts',
    'providers/workspace.tsx',
    'app/layout.tsx',
  ];
  for (const file of files) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(!text.includes('import.meta.env'), `${file} still uses import.meta.env`);
  }
});
