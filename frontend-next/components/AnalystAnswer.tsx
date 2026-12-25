import React from 'react';

// AI responses are untrusted text. Render a small Markdown subset as React
// elements, without interpreting raw HTML or executing links/code.
const mathSymbols: Record<string, string> = {
  times: '×', cdot: '·', div: '÷', pm: '±', le: '≤', leq: '≤',
  ge: '≥', geq: '≥', neq: '≠', approx: '≈', sim: '∼', to: '→',
  rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', infty: '∞',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', mu: 'μ', sigma: 'σ',
  rho: 'ρ', theta: 'θ', lambda: 'λ', pi: 'π', sum: '∑', prod: '∏',
  Delta: 'Δ', Sigma: 'Σ', percent: '%', '%': '%', '$': '$', '_': '_',
  ',': ' ', ';': ' ', ':': ' ', quad: ' ', qquad: ' ', '!': '',
  left: '', right: '',
};
const mathWrappers = new Set(['text', 'mathrm', 'mathbf', 'mathit', 'operatorname', 'textbf', 'boxed']);
const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const subscripts = '₀₁₂₃₄₅₆₇₈₉';

function readGroup(source: string, start: number): { value: string; end: number } | null {
  if (source[start] !== '{') return null;
  let depth = 1;
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === '\\') { i++; continue; }
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return { value: source.slice(start + 1, i), end: i + 1 };
  }
  return null;
}

function readableMath(source: string, explicit: boolean, depth = 0): string {
  if (depth > 20) return source;
  let out = '';
  for (let i = 0; i < source.length;) {
    if (source[i] === '\\') {
      const command = /^\\([A-Za-z]+|[%$_,;:!])/.exec(source.slice(i));
      if (command) {
        const name = command[1];
        const end = i + command[0].length;
        const first = readGroup(source, end);
        if (first && (name === 'frac' || name === 'dfrac' || name === 'tfrac')) {
          const second = readGroup(source, first.end);
          if (second) {
            out += `(${readableMath(first.value, true, depth + 1)}) / (${readableMath(second.value, true, depth + 1)})`;
            i = second.end; continue;
          }
        }
        if (first && (name === 'sqrt' || mathWrappers.has(name))) {
          const value = readableMath(first.value, name === 'sqrt', depth + 1);
          out += name === 'sqrt' ? `√(${value})` : value;
          i = first.end; continue;
        }
        // Do not alter escaped currency or file paths in ordinary prose.
        if (Object.prototype.hasOwnProperty.call(mathSymbols, name) && (explicit || /^[A-Za-z]+$/.test(name))) {
          out += mathSymbols[name]; i = end; continue;
        }
      }
    }
    if (explicit && (source[i] === '^' || source[i] === '_')) {
      const marker = source[i];
      const group = readGroup(source, i + 1);
      const digit = group?.value ?? (/^\d/.exec(source.slice(i + 1))?.[0]);
      if (digit !== undefined && /^\d+$/.test(digit)) {
        out += [...digit].map(n => (marker === '^' ? superscripts : subscripts)[Number(n)]).join('');
        i = group?.end ?? i + 2; continue;
      }
      if (group) {
        out += marker + '(' + readableMath(group.value, true, depth + 1) + ')';
        i = group.end; continue;
      }
    }
    out += source[i++];
  }
  return out;
}

/** Normalize common TeX notation while preserving currency, inline code and ordinary text. */
function normalText(text: string): string {
  const math = /\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)|\$\$([\s\S]*?)\$\$|(?<![\\$])\$([^$\n]+?)\$(?![\d$])/g;
  let result = '';
  let last = 0;
  for (const match of text.matchAll(math)) {
    result += readableMath(text.slice(last, match.index), false);
    const value = match[1] ?? match[2] ?? match[3] ?? match[4];
    // Single-dollar delimiters are ambiguous: don't interpret ordinary currency
    // or prose as math unless the contents actually look like an expression.
    const looksLikeMath = /\\[A-Za-z]|[=^_+*/<>]|^[A-Za-z]$/.test(value.trim()) || /^\d+(?:\.\d+)?$/.test(value.trim());
    result += match[4] !== undefined && !looksLikeMath ? match[0] : readableMath(value, true);
    last = match.index! + match[0].length;
  }
  return result + readableMath(text.slice(last), false);
}

function inline(source: string): React.ReactNode[] {
  // Protect code spans before processing Markdown or math.
  const tokens = /(`[^`\n]+`|\*\*[^\n]+?\*\*|__[^\n]+?__|(?<!\*)\*[^*\n]+\*(?!\*))/g;
  return source.split(tokens).filter(Boolean).map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="rounded bg-light-surface-container-high px-1 font-mono text-[0.9em] break-all">{part.slice(1, -1)}</code>;
    }
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return <strong key={i} className="font-semibold">{normalText(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{normalText(part.slice(1, -1))}</em>;
    }
    return normalText(part);
  });
}

export function AnalystAnswer({ answer }: { answer: string }) {
  const lines = answer.replace(/\r\n?/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const key = i;
    const fence = /^\s*```\s*([^\s`]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push(/^(latex|tex|math)$/i.test(fence[1])
        ? <p key={key} className="whitespace-pre-wrap">{readableMath(body.join('\n'), true)}</p>
        : <pre key={key} className="overflow-x-auto rounded-lg bg-light-surface-container-high p-3 font-mono text-body-sm"><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const heading = /^\s*#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push(<h3 key={key} className="font-title font-semibold text-title-md">{inline(heading[1])}</h3>);
      i++; continue;
    }
    const bullet = /^(\s*)([-+*]|\d+[.)])\s+(.+)$/;
    const first = bullet.exec(line);
    if (first) {
      const ordered = /^\d/.test(first[2]);
      const List = ordered ? 'ol' : 'ul';
      const items: React.ReactNode[] = [];
      while (i < lines.length) {
        const item = bullet.exec(lines[i]);
        if (!item || /^\d/.test(item[2]) !== ordered) break;
        items.push(<li key={i} style={{ marginLeft: Math.min(item[1].length, 8) * 4 }} className="pl-1">{inline(item[3])}</li>);
        i++;
      }
      blocks.push(<List key={key} start={ordered ? Number.parseInt(first[2], 10) : undefined} className={`space-y-1 pl-6 ${ordered ? 'list-decimal' : 'list-disc'}`}>{items}</List>);
      continue;
    }
    // Collect multi-line formulas and paragraphs before normalizing them.
    const paragraph = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !/^\s*(?:```|#{1,6}\s)/.test(lines[i]) && !bullet.test(lines[i])) {
      paragraph.push(lines[i++]);
    }
    blocks.push(<p key={key} className="whitespace-pre-wrap">{inline(paragraph.join('\n'))}</p>);
  }
  return <div className="flex flex-col gap-3 min-w-0 break-words font-body text-body-lg leading-relaxed text-light-on-surface dark:text-dark-on-surface">{blocks}</div>;
}
