import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { credential, readArchive } from './archive.mjs';
import { localDay } from './ui/payment-report.js';
import pkg from './package.json' with {type:'json'};

const hour=3600000;
const defaults={interval:24,daily:7,weekly:4,monthly:6};
function options(input) {
  const {interval,daily,weekly,monthly}=input;
  if (![1,24,168].includes(interval) || ![daily,weekly,monthly].every(n=>Number.isInteger(n)&&n>=1&&n<=60))
    throw new Error('Check your backup frequency and retention counts.');
  return {interval,daily,weekly,monthly};
}
export function retained(files,settings) {
  const keep=new Set(),days=new Set(),weeks=new Set(),months=new Set();
  for (const item of [...files].sort((a,b)=>b.time-a.time)) {
    const date=new Date(item.time);
    const day=localDay(date);
    date.setDate(date.getDate()-(date.getDay()+6)%7);
    for (const [seen,bucket,limit] of [[days,day,settings.daily],[weeks,localDay(date),settings.weekly],[months,day.slice(0,7),settings.monthly]]) {
      if (seen.size<limit && !seen.has(bucket)) {
        seen.add(bucket);
        keep.add(item);
      }
    }
  }
  return keep;
}
function prune(schedule,files) {
  const available=files.filter(file=>/^Wallflower-auto-\d{4}-\d\d-\d\d-[a-f0-9-]{36}\.wallflower$/.test(file.name)
    && existsSync(join(schedule.folder,file.name)));
  const keep=retained(available,schedule);
  return available.filter(file=>{
    if (keep.has(file)) return true;
    const path=join(schedule.folder,file.name);
    try {
      const info=statSync(path);
      if (info.size===file.size && info.mtimeMs===file.modified) rmSync(path);
      return false;
    } catch {return true;}
  });
}

function oneDriveFolders(env) {
  const roots=new Set([env.OneDriveConsumer,env.OneDriveCommercial,env.OneDrive]);
  return [...roots].filter(root=>{
    if (!root || !isAbsolute(root)) return false;
    try { return statSync(root).isDirectory(); }
    catch { return false; }
  })
    .map(root=>join(root,'Wallflower Backups'));
}

