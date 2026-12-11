import { randomBytes, scrypt, createCipheriv, createDecipheriv } from 'node:crypto';
import { promisify } from 'node:util';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const derive = promisify(scrypt);

const magic = Buffer.from('WALLFLOWER01');
export const backupLimit = 64 * 1024 * 1024;
async function key(passphrase, salt) {
  if (typeof passphrase !== 'string' || passphrase.length < 12 || passphrase.length > 256)
    throw new Error('Use a backup passphrase of 12 to 256 characters.');
  return derive(passphrase, salt, 32, { N: 65536, maxmem: 96 * 1024 * 1024 });
}
export async function encryptBackup(data, passphrase) {
  const plain = Buffer.from(JSON.stringify(data));
  if (plain.length + 56 > backupLimit) throw new Error('This backup exceeds the 64 MiB limit.');
  const salt = randomBytes(16), nonce = randomBytes(12);
  const secret = await key(passphrase, salt);
  try {
    const cipher = createCipheriv('aes-256-gcm', secret, nonce);
    cipher.setAAD(magic);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([magic, salt, nonce, cipher.getAuthTag(), encrypted]);
  } finally { plain.fill(0); secret.fill(0); }
}
export async function decryptBackup(bytes, passphrase) {
  if (bytes.length <= 56 || bytes.length > backupLimit || !bytes.subarray(0,12).equals(magic))
    throw new Error('Choose a supported Wallflower backup.');
  const secret = await key(passphrase, bytes.subarray(12,28));
  try {
    const cipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(28,40));
    cipher.setAAD(magic);
    cipher.setAuthTag(bytes.subarray(40,56));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(56)), cipher.final()]).toString());
  } catch { throw new Error('Incorrect backup passphrase or damaged backup.'); }
  finally { secret.fill(0); }
}

const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function noteMarkup(html) {
  // Rebuild only attribute-free formatting tags. Everything else becomes plain text.
  return html.split(/(<\/?(?:p|div|br|strong|b|em|i|u|mark|h3|ol|ul|li)\s*\/?>)/gi)
    .map((part, i) => i % 2 ? part : part.replaceAll('<', '&lt;').replaceAll('>', '&gt;')).join('');
}
export async function printNotes(patient, sessions) {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean).map(root => join(root,'Microsoft','Edge','Application','msedge.exe')).find(existsSync);
  if (!edge) throw new Error('Microsoft Edge is required to generate PDFs.');
  const dir = await mkdtemp(join(tmpdir(),'wallflower-print-'));
  try {

    const sections = sessions.map(s => '<section><h2>' + escape(s.title) + '</h2><p class="date">' +
      escape(s.day + ' · ' + s.start + '–' + s.end) + '</p>' + noteMarkup(s.html) + '</section>').join('');
    const html = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;"><title>Session Notes</title><style>@page{size:A4;margin:19mm}body{font:11pt/1.55 Segoe UI,sans-serif;color:#25232a;overflow-wrap:anywhere}header{border-bottom:1px solid #aaa;padding-bottom:12pt}h1,h2,h3,.date{break-after:avoid}h1,h2,p{margin:0 0 6pt}section{margin-top:18pt}mark{background:#ffe397;print-color-adjust:exact}header p{white-space:pre-wrap}</style><header><h1>' +
      escape(patient.name) + '</h1><p>Client ID · ' + escape(patient.id) + '</p><p>' + escape(patient.contact) +
      '</p><p>' + escape(patient.details) + '</p>' + ['pronouns','age','concerns'].filter(k => patient[k]).map(k => '<p>' + k[0].toUpperCase() + k.slice(1) + ' · ' + escape(patient[k]) + '</p>').join('') + '</header>' + sections;
    return await renderPdf(edge,dir,html);
  } finally { await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}); }
}

async function renderPdf(edge, profile, html) {
  const process = spawn(edge, ['--headless=new','--disable-gpu','--disable-background-networking',
    '--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],
    {stdio:'ignore',windowsHide:true});
  let startupError;
  process.on('error', error => { startupError = error; });
  const exited = new Promise(resolve => process.once('close',resolve));
  let socket;
  try {
    let port;
    for (let attempt=0; attempt<150 && !port; attempt++) {
      if (startupError) throw startupError;
      try { port = Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]); }
      catch { await delay(100); }
    }
    if (!port) throw new Error('The local PDF renderer did not start.');
    const tabs = await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(5000)})).json();
    socket = new WebSocket(tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject) => {
      const timer=setTimeout(()=>reject(new Error('PDF renderer connection timed out.')),5000);
      socket.onopen=()=>{clearTimeout(timer);resolve();};
      socket.onerror=()=>{clearTimeout(timer);reject(new Error('PDF renderer unavailable.'));};
    });
    let sequence=0;
    async function command(method,params={}) {
      const id=++sequence;
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{socket.removeEventListener('message',receive);reject(new Error('PDF rendering timed out.'));},30000);
        function receive(event) {
          const reply=JSON.parse(event.data);
          if(reply.id!==id)return;
          clearTimeout(timer);
          socket.removeEventListener('message',receive);
          if(reply.error) reject(new Error('PDF rendering failed.'));
          else resolve(reply.result);
        }
        socket.addEventListener('message',receive);
        socket.send(JSON.stringify({id,method,params}));
      });
    }
    const {frameTree}=await command('Page.getFrameTree');
    await command('Page.setDocumentContent',{frameId:frameTree.frame.id,html});
    const {data}=await command('Page.printToPDF',{preferCSSPageSize:true,printBackground:true});
    return Buffer.from(data,'base64');
  } finally {
    if(socket?.readyState===WebSocket.OPEN){
      socket.send(JSON.stringify({id:0,method:'Browser.close'}));
      socket.close();
    }
    await Promise.race([exited,delay(1000)]);
    if(process.exitCode===null)process.kill();
    await exited;
  }
}
