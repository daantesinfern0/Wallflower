import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import protectedClipboard from '../clipboard.cjs';
import { copyText } from '../ui/security.js';

function fixture() {
  let text='';
  const system={
    async readText(){ return text; },
    async writeText(value){ await delay(5); text=value; },
    clear(){ text=''; }
  };
  return {system,guard:protectedClipboard(system)};
}

test('a copy finishes before confirmation and a lock waits for an in-flight write',async()=>{
  const {system,guard}=fixture();
  const key=randomUUID();
  const copy=guard.copy(key,60);
  assert.equal(await system.readText(),'');
  assert.ok(await copy);
  assert.equal(await system.readText(),key);
  const next=guard.copy(randomUUID(),60);
  const locked=guard.clear();
  assert.ok(await next);
  assert.ok(await locked);
  assert.equal(await system.readText(),'');
});

test('expiry covers ordinary selections and leaves unrelated clipboard text alone',async()=>{
  const {system,guard}=fixture();
  await system.writeText('Fictional selection');
  assert.ok(await guard.watch(0.01));
  await delay(35);
  assert.equal(await system.readText(),'');
  await guard.copy(randomUUID(),0.02);
  await system.writeText('New text from another application');
  await delay(45);
  assert.equal(await system.readText(),'New text from another application');
  await guard.copy('Timer disabled',0);
  await guard.clear();
  assert.equal(await system.readText(),'Timer disabled');
});

test('clipboard failures reach the copy button and later operations still work',async t=>{
  const {system,guard}=fixture();
  const write=system.writeText,read=system.readText;
  globalThis.window={wallflower:{copy:text=>guard.copy(text,60)}};
  t.after(()=>{delete globalThis.window;});
  system.writeText=async()=>{throw new Error('busy');};
  await assert.rejects(copyText(randomUUID()),/Could not copy/);
  system.writeText=write;
  const key=randomUUID();
  await copyText(key);
  assert.equal(await read(),key);
  system.readText=async()=>{throw new Error('busy');};
  assert.equal(await guard.clear(),false);
  system.readText=read;
  assert.ok(await guard.clear());
  assert.equal(await read(),'');
});
