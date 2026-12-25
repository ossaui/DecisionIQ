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

async function renderAnalyst(answer) {
  const { readFileSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  const { default: ts } = await import('typescript');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const source = readFileSync(new URL('../components/AnalystAnswer.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(createRequire(import.meta.url), module, module.exports);
  return renderToStaticMarkup(createElement(module.exports.AnalystAnswer, { answer }));
}

test('AI Analyst displays bold, headings, lists and code as styled elements', async () => {
  const html = await renderAnalyst('## Key findings\n\nThe **strongest numeric relationship** is between:\n\n- **Rotational speed [rpm]** and **Torque [Nm]**\n  - Spearman correlation: **-0.9165**\n\n1. Air temperature [K]\n2. Process temperature [K]\n\nInspect `total_sales`. *Important*.');
  assert.match(html, /<h3[^>]*>Key findings<\/h3>/);
  assert.match(html, /<strong[^>]*>strongest numeric relationship<\/strong>/);
  assert.match(html, /<strong[^>]*>-0\.9165<\/strong>/);
  assert.match(html, /<ul[^>]*>/);
  assert.match(html, /<ol[^>]*>/);
  assert.match(html, /<code[^>]*>total_sales<\/code>/);
  assert.match(html, /<em>Important<\/em>/);
  assert.ok(!html.includes('**'));
});

test('AI Analyst translates common LaTeX to readable text without altering currency or code', async () => {
  const formula = String.raw`\[\text{Profit margin} = \frac{\text{Profit}}{\text{Revenue}} \times 100\%\]`;
  const html = await renderAnalyst(formula + '\n\n' + String.raw`R² = \(R^2\); $\rho = -0.9165$; \(\frac{1}{\sqrt{4}}\).` + '\n\nCosts $100 and $200. Column total_sales.\n\n`SELECT * FROM sales`\n\n```sql\nSELECT * FROM sales\n```');
  assert.ok(html.includes('Profit margin = (Profit) / (Revenue) × 100%'));
  assert.ok(html.includes('R² = R²'));
  assert.ok(html.includes('ρ = -0.9165'));
  assert.ok(html.includes('(1) / (√(4))'));
  assert.ok(html.includes('Costs $100 and $200. Column total_sales.'));
  assert.ok(html.includes('SELECT * FROM sales'));
  assert.ok(!html.includes('\\frac'));
  assert.ok(!html.includes('\\text'));
});

test('AI Analyst treats model-supplied HTML as text rather than executable markup', async () => {
  const html = await renderAnalyst('**<img src=x onerror=alert(1)>**\n<script>alert(1)</script>');
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<script'));
});

test('CSV headers and values are escaped without changing numbers', async () => {
  const { readFileSync } = await import('node:fs');
  const { default: ts } = await import('typescript');
  const source = readFileSync(new URL('../lib/csv.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } });
  const { csvCell } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
  assert.equal(csvCell(' =2+2'), '"\' =2+2"');
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell(-12), '"-12"');
});
