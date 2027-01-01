import assert from 'node:assert/strict';
import test from 'node:test';
import { treatmentPlanMarkup } from '../transfer.mjs';
import { treatmentPlan } from '../ui/treatment-plan.js';

test('each mental status heading prints with its two-column response grid', () => {
  const output = treatmentPlanMarkup(treatmentPlan);
  const groups = [...output.matchAll(/<div class="plan-group">([\s\S]*?)<\/div>/g)];
  assert.equal(groups.length, 7);
  for (const [, group] of groups) {
    const [heading, ...rows] = group.match(/<tr>.*?<\/tr>/g);
    assert.equal(heading.match(/<td>/g).length, 1);
    assert.ok(rows.length >= 2);
    for (const row of rows) assert.equal(row.match(/<td>/g).length, 2);
  }
});

test('printing keeps legacy single-cell responses, checked options and saved wording', () => {
  const saved = '<table><tbody><tr><td>Mood &amp; Affect</td></tr></tbody></table>' +
    '<table><tbody><tr><td>Information: Existing example</td></tr>' +
    '<tr><td><label contenteditable="false"><input type="checkbox" checked=""> Other</label></td></tr></tbody></table>';
  const output = treatmentPlanMarkup(saved);
  assert.ok(output.includes('<td>Mood &amp; Affect</td>'));
  assert.ok(output.includes('<td>Information: Existing example</td>'));
  assert.ok(output.includes('class="box checked"'));
  assert.ok(output.includes('Other'));
});
