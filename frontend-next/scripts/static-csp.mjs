// Each exported route has different inline Next.js hydration scripts.
// Trust only those exact scripts, including the static theme bootstrap.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function protect(dir) {
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, file.name);
    if (file.isDirectory()) { protect(path); continue; }
    if (!file.name.endsWith('.html')) continue;
    const html = readFileSync(path, 'utf8');
    const hashes = new Set();
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/\bsrc\s*=/i.test(match[1]) || !match[2]) continue;
      hashes.add("'sha256-" + createHash('sha256').update(match[2].replace(/\r\n?/g, '\n')).digest('base64') + "'");
    }
    if (!html.includes('<head>') || !hashes.size) throw new Error('Check exported script policy for ' + path);
    const policy = "script-src 'self' " + [...hashes].join(' ') + "; object-src 'none'; base-uri 'none'";
    writeFileSync(path, html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'));
  }
}
protect('out');
