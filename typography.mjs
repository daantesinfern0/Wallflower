import { readFileSync } from 'node:fs';
import { fontPairs } from './ui/fonts.js';

const bundled = {
  'IBM Plex Sans': '100 700',
  Newsreader: '200 800',
  Fraunces: '100 900',
  'DM Sans': '100 1000',
  'Instrument Sans': '400 700',
  'Source Sans 3': '200 900'
};

export const fontAssets = new Map();
for (const family of Object.keys(bundled)) {
  for (const suffix of ['', '-Italic']) {
    const path = 'fonts/' + family.replaceAll(' ', '') + suffix + '.ttf';
    const bytes = readFileSync(new URL('./ui/' + path, import.meta.url));
    fontAssets.set(path, { family, bytes, weight: bundled[family], style: suffix ? 'italic' : 'normal' });
  }
}

for (const [suffix,weight] of Object.entries({ Regular:400, Medium:500, SemiBold:600, Bold:700, Italic:400 })) {
  const path = 'fonts/IBMPlexSerif-' + suffix + '.ttf';
  fontAssets.set(path, { family:'IBM Plex Serif', weight, style:suffix==='Italic'?'italic':'normal',
    bytes:readFileSync(new URL('./ui/' + path, import.meta.url)) });
}

export function fontStyles(printFont) {
  const print = printFont !== undefined;
  const pairs = print ? [fontPairs.find(pair => pair.id === printFont) ?? fontPairs[0]] : fontPairs;
  const rules = [];
  for (const [path, { family, bytes, weight, style }] of fontAssets) {
    if (!pairs.some(pair => pair.heading === family || pair.body === family)) continue;
    const src = print ? 'data:font/ttf;base64,' + bytes.toString('base64') : path;
    rules.push(`@font-face { font-family: "${family}"; font-weight: ${weight}; font-style: ${style};
      font-display: swap; src: url("${src}") format("truetype"); }`);
  }
  for (const { id, heading, body } of pairs) {
    const selector = print ? ':root' : `[data-font="${id}"]`;
    const headingFallback = heading !== body ? 'serif' : 'system-ui, sans-serif';
    rules.push(`${selector} { --heading-font: "${heading}", ${headingFallback}; --body-font: "${body}", system-ui, sans-serif; }`);
  }
  return rules.join('\n');
}
