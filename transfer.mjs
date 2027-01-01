import { randomBytes, scrypt, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { money } from './ui/money.js';
import { promisify } from 'node:util';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fontStyles } from './typography.mjs';
import { defaultFont } from './ui/fonts.js';
import { reportLabels, statuses } from './ui/payment-report.js';

const derive = promisify(scrypt);
export { key as backupKey };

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
function noteMarkup(html, structured = false) {
  // Only emit known editor tags. Never pass arbitrary attributes or active content to Edge.
  return html.split(/(<[^<>]*>)/g).map((part, index) => {
    if (index % 2 === 0) return part.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    if (/^<\/?(?:p|div|br|strong|b|em|i|u|mark|h3|ol|ul|li)\s*\/?>$/i.test(part)) return part;
    if (structured) {
      if (part === '<h4 class="completed-sessions">') return '<h4>';
      if (part === '<div class="ipm-model">' || part === '<table class="ipm-grid">' || part === '<p class="plan-question">') return part;
      if (/^<\/?(?:h2|h4|table|tbody|tr|td)>$/.test(part)) return part;
      if (/^<td colspan="(?:[2-9]|1[0-2])">$/.test(part)) return part;
      if (part === '<label contenteditable="false">') return '<span class="option">';
      if (part === '</label>') return '</span>';
      if (part === '<input type="checkbox">') return '<span class="box"></span>';
      if (part === '<input type="checkbox" checked="">') return '<span class="box checked"></span>';
    }
    return escape(part);
  }).join('');
}

const printStyles = `
  @page { size: A4; margin: 19mm; }
  body { font: 11pt/1.55 var(--body-font); color: #25232a; overflow-wrap: anywhere; margin: 0; }
  h1, h2, h3, h4 { font-family: var(--heading-font); font-weight: 600; }
  header { border-bottom: 1px solid #aaa; padding-bottom: 12pt; }
  h1, h2, h3, h4, .date { break-after: avoid; }
  h1, h2, p { margin: 0 0 6pt; }
  section { margin-top: 18pt; }
  mark { background: #ffe397; print-color-adjust: exact; }
  header p { white-space: pre-wrap; }
`;

const planStyles = `
  @page { margin: 16mm; }
  body { font-size: 10.5pt; line-height: 1.4; print-color-adjust: exact; orphans: 2; widows: 2; }
  header { border-bottom: 1pt solid #92959b; padding-bottom: 8pt; margin-bottom: 12pt; }
  header h1 { font-size: 18pt; }
  header p { margin: 3pt 0; }
  .export-date { float: right; font-size: 9pt; color: #50545b; margin-top: 6pt; }
  h2 { margin: 16pt 0 6pt; font-size: 14pt; }
  h3 { margin: 12pt 0 6pt; font-size: 12pt; }
  h4 { margin: 10pt 0 6pt; font-size: 10.5pt; }
  :is(h2,h3,h4) + :is(h3,h4) { margin-top: 8pt; }
  p.blank-line { margin: 0; line-height: 8pt; }
  p.blank-line:has(+ :is(table,.plan-group,h4)) { break-after: avoid; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font: inherit; margin: 6pt 0 10pt; }
  td { border: .6pt solid #a1a5ad; padding: 5pt 6pt; vertical-align: top; box-sizing: border-box; }
  td > :last-child { margin-bottom: 0; }
  tr { break-inside: avoid; }
  td:first-child:nth-last-child(2) { width: 30%; font-weight: 500; }
  tr:has(> td:nth-child(3)):first-child, table:has(> tbody > tr:only-child > td:only-child) {
    background: #eef0f2; font-weight: 600;
  }
  table, .plan-group { break-inside: avoid; }
  .plan-group { display: flow-root; margin: 8pt 0; }
  .plan-group table { margin-block: 0; }
  .plan-group td { padding-block: 4pt; }
  tr:first-child:not(:last-child), p:has(+ table), p:has(+ .blank-line) { break-after: avoid; }
  tr:last-child { break-before: avoid; }
  table:has(> tbody > tr:only-child > td:only-child) { break-after: avoid; margin-bottom: -.6pt; }
  table:has(> tbody > tr:only-child > td:only-child) + table { margin-top: 0; }
  table:has(tr:first-child > td:nth-child(3)) td { padding: 4pt; }
  tr:first-child > td:first-child:nth-last-child(6) { width: 12%; }
  tr:first-child > td:nth-child(3):nth-last-child(4) { width: 7%; }
  .ipm-model { break-inside: avoid; }
  .ipm-model p { break-before: auto; break-after: avoid; }
  table.ipm-grid tr:first-child { background: transparent; font-weight: normal; }
  table.ipm-grid tr:nth-child(2):last-child td,
  table.ipm-grid:has(tr:nth-child(5)) tr:nth-child(2) td { height: 28pt; }
  p.plan-question { margin: 10pt 0 5pt; break-after: avoid; }
  p.plan-question + p.blank-line { min-height: 14pt; }
  p.plan-question + p:has(+ .plan-question) { break-after: avoid; }
  .option { display: inline-block; margin: 1pt 7pt 1pt 0; max-width: 100%; }
  .box { display: inline-block; position: relative; width: 8pt; height: 8pt; border: 1pt solid #433b50; vertical-align: -1pt; }
  .checked::after {
    content: ""; position: absolute; left: 2pt; top: 0; width: 3pt; height: 5.5pt;
    border: solid #20182c; border-width: 0 1.6pt 1.6pt 0; transform: rotate(45deg);
  }
`;

