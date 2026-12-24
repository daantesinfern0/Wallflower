import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../store.mjs';
import {defaults,shortDate,accents,themes,accentKey} from '../ui/preferences.js';

function setup(t){
  const db=openStore(':memory:');
  t.after(()=>db.close());
  db.library.saveProfile({name:'Workspace example',practice:'Independent',credentials:'Example credentials'});
  const patient={newId:'DEMO',name:'Example Client',details:'',contact:'fictional-contact',pronouns:'',age:'',photo:'',concerns:''};
  const id=db.pro.book(db,{patient,day:'2026-01-05',start:'09:00',end:'09:50',summary:'Check in',title:'Winter visit',terms:{currency:'INR',fee:4000}},{});
  db.saveNote(id,'<p>Short preview</p><p>Beyond the <b>pre</b>view &amp; more</p>','Short preview');
  db.savePlan(patient.newId,'<article><table><tr><td>Strengths</td></tr></table></article>');
  db.library.resources(patient.newId,{action:'add',title:'Workbook',tags:'exercise',notes:'Try a walk'});
  db.library.resources(null,{action:'add',title:'Reading',notes:'Common article'});
  db.addTask('daily','2026-01-05','Review schedule');
  db.pro.configure({templates:[{name:'Custom',body:'Reflections'}]});
  db.saveBill(id,{currency:'INR',fee:4000,payments:[{day:'2026-01-05',amount:1000,method:'Cash'}]});
  return db;
}
test('global keyword search reaches full documents and metadata, including shared resources',t=>{
  const db=setup(t);
  for(const [query,kind] of [['credentials','Settings'],['demo','Clients'],['Winter','Appointments'],['beyond PREVIEW &','Notes'],['Strengths','Plans'],
    ['exercise','Resources'],['article','Resources'],['schedule','Tasks'],['reflections','Templates'],['Cash','Payments']]){
    const [hit]=db.search({query,scope:kind});
    assert.equal(hit?.kind,kind);
    assert.ok(!('html' in hit));
  }
  assert.equal(db.search({query:'<td>'}).length,0);
  assert.equal(db.search({query:'   '}).length,0);
  assert.throws(()=>db.search({query:'x'.repeat(151)}));
  assert.deepEqual(db.search({query:'article'}).map(r=>r.client),[null]);
});
test('private search excludes contact and payment fields and conceals result text',t=>{
  const db=setup(t);
  assert.equal(db.search({query:'fictional-contact'}).length,1);
  db.saveClientSettings({privacy:'on'});
  for(const query of ['Cash','fictional-contact','credentials'])assert.deepEqual(db.search({query}),[]);
  const [hit]=db.search({query:'Beyond'});
  assert.equal(hit.title,'Private match');
  assert.equal(hit.snippet,'Open to view');
});
test('search returns bounded pages with a lookahead row',t=>{
  const db=setup(t);
  for(let i=0;i<60;i++)db.addTask('daily','2026-01-05','Fixture '+i);
  const page=db.search({query:'fixture'});
  assert.equal(page.length,51);
  const next=db.search({query:'fixture',offset:50});
  assert.equal(next.length,10);
  assert.equal(page[50].task,next[0].task);
});
test('Studio, Lagoon and Journal retain independent accents across restore',t=>{
  const db=setup(t);
  assert.deepEqual(['studio','blue-hour','warm'].map(theme=>defaults[accentKey(theme)]),['mulberry','petrol','clay']);
  const prefs={...defaults};
  const choices={studio:'honey','blue-hour':'slate',warm:'sage',dark:'iris'};
  for(const [theme,accent] of Object.entries(choices)){
    prefs[accentKey(theme)]=accent;
    db.savePreferences(theme,accent,'on','plex',prefs);
  }
  const backup=db.backup();
  db.savePreferences('studio','mulberry','on','plex',defaults);
  db.restore(backup);
  const restored=JSON.parse(db.getAppearance().workspace);
  for(const [theme,accent] of Object.entries(choices)){
    assert.equal(restored[accentKey(theme)],accent);
    assert.throws(()=>db.savePreferences(theme,accent,'on','plex',{[accentKey(theme)]:'unknown'}));
  }
});
test('Lagoon retains each accent and restores independently of Polished',t=>{
  const db=setup(t);
  for(const accent of accents){
    db.savePreferences('blue-hour',accent,'on','newsreader',defaults);
    const backup=db.backup();
    db.savePreferences('dark',accent,'on','plex',defaults);
    assert.equal(db.getAppearance().theme,'dark');
    db.restore(backup);
    const restored=db.getAppearance();
    assert.equal(restored.theme,'blue-hour');
    assert.equal(restored.accent,accent);
    assert.equal(restored.font,'newsreader');
  }
});
test('Journal keeps legacy Warm selections and restores the chosen grain',t=>{
  const db=setup(t);
  db.savePreferences('warm','honey','on','plex',{scale:100});
  const legacy=db.getAppearance();
  assert.equal(legacy.theme,'warm');
  assert.equal({...defaults,...JSON.parse(legacy.workspace)}.texture,100);
  for(const texture of [0,37,100]){
    db.savePreferences('warm','honey','on','plex',{texture});
    const backup=db.backup();
    db.savePreferences('studio','sage','on','plex',defaults);
    db.restore(backup);
    assert.equal(JSON.parse(db.getAppearance().workspace).texture,texture);
  }
});
test('custom workspace preferences survive restore, invalid choices are rejected',t=>{
  const db=setup(t);
  const prefs={...defaults,scale:150,spacing:19,size:25,startup:'last',layoutWeek:'on',clientPanel:'off',selectionTools:'off',navigation:'compact'};
  for(const theme of themes)for(const accent of accents)db.savePreferences(theme,accent,'off','plex',prefs);
  const saved=db.backup();
  db.savePreferences('studio','mulberry','on','instrument',defaults);
  db.restore(saved);
  assert.deepEqual(JSON.parse(db.getAppearance().workspace),prefs);
  for(const invalid of [{texture:-1},{texture:101},{texture:1.5},{texture:'25'},{navigation:'invalid'},{clientPanel:'invalid'},{selectionTools:'invalid'},{scale:250},{density:'xx'},{unknown:true},{width:1},{size:20.5}]){
    assert.throws(()=>db.savePreferences('studio','mulberry','on','plex',invalid));
    assert.throws(()=>db.restore({...saved,preferences:{workspace:JSON.stringify(invalid)}}));
  }
  assert.equal(shortDate('2026-12-18','day'),'18/12/2026');
  assert.equal(shortDate('2026-12-18','month'),'12/18/2026');
});
