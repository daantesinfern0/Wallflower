import { randomBytes } from 'node:crypto';
import { workerData, parentPort } from 'node:worker_threads';
import { encryptedStore } from './vault.mjs';
import { readArchive, writeArchive } from './archive.mjs';

const {reader,path,secret,passphrase,scratch}=workerData;
let source,check,revision;
const scratchKey=randomBytes(32);
try {
  if (reader) {
    source=encryptedStore(reader.file,reader.key);
    try {
      if (workerData.checkOnly) source.checkIntegrity();
      else revision=writeArchive(source,path,secret);
    }
    finally {source.close();reader.key.fill(0);}
  }
  if (!workerData.checkOnly) {
    check=encryptedStore(scratch,scratchKey,true);
    await readArchive(path,passphrase,check,()=>true,secret);
    check.checkIntegrity();
    check.close();
    check=null;
  }
  parentPort.postMessage({revision});
} catch {
  parentPort.postMessage({failed:true});
} finally {
  reader?.key.fill(0);
  check?.close();
  scratchKey.fill(0);
}