export function printTreatmentPlan(client, html, date, font = defaultFont) {
  const fields = [
    ['Name', client.name], ['Client ID', client.id], ['Age', client.age],
    ['Pronouns', client.pronouns], ['Contact', client.contact],
    ['Concerns', client.concerns], ['Client details', client.details]
  ];
  const profile = fields.filter(([, value]) => value !== '' && value != null)
    .map(([label, value]) => '<p><strong>' + label + '</strong> · ' + escape(value) + '</p>').join('');
  const header = '<header><span class="export-date">Exported ' + escape(date) +
    '</span><h1>Treatment Plan</h1>' + profile + '</header>';
  return printDocument('Treatment Plan', header + treatmentPlanMarkup(html), font, planStyles);
}

// Group the separate MSE title and response tables only in the sanitized print copy.
export function treatmentPlanMarkup(html) {
  return noteMarkup(html, true)
    .replaceAll('<p><br></p>', '<p class="blank-line"><br></p>')
    .replace(/<table><tbody>\s*<tr><td>[^<]+<\/td><\/tr>\s*<\/tbody><\/table>\s*<table>[\s\S]*?<\/table>/g,
      '<div class="plan-group">$&</div>');
}

export function receipt(store,id,index) {
  const data=store.snapshot();
  if (data.clientSettings.privacy==='on') throw new Error('Turn off privacy mode to create receipts.');
  const session=data.appointments.find(s=>s.id===id);
  const p=session?.bill?.payments[index];
  if (!Number.isInteger(index)||!p||p.refund||new Date(p.day+'T00:00')>new Date()) throw new Error('Choose a received payment.');
  const owner=store.library.therapist(),client=data.patients.find(c=>c.id===session.patient_id);
  const number='WF-'+createHash('sha256').update(JSON.stringify([id,index,p,session.bill.currency])).digest('hex').slice(0,14).toUpperCase();
  const lines=[owner.name,owner.credentials,owner.organization,owner.registration,owner.email,owner.phone,owner.website];
  const html='<h1>Payment receipt</h1><p>'+number+'</p><h2>'+escape(owner.name)+'</h2><p>'+
    lines.slice(1).filter(Boolean).map(escape).join('<br>')+'</p><hr><p>Received from '+escape(client.name)+
    '</p><p>Payment date · '+escape(p.day)+'</p><p>Method · '+escape(p.method||'Unspecified')+
    '</p><h2>Amount received · '+escape(money(p.amount,session.bill.currency))+'</h2>';
  return {html,number};
}

export function printNotes(patient, sessions, font = defaultFont) {
  const sections = sessions.map(s => '<section><h2>' + escape(s.title) + '</h2><p class="date">' +
    escape(s.day + ' · ' + s.start + '–' + s.end) + '</p>' + noteMarkup(s.html) + '</section>').join('');
  const header = '<header><h1>' + escape(patient.name) + '</h1><p>Client ID · ' + escape(patient.id) +
    '</p><p>' + escape(patient.contact) + '</p><p>' + escape(patient.details) + '</p>' +
    ['pronouns','age','concerns'].filter(k => patient[k]).map(k =>
      '<p>' + k[0].toUpperCase() + k.slice(1) + ' · ' + escape(patient[k]) + '</p>').join('') + '</header>';
  return printDocument('Session Notes', header + sections, font);
}

