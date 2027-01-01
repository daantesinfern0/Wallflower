import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync,statSync } from 'node:fs';
import { openStore } from '../store.mjs';
import { openVault } from '../vault.mjs';
import { backupService,retained } from '../backups.mjs';
import { readArchive,writeArchive,credential } from '../archive.mjs';
import { encryptBackup,backupLimit } from '../transfer.mjs';

const client={newId:'DEMO',name:'Fictional example',contact:'',details:'',photo:'',pronouns:'',age:'',concerns:''};
function populate(store) {
  const id=store.saveAppointment({patient:client,title:'Sample',day:'2026-01-01',summary:'',start:'10:00',end:'11:00'});
  store.savePlan('DEMO','Example plan');
  store.savePlan('DEMO','Edited plan');
  store.saveNote(id,'First','First');
  store.saveNote(id,'Second','Second');
  store.library.resources('DEMO',{action:'add',title:'Example resource',notes:'Example content'});
  store.saveBill(id,{currency:'INR',fee:1000,payments:[{amount:500,method:'Cash',day:'2026-01-01'}]});
  return id;
}
function temporary(t,close) {
  const dir=mkdtempSync(join(tmpdir(),'wf-safety-'));
  t.after(()=>{close?.();rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  return dir;
}

test('notes and plans retain their newest 20 versions independently, including after restore',t=>{
  const s=openStore(':memory:');
  t.after(()=>s.close());
  const id=populate(s);
  for (let i=1;i<=25;i++) {
    s.saveNote(id,'Note '+i,'');
    s.savePlan('DEMO','Plan '+i);
  }
  function check() {
    for (const target of [id,0]) {
      const history=(action,id)=>s.safety.history({client:'DEMO',target,action,id});
      const rows=history('list');
      assert.equal(rows.length,20);
      assert.equal(history('preview',rows.at(-1).id).html,target?'Note 5':'Plan 5');
      assert.equal(history('preview',rows[0].id).html,target?'Note 24':'Plan 24');
    }
  }
  check();
  const data=s.backup();
  data.note_versions.unshift(...data.note_versions.slice(0,5));
  s.restore(data);
  check();
});

test('history, deletion, ID reuse, linked records and expiration',t=>{
  const s=openStore(':memory:');
  t.after(()=>s.close());
  const id=populate(s);
  const history=(action,args={})=>s.safety.history({client:'DEMO',target:id,action,...args});
  const [v]=history('list');
  assert.equal(history('preview',v).html,'First');
  history('restore',{id:v.id,updated:s.getNote(id).updated});
  assert.equal(s.getNote(id).html,'First');
  assert.equal(history('list').length,2);
  history('remove',{updated:s.getNote(id).updated});
  history('remove',{updated:s.getPlan('DEMO').updated,target:0});
  assert.equal(s.getNote(id),null);
  assert.equal(s.getPlan('DEMO'),null);
  s.safety.removeResource('DEMO',s.library.resources('DEMO',{action:'list'})[0].id);
  s.cancelAppointment(id,true);
  s.deleteClient('DEMO',s.snapshot().patients[0].updated,true);
  assert.equal(s.safety.list().length,1);
  const other=s.saveAppointment({patient:{...client,newId:'OTHER'},title:'Other',day:'2026-01-02',summary:'',start:'10:00',end:'11:00'});
  assert.notEqual(other,id);
  s.safety.recycle(s.safety.list()[0].id,false);
  assert.equal(s.safety.list().length,4);
  for (const row of s.safety.list()) s.safety.recycle(row.id,false);
  assert.equal(s.snapshot().appointments[0].bill.payments[0].amount,500);
  assert.equal(s.snapshot().appointments[0].cancelled,0);
  assert.equal(s.getPlan('DEMO').html,'Edited plan');
  assert.equal(history('list').length,2);
  assert.equal(s.library.resources('DEMO',{action:'list'})[0].title,'Example resource');
  history('remove',{updated:s.getNote(id).updated});
  s.saveNote(id,'New','New');
  assert.throws(()=>s.safety.recycle(s.safety.list()[0].id,false),/newer/);
  s.safety.expire(Date.now()+31*86400000);
  assert.equal(s.safety.list().length,0);
  assert.equal(s.getNote(id).html,'New');
});

test('OneDrive automatic copy restores into an independent workspace',async t=>{
  const root=temporary(t);
  async function workspace() {
    const dir=temporary(t,()=>vault.close());
    const vault=openVault(join(dir,'db.sqlite'));
    const next=randomUUID();
    await vault.setup({next,confirmation:next,profile:{name:'Example',practice:'Independent'}},()=>true);
    await vault.unlock(next,()=>true);
    return {vault,dir,next};
  }
  const source=await workspace();
  const id=populate(source.vault.store);
  const service=backupService(source.vault,source.dir,{OneDrive:root,OneDriveConsumer:root});
  const oneDrive=join(root,'Wallflower Backups');
  assert.deepEqual(service.status().oneDrive,[oneDrive]);
  const passphrase=randomUUID();
  const settings={...service.status().options,password:source.next,passphrase,oneDrive};
  await assert.rejects(service.perform('schedule',{...settings,oneDrive:source.dir}),/unavailable/);
  await service.perform('schedule',settings);
  const {name}=await service.perform('run-backup');
  source.vault.lock();
  const target=await workspace();
  const recovery=backupService(target.vault,target.dir,{});
  assert.deepEqual(recovery.status().oneDrive,[]);
  await recovery.perform('restore',{replace:true,passphrase},async()=>join(oneDrive,name));
  assert.equal(target.vault.store.getNote(id).html,'Second');
  assert.equal(recovery.status().enabled,false);
});

test('scheduled encrypted backup, verification, restart recovery, failure retry and restore',async t=>{
  const dir=temporary(t,()=>vault.close());
  const vault=openVault(join(dir,'db.sqlite'));
  const next=randomUUID(),passphrase=randomUUID(),valid=()=>true;
  await vault.setup({next,confirmation:next,profile:{name:'Example',practice:'Independent'}},valid);
  await vault.unlock(next,valid);
  const id=populate(vault.store);
  vault.lock();
  await vault.unlock(next,valid);
  const store=vault.store;
  assert.equal(store.safety.get('resume').target,id);
  assert.equal(store.getNote(id).html,'Second');
  store.deleteClient('DEMO',store.snapshot().patients[0].updated,true);
  const service=backupService(vault,dir);
  await service.perform('integrity');
  assert.ok(service.status().checked);
  const settings={passphrase,password:next,...service.status().options};
  const {name}=await service.perform('schedule',settings,async()=>dir);
  const file=join(dir,name);
  assert.equal(service.status().count,1);
  assert.ok(!readFileSync(file).includes(client.name));
  await service.perform('verify',{passphrase},async()=>file);
  await service.tick(service.status().next+1);
  assert.ok(readdirSync(dir).includes(name));
  store.safety.recycle(store.safety.list()[0].id,true);
  await service.perform('restore',{passphrase,replace:true},async()=>file);
  assert.equal(store.safety.list().length,1);
  store.safety.recycle(store.safety.list()[0].id,false);
  assert.equal(store.getNote(id).html,'Second');
  assert.equal(store.safety.history({client:'DEMO',target:id,action:'list'}).length,1);
  assert.equal(store.library.resources('DEMO',{action:'list'}).length,1);
  const config=store.safety.get('schedule');
  store.safety.set('schedule',{...config,folder:join(dir,'missing')});
  await assert.rejects(service.tick(Date.now()+86400001));
  assert.ok(service.status().failure);
  assert.ok(store.reminders.get().items.some(item=>item.kind==='backupFailure'));
  store.safety.set('schedule',config);
  await service.tick(Date.now()+86400001);
  assert.ok(!service.status().failure);
  assert.ok(!store.reminders.get().items.some(item=>item.kind==='backupFailure'));
  assert.equal(service.status().count,1);
  assert.ok(!readdirSync(dir).includes(name));
  assert.ok(!readdirSync(dir).some(f=>f.endsWith('.partial')||f.startsWith('check-')));
});

test('abrupt process exit preserves the last committed autosave and version',async t=>{
  const dir=temporary(t);
  const file=join(dir,'test.sqlite');
  const next=randomUUID();
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {openVault} from './vault.mjs';
    const {file,next}=JSON.parse(process.env.SYNTHETIC_WORKSPACE);
    const vault=openVault(file);
    const valid=()=>true;
    await vault.setup({next,confirmation:next,profile:{name:'Example',practice:'Independent'}},valid);
    await vault.unlock(next,valid);
    vault.store.createClient(${JSON.stringify(client)});
    vault.store.savePlan('DEMO','Original');
    vault.store.savePlan('DEMO','Autosaved');
    process.exit(42);
  `],{env:{...process.env,SYNTHETIC_WORKSPACE:JSON.stringify({file,next})},timeout:20000,windowsHide:true});
  assert.equal(child.status,42);
  const vault=openVault(file);
  try {
    await vault.unlock(next,()=>true);
    assert.equal(vault.store.safety.get('resume').client,'DEMO');
    assert.equal(vault.store.getPlan('DEMO').html,'Autosaved');
    assert.equal(vault.store.safety.history({action:'list',client:'DEMO',target:0}).length,1);
  } finally {vault.close();}
});

test('truncated and tampered backups roll back, old backups still restore',async t=>{
  const file=join(temporary(t),'test.wallflower');
  const s=openStore(':memory:'),pass=randomUUID();
  t.after(()=>s.close());
  const id=populate(s);
  writeArchive(s,file,await credential(pass));
  const original=readFileSync(file);
  s.saveNote(id,'Keep','Keep');
  await assert.rejects(readArchive(file,randomUUID(),s));
  for (const bytes of [original.subarray(0,-1),Buffer.concat([original,Buffer.from('x')]),Buffer.from(original)]) {
    if (bytes.length===original.length) bytes[bytes.length-2]^=1;
    writeFileSync(file,bytes);
    await assert.rejects(readArchive(file,pass,s));
    assert.equal(s.getNote(id).html,'Keep');
  }
  const data=s.backup();
  for (const field of ['bin','bin_records','note_versions','retention']) delete data[field];
  writeFileSync(file,await encryptBackup(data,pass));
  s.saveNote(id,'Changed','Changed');
  await readArchive(file,pass,s);
  assert.equal(s.getNote(id).html,'Keep');
});
test('retention keeps the newest copy from distinct daily, weekly and monthly buckets',()=>{
  const files=Array.from({length:240},(_,i)=>({time:+new Date(2026,0,i+1,12)}));
  const keep=retained(files,{daily:7,weekly:4,monthly:6});
  assert.equal(new Set([...keep].map(f=>new Date(f.time).getMonth())).size,6);
  assert.ok(files.slice(-7).every(f=>keep.has(f)));
  assert.ok(keep.size<=17);
});
test('streamed archive larger than 64 MiB restores every attachment',async t=>{
  const file=join(temporary(t),'large.wallflower');
  const s=openStore(':memory:'),pass=randomUUID();
  t.after(()=>s.close());
  s.createClient(client);
  const content=Buffer.alloc(7*1024*1024,65).toString('base64');
  for (let i=0;i<7;i++) s.library.resources('DEMO',{action:'add',title:'Sample '+i,filename:'test.txt',content});
  writeArchive(s,file,await credential(pass));
  assert.ok(statSync(file).size>backupLimit);
  await readArchive(file,pass,s);
  const list=s.library.resources('DEMO',{action:'list'});
  assert.equal(list.length,7);
  for (const item of list) assert.equal(s.library.download('DEMO',item.id).bytes.length,7*1024*1024);
});
