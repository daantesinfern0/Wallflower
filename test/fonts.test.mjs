import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openStore } from '../store.mjs';
import { encryptBackup, decryptBackup } from '../transfer.mjs';
import { fontAssets, fontStyles } from '../typography.mjs';
import { fontPairs, defaultFont } from '../ui/fonts.js';

test('only the four current pairings are selectable or included in the screen stylesheet', () => {
  assert.deepEqual(fontPairs.map(pair => [pair.heading, pair.body]), [
    ['IBM Plex Serif', 'IBM Plex Sans'], ['Fraunces', 'DM Sans'], ['Newsreader', 'Source Sans 3'], ['Instrument Sans', 'Instrument Sans']
  ]);
  assert.doesNotMatch(fontStyles(), /Georgia|Segoe UI|Bahnschrift|Constantia/i);
});

test('retired font choices migrate on startup and encrypted restore without changing other preferences', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wf-font-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [previous, replacement] of [['georgia', 'fraunces'], ['bahnschrift', 'plex'], ['candara','plex'], ['manrope','plex'], ['lora','plex']]) {
    const file = join(dir, previous + '.sqlite');
    const raw = new DatabaseSync(file);
    raw.exec("CREATE TABLE preferences(key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO preferences VALUES ('theme', 'light')");
    raw.prepare("INSERT INTO preferences VALUES ('font', ?)").run(previous);
    raw.close();
    const db = openStore(file);
    try {
      assert.deepEqual(db.getAppearance(), { theme: 'light', font: replacement });
      assert.throws(() => db.savePreferences('dark','sage','off',previous));
      const old = db.backup();
      old.preferences.font = previous;
      old.preferences.accent = 'clay';
      const passphrase = randomUUID();
      db.restore(await decryptBackup(await encryptBackup(old,passphrase),passphrase));
      assert.deepEqual(db.backup().preferences, { theme: 'light', accent: 'clay', font: replacement });
    } finally { db.close(); }
  }
});

test('font selection is available before unlock and survives encrypted migration', async t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const legacy = db.backup();
  assert.equal(defaultFont, 'plex');
  for (const { id } of fontPairs) {
    db.savePreferences('dark', 'lavender', 'on', id);
    assert.equal(db.getAppearance().font, id);
    assert.equal(db.snapshot().preferences.font, id);
  }
  const passphrase = randomUUID();
  const bytes = await encryptBackup(db.backup(), passphrase);
  db.restore(legacy);
  assert.equal(db.getAppearance().font ?? defaultFont, 'plex');
  db.restore(await decryptBackup(bytes, passphrase));
  db.savePreferences('light', 'sage', 'off');
  assert.equal(db.getAppearance().font, 'instrument');
  assert.throws(() => db.savePreferences('dark', 'sage', 'on', 'unsupported'));
  const invalid = db.backup();
  invalid.preferences.font = 'invalid';
  assert.throws(() => db.restore(invalid));
  assert.equal(db.getAppearance().font, 'instrument');
});

test('screen fonts resolve locally and print styles embed only the selected family files', () => {
  const screen = fontStyles();
  assert.doesNotMatch(screen, /https?:/);
  for (const [path, asset] of fontAssets) {
    assert.ok(screen.includes('url("' + path + '")'));
    assert.equal(asset.bytes.readUInt32BE(0), 0x00010000);
  }
  for (const { id, heading, body } of fontPairs) {
    const css = fontStyles(id);
    assert.ok(css.includes('--heading-font: "' + heading + '"'));
    assert.ok(css.includes('--body-font: "' + body + '"'));
    assert.doesNotMatch(css, /https?:|url\("fonts\//);
    const files = [...fontAssets.values()].filter(asset => [heading, body].includes(asset.family));
    assert.equal(css.match(/data:font\/ttf/g)?.length ?? 0, files.length);
  }
});