export function printPayments(r, font = defaultFont) {
  const { cash, range, prior, receiptsDelta, sessionsDelta, average } = reportLabels(r);
  const table = (columns,rows) => `<table><thead><tr>${columns.map(c=>'<th>'+escape(c)+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(row=>'<tr>'+row.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')}</tbody></table>`;
  const body = `<header><h1>Monthly payment statement</h1><strong>${range} · ${r.currency}</strong></header>
    ${table(['Received','Outstanding','Sessions taken','Session fees'],[
      [cash(r.received),cash(r.outstanding),r.sessions,cash(r.fees)]])}
    <p>Receipts ${receiptsDelta} · Sessions ${sessionsDelta} · ${prior}</p>
    <p>${statuses(r)}</p><p>Average fee per session ${average} · Average weekly receipts ${cash(r.averageWeek)}</p>
    ${r.missing ? '<p>Sessions with missing fees are excluded from balances and average fees.</p>' : ''}
    <h2>Weekly summary</h2>
    ${table(['Week','Sessions','Fees','Still due','Payments','Received'],
      r.weeks.map(w=>[w.label,w.sessions,cash(w.fees),cash(w.due),w.payments,cash(w.received)]))}
    <h2>Payment methods</h2>
    ${table(['Payment method','Received'],[...Array.from(r.methods,([method,value])=>[method,cash(value)]),
      ['Total ('+r.payments+')',cash(r.received)]])}
    <h2>Outstanding balances</h2>
    ${table(['Opening balance','Earlier sessions still due','This month still due','Total due'],
      [[cash(r.opening),cash(r.earlier),cash(r.due),cash(r.outstanding)]])}
    ${r.advance ? '<p>Prior advances applied to this month’s sessions · '+cash(r.advance)+'</p>' : ''}
    ${r.otherReceipts ? '<p>Receipts for upcoming or removed sessions · '+cash(r.otherReceipts)+'</p>' : ''}
    <p>Receipts follow payment dates. Fees count when sessions end. Balances reflect the end of the reporting period.</p>`;
  return printDocument('Monthly payment statement',body,font,`
    @page { margin: 15mm; }
    body { font-size: 10pt; line-height: 1.35; }
    header { border-color: #76698b; padding-bottom: 7pt; }
    h1 { font-size: 19pt; } h2 { font-size: 13pt; color: #544966; margin: 13pt 0 0; }
    table { width: 100%; border-collapse: collapse; margin: 6pt 0 9pt; }
    td,th { text-align: right; padding: 4pt; border-bottom: 1px solid #ccc; }
    td:first-child,th:first-child { text-align: left; }
    th { background: #efedf4; print-color-adjust: exact; }
    tr { break-inside: avoid; }
  `);
}

export function printTemplate(title, html, font=defaultFont) {
  return printDocument(title,html,font,`
    @page { size: A4; margin: 18mm; }
    body { font-size: 11pt; line-height: 1.5; overflow-wrap: anywhere; }
    body:has(table) { font-size: 10.5pt; line-height: 1.45; }
    h1 { font-size: 20pt; border-bottom: 1pt solid #75668b; padding-bottom: 8pt; }
    h2 { font-size: 13pt; color: #544966; margin-bottom: 4pt; }
    div, li { white-space: pre-wrap; orphans: 2; widows: 2; }
    li { margin-left: 16pt; }
    .space { height: 9pt; }
    div:has(+ .space + table), .space:has(+ table) { break-after: avoid; }
    table { break-inside: avoid; break-before: avoid; width: 100%; table-layout: fixed; border-collapse: collapse; }
    td { border: .7pt solid #97929e; padding: 9pt; height: 20pt; }
    tr:nth-child(2) td { height: 38pt; }
  `);
}

async function printDocument(title, body, font, styles = '') {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean).map(root => join(root,'Microsoft','Edge','Application','msedge.exe')).find(existsSync);
  if (!edge) throw new Error('Microsoft Edge is required to generate PDFs.');
  const dir = await mkdtemp(join(tmpdir(),'wallflower-print-'));
  try {
    const html = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" ' +
      'content="default-src &#39;none&#39;; font-src data:; style-src &#39;unsafe-inline&#39;"><title>' + title +
      '</title><style>' + fontStyles(font) + printStyles + styles + '</style><body>' + body + '</body>';
    return await renderPdf(edge, dir, html);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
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
    await command('Runtime.evaluate',{expression:'document.body.offsetHeight; document.fonts.ready',awaitPromise:true});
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
