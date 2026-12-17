import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../store.mjs';
import { encryptBackup, decryptBackup } from '../transfer.mjs';

const profile = {name:'Fictional Therapist',practice:'Independent',credentials:'Sample qualification',email:'office@example.invalid'};
const client = {newId:'TEST-1',name:'Example Client',photo:'',contact:'',age:'',pronouns:'',source:'',details:'',concerns:''};
const pdf = Buffer.from('%PDF-1.7\nFictional signed file\n%%EOF');
const signed = { action:'add',title:'Example form',filename:'fictional-consent.pdf',signed:true,content:pdf.toString('base64') };
const first = client.newId, second = 'TEST-2';
function workspace(t) {
  const store = openStore(':memory:');
  t.after(()=>store.close());
  store.createClient(client);
  store.createClient({...client,newId:second});
  return store;
}

test('setup validates the therapist and creates credentials in the same transaction',t=>{
  const store=workspace(t);
  assert.equal(store.library.therapist(),null);
  assert.throws(()=>store.setPassword('',randomUUID(),{...profile,practice:'Organization'}));
  assert.equal(store.getPassword(),'');
  store.setPassword('',randomUUID(),profile);
  assert.equal(store.library.therapist().name,profile.name);
  assert.ok(store.getPassword());
  assert.throws(()=>store.library.saveProfile({...profile,website:'javascript:invalid'}));
});

test('templates merge current details, omit empty email fields, escape markup and keep edits client-specific',t=>{
  const store=workspace(t), lib=store.library;
  lib.saveProfile(profile);
  const doc=(id,...rest)=>lib.document(store.getClientProfile(id),...rest);
  const email=doc(first,'email');
  assert.ok(email.plain.startsWith('Hello Example,'));
  assert.equal(email.plain.split(profile.name).length,3);
  assert.doesNotMatch(email.plain,/\{\{|___/);
  doc(first,'email','save',email.source+'\n\nCustom <img> {{client}}');
  lib.saveProfile({...profile,name:'Changed name',practice:'Organization',organization:'Example & Co'});
  store.saveClientSettings({currency:'INR',fee:45600});
  store.saveClient({...client,id:first,name:'Renamed Client'});
  const updated=doc(first,'email');
  assert.match(updated.html,/Example &amp; Co/);
  assert.match(updated.plain,/Hello Renamed,/);
  assert.match(updated.html,/Custom &lt;img&gt; Renamed Client/);
  assert.doesNotMatch(doc(second,'email').plain,/Custom/);
  const consent=doc(first,'consent');
  assert.equal(consent.html.match(/<h2>\d+\./g).length,16);
  assert.match(consent.html,/₹456/);
  assert.match(consent.html,/<td>Therapist: Changed name/);
  assert.equal(consent.html.match(/Signature:/g).length,2);
  store.saveClientSettings({privacy:'on'});
  assert.doesNotMatch(doc(first,'consent').html,/₹456/);
  assert.match(doc(first,'consent','print').html,/₹456/);
  assert.throws(()=>doc(first,'email','save','{{unknown}}'));
  assert.equal(doc(first,'email','reset').custom,false);
});

test('links and signed files stay scoped through edits, ID changes and client deletion',t=>{
  const store=workspace(t), lib=store.library;
  lib.saveProfile(profile);
  lib.document(store.getClientProfile(first),'consent','save','Consent for {{client}}');
  const [item]=lib.resources(first,signed);
  assert.ok(item.signed);
  assert.equal(item.content,undefined);
  assert.ok(lib.fileBytes() > pdf.length);
  assert.throws(()=>lib.download(second,item.id));
  assert.throws(()=>lib.resources(second,{action:'remove',id:item.id}));
  assert.throws(()=>lib.resources(first,{...signed,filename:'file.exe'}));
  assert.throws(()=>lib.resources(first,{...signed,filename:'file.jpg'}));
  assert.throws(()=>lib.resources(first,{action:'add',title:'Unsafe link',url:'javascript:alert(1)'}));
  assert.throws(()=>lib.resources(first,{action:'add',title:'No file',notes:'Test',signed:true}));
  lib.resources(first,{...item,action:'edit',notes:'Returned'});
  lib.resources(second,{action:'add',title:'Article',url:'https://example.invalid/',notes:'Summary'});
  store.saveClient({...client,id:first,newId:'NEW-ID'});
  assert.deepEqual(lib.download('NEW-ID',item.id).bytes,pdf);
  assert.equal(lib.resources('NEW-ID',{action:'list'})[0].notes,'Returned');
  assert.equal(lib.document(store.getClientProfile('NEW-ID'),'consent').plain,'Consent for Example Client');
  const row=store.snapshot().patients.find(p=>p.id==='NEW-ID');
  store.deleteClient(row.id,row.updated);
  assert.deepEqual(lib.backup().documents.map(d=>d.client_id),[second]);
});

test('encrypted migration rekeys documents and rejects malformed files atomically, including legacy restore',async t=>{
  const store=workspace(t), lib=store.library;
  lib.saveProfile(profile);
  lib.document(store.getClientProfile(first),'email','save','Sync {{therapist}}');
  const [item]=lib.resources(first,signed);
  const phrase=randomUUID();
  const encrypted=await encryptBackup(store.backup(),phrase);
  assert.equal(encrypted.includes(signed.filename),false);
  const data=await decryptBackup(encrypted,phrase);
  const copy=workspace(t);
  copy.restore(data);
  assert.deepEqual(copy.library.download(first,item.id).bytes,pdf);
  assert.deepEqual(copy.library.backup(),lib.backup());
  data.library.documents.find(row=>row.id===item.id).content='invalid';
  assert.throws(()=>copy.restore(data));
  assert.deepEqual(copy.library.backup(),lib.backup());
  delete data.library;
  copy.restore(data);
  assert.equal(copy.library.therapist().name,profile.name);
  assert.deepEqual(copy.library.backup().documents,[]);
});

test('Windows keeps profile, drafts and file data encrypted across restarts and rejects tampering',
  {skip:process.platform!=='win32'},t=>{
    const dir=mkdtempSync(join(tmpdir(),'wf-library-test-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const file=join(dir,'fixture.sqlite');
    let store=openStore(file);
    store.createClient(client);
    store.library.saveProfile(profile);
    store.library.document(store.getClientProfile(first),'email','save','Fictional draft');
    const [item]=store.library.resources(first,signed);
    store.close();
    const bytes=readFileSync(file);
    for(const value of [profile.name,profile.email,'Fictional draft',signed.title,signed.filename,signed.content,pdf])
      assert.equal(bytes.includes(value),false);
    store=openStore(file);
    assert.deepEqual(store.library.download(first,item.id).bytes,pdf);
    assert.equal(store.library.therapist().name,profile.name);
    store.close();
    const raw=new DatabaseSync(file);
    raw.exec("UPDATE client_documents SET metadata=(SELECT metadata FROM client_documents WHERE id='email') WHERE content IS NOT NULL");
    raw.close();
    store=openStore(file);
    try { assert.throws(()=>store.library.download(first,item.id),/verified/); }
    finally { store.close(); }
  });
