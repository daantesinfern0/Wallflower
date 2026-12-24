import { argon2, randomBytes, createCipheriv, createDecipheriv, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify, isDeepStrictEqual } from 'node:util';
import { existsSync, readFileSync, writeFileSync, openSync, readSync, closeSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import Database from 'better-sqlite3-multiple-ciphers';
import { openStore } from './store.mjs';

const derive = promisify(argon2), oldHash = promisify(scrypt);
const decode = text => Buffer.from(text,'base64url');
const encode = bytes => bytes.toString('base64url');
const fail = message => { throw new Error(message); };
export function checkPassword({next,confirmation}) {
  if (typeof next !== 'string' || [...next.trim()].length < 15 || next.length > 256)
    fail('Use a passphrase of at least 15 characters and at most 256 characters.');
  if (next !== confirmation) fail('The passwords do not match.');
}
async function deriveKey(password,salt) {
  if (typeof password !== 'string' || !password || password.length > 256) fail('Enter your workspace password.');
  const message = Buffer.from(password);
  try {
    return await derive('argon2id',{message,nonce:decode(salt),parallelism:1,tagLength:32,memory:65536,passes:3});
  } finally { message.fill(0); }
}

function wrap(key,secret,purpose) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',secret,iv);
  cipher.setAAD(Buffer.from('wallflower/key/v1/'+purpose));
  return encode(Buffer.concat([iv,cipher.update(key),cipher.final(),cipher.getAuthTag()]));
}
function unwrap(record,secret,purpose) {
  try {
    const bytes=decode(record);
    if (bytes.length !== 60) return null;
    const cipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12));
    cipher.setAAD(Buffer.from('wallflower/key/v1/'+purpose));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
  } catch { return null; }
  finally { secret.fill(0); }
}
async function passwordRecord(key,password) {
  const salt=encode(randomBytes(16)), secret=await deriveKey(password,salt);
  try { return {salt,password:wrap(key,secret,'password')}; }
  finally { secret.fill(0); }
}
function recoveryRecord(key) {
  const secret=randomBytes(32);
  try {
    return {recovery:wrap(key,secret,'recovery'),code:secret.toString('hex').toUpperCase().match(/.{8}/g).join('-')};
  } finally { secret.fill(0); }
}
function writeMetadata(path,data) {
  const tmp=path+'.tmp';
  writeFileSync(tmp,JSON.stringify(data),{flush:true,mode:0o600});
  renameSync(tmp,path);
}
function lockAppearance(store) {
  const {theme,accent,font,workspace}=store.getAppearance();
  const appearance={theme,accent,font};
  if(workspace){
    const {texture,motion}=JSON.parse(workspace);
    if(theme==='warm')appearance.texture=texture;
    if(motion==='on')appearance.motion='on';
  }
  return appearance;
}
function plaintext(file) {
  const fd=openSync(file,'r'), header=Buffer.alloc(16);
  try { readSync(fd,header,0,16,0); }
  finally { closeSync(fd); }
  return header.toString('ascii')==='SQLite format 3\0';
}
export function encryptedStore(file,key,create=false) {
  const db=new Database(file,{fileMustExist:!create});
  const raw=Buffer.concat([Buffer.from('raw:bin:'),key]);
  try {
    db.pragma("cipher='sqlcipher'");
    db.pragma('legacy=4');
    if (db.key(raw)!==0 || db.pragma('cipher',{simple:true})!=='sqlcipher') fail('Database encryption unavailable.');
    db.exec('PRAGMA temp_store=MEMORY; PRAGMA secure_delete=ON; PRAGMA trusted_schema=OFF');
    if (db.pragma('quick_check',{simple:true})!=='ok') fail('Database verification failed.');
    return openStore(file,db,key);
  } catch (error) { db.close(); throw error; }
  finally { raw.fill(0); }
}
function loadLegacy(file) {
  const db=new DatabaseSync(file,{readOnly:true});
  try {
    return db.prepare('SELECT digest FROM workspace_password WHERE singleton=1').get()?.digest ?? '';
  } finally { db.close(); }
}
async function legacyPassword(password,digest) {
  if (!digest) return;
  if (typeof password !== 'string' || password.length>256) fail('Enter your current password.');
  const [salt,expected]=digest.split(':');
  const actual=await oldHash(password,salt,64,{N:32768,maxmem:67108864});
  if (!timingSafeEqual(actual,Buffer.from(expected,'hex'))) fail('Incorrect current password.');
}

function migrate(file,key,profile,metadata,legacy) {
  const staging=file+'.staging', meta=file+'.keys';
  let source,target;
  try {
    if (legacy) {
      source=openStore(file);
      source.prepareMigration();
      if (source.getPassword()!==legacy.digest) fail('Restart Wallflower before upgrading.');
    }
    const data=source?.backup(true);
    for (const ext of ['', '-shm','-wal','-journal']) rmSync(staging+ext,{force:true});
    target=encryptedStore(staging,key,true);
    if (data) {
      target.restore(data);
      target.reminders.configure(data.reminders.settings);
    } else {
      target.library.saveProfile(profile);
      target.safety.set('welcome',4);
    }
    target.close();
    target=null;
    if (plaintext(staging)) fail('Failed to encrypt workspace.');
    target=encryptedStore(staging,key);
    if (data && !isDeepStrictEqual(JSON.parse(JSON.stringify(data)),JSON.parse(JSON.stringify(target.backup()))))
      fail('The migrated data did not match. The original workspace was kept.');
    metadata.appearance=lockAppearance(target);
    target.close();
    target=null;
    source?.close();
    source=null;
    if (['-wal','-journal','-shm'].some(ext=>existsSync(file+ext)||existsSync(staging+ext)))
      fail('Close other Wallflower windows, restart and try again.');
    writeMetadata(meta,metadata);
    renameSync(staging,file);
  } finally { target?.close(); source?.close(); }
}

