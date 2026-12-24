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

test('AI Analyst is a standalone navigation action with its existing route', async () => {
  const { readFileSync } = await import('node:fs');
  const { default: ts } = await import('typescript');
  const source = readFileSync(new URL('../lib/navigation.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
  });
  const { AI_ANALYST_NAV_ITEM, NAV_GROUPS, PAGE_TO_PATH, pageFromPathname } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
  assert.equal(AI_ANALYST_NAV_ITEM.id, 'ai_analyst');
  assert.equal(AI_ANALYST_NAV_ITEM.label, 'AI Analyst');
  assert.ok(!NAV_GROUPS.some((group) => group.items.some((item) => item.id === 'ai_analyst')));
  assert.equal(PAGE_TO_PATH.ai_analyst, '/ai-analyst');
  assert.equal(pageFromPathname('/ai-analyst/'), 'ai_analyst');
});
