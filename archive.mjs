import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import { backupKey, backupLimit, decryptBackup } from './transfer.mjs';
import { localDay } from './ui/payment-report.js';

const magic=Buffer.from('WALLFLOWER02');
const groups=['tasks','patients','appointments','notes','treatment_plans','documents','billing','note_versions','bin','bin_records'];
const maxRecord=32*1024*1024;
const invalid=()=>{throw new Error('Incorrect backup passphrase or damaged backup.');};

export async function credential(passphrase) {
  const salt=randomBytes(16);
  const key=await backupKey(passphrase,salt);
  try {return {salt:salt.toString('base64'),key:key.toString('base64')};}
  finally {key.fill(0);}
}

// Every archive has a distinct key. The record counter binds order and the final
// authenticated marker distinguishes a complete backup from a truncated file.
function records(fd,header,master) {
  const key=Buffer.from(hkdfSync('sha256',master,header.subarray(28),magic,32));
  master.fill(0);
  let counter=0;
  function nonce() {
    const iv=Buffer.alloc(12);
    iv.writeBigUInt64BE(BigInt(counter++),4);
    return iv;
  }
  return {
    write(row) {
      const plain=Buffer.from(JSON.stringify(row));
      try {
        if (plain.length>maxRecord) throw new Error('A backup record is too large.');
        const cipher=createCipheriv('aes-256-gcm',key,nonce());
        cipher.setAAD(header);
        const length=Buffer.alloc(4);
        length.writeUInt32BE(plain.length);
        writeFileSync(fd,length);
        writeFileSync(fd,cipher.update(plain));
        writeFileSync(fd,cipher.final());
        writeFileSync(fd,cipher.getAuthTag());
      } finally {plain.fill(0);}
    },
    read() {
      const length=read(fd,4).readUInt32BE();
      if (!length || length>maxRecord) invalid();
      const cipher=createDecipheriv('aes-256-gcm',key,nonce());
      cipher.setAAD(header);
      const encrypted=read(fd,length);
      cipher.setAuthTag(read(fd,16));
      const plain=cipher.update(encrypted);
      try {cipher.final();return JSON.parse(plain.toString());}
      catch {invalid();}
      finally {plain.fill(0);}
    },
    clear:()=>key.fill(0)
  };
}

function read(fd,length) {
  const bytes=Buffer.allocUnsafe(length);
  for (let offset=0;offset<length;) {
    const count=readSync(fd,bytes,offset,length-offset,null);
    if (!count) invalid();
    offset+=count;
  }
  return bytes;
}

export function writeArchive(store,path,secret) {
  const fd=openSync(path,'wx',0o600);
  let stream;
  try {
    const header=Buffer.concat([magic,Buffer.from(secret.salt,'base64'),randomBytes(32)]);
    writeFileSync(fd,header);
    stream=records(fd,header,Buffer.from(secret.key,'base64'));
    const revision=store.readSnapshot(()=>{
      const revision=store.safety.get('changes');
      const data=store.backup(true,true);
      const {preferences,clientSettings,reminders,retention,library}=data;
      reminders.lastBackup=localDay();
      stream.write({preferences,clientSettings,reminders,retention,schedule:data.schedule,taskSequence:data.taskSequence,therapist:library.therapist});
      for (const group of groups) {
        stream.write(group);
        for (const row of group==='documents'?library.documents:data[group]) stream.write(row);
        stream.write(null);
      }
      stream.write('complete');
      return revision;
    });
    fsyncSync(fd);
    return revision;
  } finally {stream?.clear();closeSync(fd);}
}

export async function readArchive(path,passphrase,store,valid=()=>true,secret) {
  const fd=openSync(path,'r');
  let stream;
  try {
    const prefix=read(fd,12);
    if (!prefix.equals(magic)) {
      const size=fstatSync(fd).size;
      if (secret || size>backupLimit || prefix.toString()!=='WALLFLOWER01') invalid();
      const data=await decryptBackup(Buffer.concat([prefix,read(fd,size-12)]),passphrase);
      if (!valid()) throw new Error('Unlock the workspace again.');
      store.restore(data);
      return;
    }
    const header=Buffer.concat([prefix,read(fd,48)]);
    const master=secret ? Buffer.from(secret.key,'base64') : await backupKey(passphrase,header.subarray(12,28));
    stream=records(fd,header,master);
    if (!valid()) throw new Error('Unlock the workspace again.');
    const data=stream.read();
    function* rows(group) {
      if (stream.read()!==group) invalid();
      let row;
      while ((row=stream.read())!==null) yield row;
    }
    for (const group of groups) data[group]=rows(group);
    data.library={therapist:data.therapist,documents:data.documents};
    store.restore(data,true,()=>{
      if (stream.read()!=='complete' || readSync(fd,Buffer.alloc(1),0,1,null)) invalid();
    });
  } finally {stream?.clear();closeSync(fd);}
}