export function backupService(vault,dataDir,env=process.env) {
  let busy=false,worker;
  async function run(input) {
    const dir=mkdtempSync(join(dataDir,'check-'));
    try {
      return await new Promise((resolve,reject)=>{
        worker=new Worker(new URL('./backup-worker.mjs',import.meta.url),{
          workerData:{...input,scratch:join(dir,'test.sqlite')},execArgv:[]
        });
        input.reader?.key.fill(0);
        let result;
        worker.once('message',value=>{result=value;});
        worker.once('error',()=>{result=null;});
        worker.once('exit',code=>{
          if (code || !result || result.failed) reject(new Error(input.checkOnly
            ? 'The database check did not pass. Keep your last verified backup and check local storage.'
            : input.reader
            ? 'Backup failed verification. Check the folder, available space and workspace data.'
            : 'Backup verification failed. Check the passphrase and file.'));
          else resolve(result.revision);
        });
      });
    } finally {
      worker=null;
      input.reader?.key.fill(0);
      rmSync(dir,{recursive:true,force:true,maxRetries:3});
    }
  }
  function status() {
    const {safety}=vault.store;
    const schedule=safety.get('schedule');
    return {
      ...safety.get('health',{}),checked:safety.get('checked'),busy,enabled:!!schedule,folder:schedule?.folder,
      oneDrive:oneDriveFolders(env),count:schedule?.files.length??0,next:schedule?.next,
      options:schedule?options(schedule):defaults,retention:safety.retention()
    };
  }
  async function perform(action,body={},choose,authorized=()=>true) {
    const store=vault.store;
    if (!store || busy) throw new Error('A backup operation is already in progress.');
    const active=()=>store===vault.store && authorized();
    const {safety}=store;
    let schedule=safety.get('schedule');
    const automatic=action==='run-backup' || action==='schedule';
    let temporary;
    busy=true;
    try {
      if (action==='integrity') {
        await run({reader:vault.readerCredentials(),checkOnly:true});
        if (active()) safety.set('checked',Date.now());
        return;
      }
      if (action==='stop-backups') {
        safety.set('schedule',null);
        safety.set('health',{...safety.get('health',{}),failure:null});
        return;
      }
      if (action==='verify'||action==='restore') {
        if (action==='restore' && body.replace!==true) throw new Error('Confirm workspace replacement.');
        const path=await choose('open');
        if (!path || !active()) return {cancelled:true};
        if (action==='verify') {
          await run({path,passphrase:body.passphrase});
          if (active()) safety.set('health',{...safety.get('health',{}),verified:Date.now()});
        } else {
          await readArchive(path,body.passphrase,store,active);
          safety.expire();
          vault.appearance();
          if (schedule) safety.set('schedule',{...schedule,revision:-1,next:Date.now()});
        }
        return;
      }
      if (action==='schedule') {
        const settings=options(body);
        if (body.password===body.passphrase) throw new Error('Use a separate passphrase for automatic backups.');
        let folder=body.oneDrive;
        if (folder) {
          if (!oneDriveFolders(env).includes(folder)) throw new Error('OneDrive is unavailable. Check your account or choose another folder.');
          if (!existsSync(folder)) mkdirSync(folder);
        } else {
          folder=await choose('folder');
        }
        if (!folder || !active()) return {cancelled:true};
        const secret=await credential(body.passphrase);
        schedule={folder,secret,...settings,files:schedule?.folder===folder?schedule.files:[]};
      }
      if (automatic && !schedule) throw new Error('Set up automatic backups first.');
      const folder=automatic?schedule.folder:await choose('folder');
      if (!folder || !active()) return {cancelled:true};
      const secret=automatic?schedule.secret:await credential(body.passphrase);
      if (!active()) return {cancelled:true};
      const name='Wallflower-'+(automatic?'auto-':'')+localDay()+'-'+randomUUID()+'.wallflower';
      const path=join(folder,name);
      temporary=path+'.partial';
      const revision=await run({path:temporary,secret,reader:vault.readerCredentials()});
      if (!active()) return {cancelled:true};
      renameSync(temporary,path);
      temporary=null;
      const time=Date.now();
      if (automatic) {
        const info=statSync(path);
        const files=prune(schedule,[...schedule.files,{time,name,size:info.size,modified:info.mtimeMs}]);
        safety.set('schedule',{...schedule,files,revision,version:pkg.version,next:time+schedule.interval*hour});
      }
      const failure=automatic?null:safety.get('health')?.failure;
      safety.set('health',{success:time,verified:time,failure});
      store.reminders.backedUp();
      return {name};
    } catch(error) {
      if (action==='run-backup' && active() && schedule) {
        const health=safety.get('health',{});
        safety.set('health',{...health,failure:health.failure||Date.now()});
        safety.set('schedule',{...schedule,next:Date.now()+hour});
      }
      throw error;
    } finally {
      busy=false;
      if (temporary) rmSync(temporary,{force:true});
    }
  }
  async function tick(now=Date.now()) {
    if (!vault.store || busy) return;
    const {safety}=vault.store;
    safety.expire(now);
    const schedule=safety.get('schedule');
    if (!schedule) return;
    const retry=!!safety.get('health')?.failure;
    const changedVersion=schedule.version!==pkg.version && !retry;
    if (!changedVersion && schedule.next>now) return;
    if (!retry && !changedVersion && schedule.revision===safety.get('changes') && existsSync(join(schedule.folder,schedule.files.at(-1).name))) {
      safety.set('schedule',{...schedule,next:now+schedule.interval*hour});
      return;
    }
    await perform('run-backup');
  }
  return {status,perform,tick,stop:()=>worker?.terminate()};
}
