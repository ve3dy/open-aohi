// Scans UI sources for the unslop hard bans. Exits 1 on any hit.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const RULES = [
  ['emoji', /\p{Extended_Pictographic}/u],
  ['gradient', /(linear|radial|conic)-gradient\(/],
  ['glow or blur', /text-shadow|drop-shadow|backdrop-filter|filter:\s*blur/],
  ['uppercase label', /text-transform:\s*uppercase/],
  ['italic', /font-style:\s*italic/],
  ['weight outside 400-600', /font-weight:\s*(?:[1-3]00|[7-9]00|bold|lighter|bolder)\b/],
  ['looping motion', /animation[^;]*infinite/],
  ['em dash', /\u2014/],
  ['exclamation in copy', /[a-z]!['"`<]/i],
  ['second accent hue', /--(?:lime|amber)\b/],
  ['colored shadow', /box-shadow:[^;]*rgba\((?!0, 0, 0|255, 255, 255)/],
];

function scan(name, text) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const [rule, re] of RULES) if (re.test(line)) hits.push(`${name}:${i + 1} ${rule}: ${line.trim()}`);
  });
  const curves = text.match(/cubic-bezier\(/g)?.length ?? 0;
  if (name.endsWith('.css') && curves > 1) hits.push(`${name} ${curves} easing curves (expected 1)`);
  return hits;
}

if (process.argv.includes('--self-test')) {
  const bad = 'a { background: linear-gradient(red, blue); text-transform: uppercase; font-weight: 700; --lime: #0f0; }\nconst t = "Done!";\n';
  const hits = scan('fixture.css', bad);
  if (hits.length < 5) {
    console.error('self-test failed', hits);
    process.exit(1);
  }
  console.log(`self-test caught ${hits.length} violations`);
}

const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (['.tsx', '.css'].includes(extname(path))) files.push(path);
  }
};
walk('src');
files.push('index.html');

const hits = files.flatMap((f) => scan(f, readFileSync(f, 'utf8')));
if (hits.length) {
  console.error(hits.join('\n'));
  process.exit(1);
}
console.log(`slop scan clean across ${files.length} files`);