export function openVault(file) {
  const guard=new DatabaseSync(file+'.guard');
  try { guard.exec('BEGIN EXCLUSIVE'); }
  catch { guard.close(); fail('Another Wallflower instance is already running.'); }
  const path=file+'.keys';
  let legacy,meta,key,store,options;
  try {
    if (existsSync(file)) {
      if (plaintext(file)) legacy={digest:loadLegacy(file)};
      else {
        meta=JSON.parse(readFileSync(path,'utf8'));
        if (meta?.version!==1 || !meta.salt || !meta.password || !meta.recovery) fail('Invalid encryption metadata.');
      }
    }
  } catch { guard.close(); fail('Cannot read workspace security information. Keep the database and its .keys file together.'); }
  function persist(changes) {
    const updated={...meta,...changes};
    writeMetadata(path,updated);
    meta=updated;
  }
  function lock() {
    try { store?.close(); }
    finally { store=null; key?.fill(0); key=null; options=null; }
  }
  function activate(candidate) {
    try {
      if (!candidate) fail('Incorrect password or unavailable key.');
      store=encryptedStore(file,candidate);
      options=store.protection();
      key=candidate;
    } catch(error) { candidate?.fill(0); lock(); throw error; }
  }
  function authenticated(candidate) {
    try { return !!key && !!candidate && timingSafeEqual(key,candidate); }
    finally { candidate?.fill(0); }
  }
  async function readPassword(password) {
    return unwrap(meta.password,await deriveKey(password,meta.salt),'password');
  }
  return {
    get store(){return store;},
    readerCredentials(){
      if (!key) fail('Unlock the workspace first.');
      return {file,key:Buffer.from(key)};
    },
    get ready(){return !!meta;},
    get options(){return {idle:5,minimize:false,capture:!store,clipboard:60,...options};},
    status() {
      const {theme,accent,font,texture,motion}=meta?.appearance ?? {};
      const appearance={theme,accent,font};
      if(motion==='on')appearance.motion='on';
      if(theme==='warm' && Number.isInteger(texture) && texture>=0 && texture<=100)appearance.texture=texture;
      return {setup:legacy?'upgrade':meta?null:'new',hasPassword:!!(meta || legacy?.digest),
        appearance,hello:meta?.hello?.id};
    },
    async setup(input,valid) {
      if (meta) fail('Workspace already protected.');
      checkPassword(input);
      if (legacy) await legacyPassword(input.current,legacy.digest);
      const fresh=randomBytes(32);
      try {
        const {recovery,code}=recoveryRecord(fresh);
        const data={version:1,recovery,...await passwordRecord(fresh,input.next)};
        if (!valid()) fail('Setup expired. Try again.');
        migrate(file,fresh,input.profile,data,legacy);
        legacy=null;
        meta=data;
        return code;
      } finally { fresh.fill(0); }
    },
    async unlock(password,valid) {
      const candidate=await readPassword(password);
      if (!valid()) {candidate?.fill(0);fail('Unlock cancelled.');}
      activate(candidate);
    },
    async verify(password) { return authenticated(await readPassword(password)); },
    async change(input,valid) {
      checkPassword(input);
      const record=await passwordRecord(key,input.next);
      if (!valid()) fail('The workspace locked.');
      persist({...record,hello:null});
    },
    rotate() {
      const {recovery,code}=recoveryRecord(key);
      persist({recovery});
      return code;
    },
    async recover(input,valid) {
      checkPassword(input);
      const hex=String(input.code).replace(/[\s-]/g,'');
      const candidate=/^[a-f0-9]{64}$/i.test(hex) && unwrap(meta.recovery,Buffer.from(hex,'hex'),'recovery');
      if (!candidate) fail('Incorrect recovery key.');
      try {
        const record=await passwordRecord(candidate,input.next);
        if (!valid()) fail('Recovery cancelled.');
        encryptedStore(file,candidate).close();
        const {recovery,code}=recoveryRecord(candidate);
        persist({...record,recovery,hello:null});
        return code;
      } finally { candidate.fill(0); }
    },
    enrollHello(id,secret) {
      if (!id) return persist({hello:null});
      const bytes=decode(secret);
      try {
        if (!/^[\w-]{10,1400}$/.test(id) || bytes.length!==32) fail('Invalid Windows Hello credential.');
        persist({hello:{id,sealed:wrap(key,bytes,'hello')}});
      } finally { bytes.fill(0); }
    },
    hello(secret) {
      if (!meta.hello) fail('Windows Hello is not set up.');
      activate(unwrap(meta.hello.sealed,decode(secret),'hello'));
    },
    configure({idle,minimize,capture,clipboard}) {
      if (![1,2,5,10,15,30].includes(idle) || ![0,30,60,120,300].includes(clipboard)) fail('Invalid security settings.');
      const updated={idle,clipboard,minimize:minimize===true,capture:capture===true};
      store.setProtection(updated);
      options=updated;
    },
    appearance(){persist({appearance:lockAppearance(store)});},
    lock,
    close(){lock();guard.close();}
  };
}
