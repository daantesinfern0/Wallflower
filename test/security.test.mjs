import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../store.mjs';
import { openVault } from '../vault.mjs';
import { workspaceAccess } from '../access.mjs';

const profile={name:'Example Professional',practice:'Independent'};
const client={newId:'FICTIONAL',name:'Fictional Client',contact:'contact@example.invalid',details:'Sample details',
  photo:'',pronouns:'',age:'',source:'',concerns:''};
const valid=()=>true;
const create=next=>({next,confirmation:next,profile});
function workspace(t) {
  const dir=mkdtempSync(join(tmpdir(),'wf-protection-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const file=join(dir,'workspace.sqlite');
  const open=()=>openVault(file);
  return {dir,file,open};
}
function populate(s) {
  s.createClient(client);
  s.savePlan(client.newId,'Sample treatment summary');
  const id=s.saveAppointment({patient:{...client,id:client.newId},day:'2026-01-01',title:'Sample booking',summary:'',
    start:'11:00',end:'12:00',mode:'Online',session_type:'Example'});
  s.saveNote(id,'Private test text','Private preview');
  s.addTask('daily','2026-01-01','Synthetic action');
  s.saveBill(id,{currency:'INR',fee:5500,payments:[{amount:1000,method:'Cash',day:'2026-01-01'}]});
  s.library.resources(client.newId,{action:'add',title:'Example resource',notes:'Example attachment'});
  s.savePreferences('light','sage','on','plex');
  return id;
}
function checkFiles(dir,values) {
  for (const path of readdirSync(dir)) {
    const bytes=readFileSync(join(dir,path));
    for (const item of values) assert.ok(!bytes.includes(item),'A private marker was present on disk');
  }
}
const markers=[profile.name,client.name,client.contact,'Sample treatment summary','Sample booking',
  'Private test text','Private preview','Synthetic action','Example attachment'];
test('password, recovery and Hello wrapping are independent and database plus WAL hide records',async t=>{
  const {open,dir,file}=workspace(t);
  const v=open();
  const password=randomUUID(),changed=randomUUID(),reset=randomUUID();
  try {
    await assert.rejects(v.setup(create('short'),valid),/15 characters/);
    assert.ok(!existsSync(file));
    const code=await v.setup(create(password),valid);
    assert.ok(!v.store);
    await assert.rejects(v.unlock(changed,valid));
    await v.unlock(password,valid);
    const id=populate(v.store);
    v.appearance();
    v.configure({idle:1,capture:true,minimize:true,clipboard:30});
    checkFiles(dir,[...markers,password,code]);
    await v.change(create(changed),valid);
    const secret=randomBytes(32).toString('base64url');
    v.enrollHello(randomUUID(),secret);
    v.lock();
    assert.ok(!v.store);
    await assert.rejects(v.unlock(password,valid));
    assert.throws(()=>v.hello(randomBytes(32).toString('base64url')));
    v.hello(secret);
    assert.equal(v.store.getNote(id).preview,'Private preview');
    const replacement=v.rotate();
    v.lock();
    await assert.rejects(v.recover({...create(reset),code},valid));
    const nextCode=await v.recover({...create(reset),code:replacement},valid);
    assert.throws(()=>v.hello(secret));
    await assert.rejects(v.recover({...create(reset),code:replacement},valid));
    await assert.rejects(v.unlock(changed,valid));
    await v.unlock(reset,valid);
    assert.equal(v.store.getPlan(client.newId).html,'Sample treatment summary');
    checkFiles(dir,[...markers,secret,changed,reset,replacement,nextCode]);
    assert.throws(()=>open(),/already running/);
  } finally {v.close();}
  const plain=new DatabaseSync(file,{readOnly:true});
  try { assert.throws(()=>plain.prepare('SELECT * FROM notes').all()); } finally {plain.close();}
  const reopened=open();
  try {
    assert.equal(reopened.status().appearance.theme,'light');
    assert.equal(reopened.status().appearance.font,'plex');
    await reopened.unlock(reset,valid);
    assert.equal(reopened.options.idle,1);
    assert.equal(reopened.store.snapshot().appointments[0].bill.fee,5500);
    assert.equal(reopened.store.library.resources(client.newId,{action:'list'})[0].notes,'Example attachment');
  } finally {reopened.close();}
});

test('legacy password checked before verified migration with all linked records',{skip:process.platform!=='win32'},async t=>{
  const {open,dir,file}=workspace(t);
  const old=openStore(file), current=randomUUID(), next=randomUUID(), salt=randomUUID();
  const digest=salt+':'+scryptSync(current,salt,64,{N:32768,maxmem:67108864}).toString('hex');
  old.setPassword('',digest,profile);
  populate(old);
  const before=old.backup();
  old.close();
  const v=open();
  try {
    assert.equal(v.status().setup,'upgrade');
    await assert.rejects(v.setup({...create(next),current:next},valid),/current password/);
    assert.equal(readFileSync(file).subarray(0,6).toString(),'SQLite');
    await v.setup({...create(next),current},valid);
    await v.unlock(next,valid);
    assert.deepEqual(JSON.parse(JSON.stringify(v.store.backup())),JSON.parse(JSON.stringify(before)));
    checkFiles(dir,[...markers,digest,current,next]);
  } finally {v.close();}
});

test('locked sessions deny access, throttle attempts and require password for transfers',async t=>{
  const {open}=workspace(t), v=open(), pw=randomUUID();
  const request={headers:{}}, response={setHeader:(_,s)=>request.headers.cookie=s.split(';')[0]};
  const access=workspaceAccess(v,'/fixture');
  try {
    await access.enter('setup',create(pw),response);
    assert.equal(access.getSession(request),null);
    await access.enter('unlock',{password:pw},response);
    assert.ok(await access.authorizeTransfer(request,pw));
    await assert.rejects(access.authorizeTransfer(request,randomUUID()),/Incorrect/);
    access.getSession(request).activeAt-=301000;
    assert.equal(access.getSession(request),null);
    assert.ok(!v.store);
    await access.enter('unlock',{password:pw},response);
    access.forceLock();
    assert.ok(!v.store);
    for(let i=0;i<5;i++)await assert.rejects(access.enter('unlock',{password:randomUUID()},response),/Incorrect/);
    await assert.rejects(access.enter('unlock',{password:pw},response),/Wait/);
  } finally {access.forceLock();v.close();}
});
