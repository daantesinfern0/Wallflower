import { readFileSync } from 'node:fs';
import { fontPairs } from './ui/fonts.js';

const bundled = {
  Lora: '400 700',
  Inter: '100 900',
  Fraunces: '100 900',
  'DM Sans': '100 1000',
  Manrope: '200 800',
  'Source Sans 3': '200 900'
};

export const fontAssets = new Map();
for (const family of Object.keys(bundled)) {
  for (const suffix of family === 'Manrope' ? [''] : ['', '-Italic']) {
    const path = 'fonts/' + family.replaceAll(' ', '') + suffix + '.ttf';
    const bytes = readFileSync(new URL('./ui/' + path, import.meta.url));
    fontAssets.set(path, { family, bytes, style: suffix ? 'italic' : 'normal' });
  }
}

export function fontStyles(printFont) {
  const print = printFont !== undefined;
  const pairs = print ? [fontPairs.find(pair => pair.id === printFont) ?? fontPairs[0]] : fontPairs;
  const rules = [];
  for (const [path, { family, bytes, style }] of fontAssets) {
    if (!pairs.some(pair => pair.heading === family || pair.body === family)) continue;
    const src = print ? 'data:font/ttf;base64,' + bytes.toString('base64') : path;
    rules.push(`@font-face { font-family: "${family}"; font-weight: ${bundled[family]}; font-style: ${style};
      font-display: swap; src: url("${src}") format("truetype"); }`);
  }
  for (const { id, heading, body } of pairs) {
    const selector = print ? ':root' : `[data-font="${id}"]`;
    const headingFallback = ['Lora', 'Fraunces'].includes(heading) ? 'serif' : 'system-ui, sans-serif';
    rules.push(`${selector} { --heading-font: "${heading}", ${headingFallback}; --body-font: "${body}", system-ui, sans-serif; }`);
  }
  return rules.join('\n');
}
