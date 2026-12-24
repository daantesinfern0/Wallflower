import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openVault } from './vault.mjs';
import { backupService } from './backups.mjs';
import { receipt } from './transfer.mjs';
import { iconFiles } from './ui/icons.js';
import { fileURLToPath } from 'node:url';
import { workspaceAccess } from './access.mjs';
import { fontAssets, fontStyles } from './typography.mjs';
import { backupLimit, decryptBackup, encryptBackup, printNotes, printTreatmentPlan, printPayments, printTemplate } from './transfer.mjs';
import { localDay, paymentReport } from './ui/payment-report.js';
import { startDesktopAlerts } from './desktop-alerts.mjs';

const dataDir = process.env.WALLFLOWER_DATA_DIR || join(process.env.LOCALAPPDATA || homedir(), 'Wallflower');
mkdirSync(dataDir, { recursive: true });
const vault = openVault(join(dataDir, 'wallflower.sqlite'));
const desktop = !process.argv.includes('--no-launch');
let shell, alerts;
const backups=backupService(vault,dataDir);
const pickers=new Map();
function choose(kind) {
  if (!shell?.connected) throw new Error('Use the desktop app for this operation.');
  const picker=randomUUID();
  return new Promise(resolve=>{
    pickers.set(picker,resolve);
    shell.send({picker,kind});
  });
}
function maintain() {
  backups.tick().catch(()=>{ /* A failed scheduled backup is reported in workspace health. */ });
}
setInterval(maintain,60000).unref();
const configureWindow=()=>shell?.connected && shell.send({options:vault.options});
const base = '/' + randomBytes(24).toString('hex');
const access = workspaceAccess(vault, base,()=>{
  backups.stop();
  for (const cancel of pickers.values()) cancel();
  pickers.clear();
  alerts?.stop();
  alerts=undefined;
  configureWindow();
});
const assets = new Map([
  ['', ['index.html', 'text/html; charset=utf-8']],
  ['style.css', ['style.css', 'text/css; charset=utf-8']],
  ['ui.js', ['ui.js', 'text/javascript; charset=utf-8']],
  ['workspace.js',['workspace.js','text/javascript; charset=utf-8']],
  ['workspace.css',['workspace.css','text/css; charset=utf-8']],
  ['icons.js', ['icons.js', 'text/javascript; charset=utf-8']],
  ['safety.js', ['safety.js', 'text/javascript; charset=utf-8']],
  ['schedule.js',['schedule.js','text/javascript; charset=utf-8']],
  ['motion.js',['motion.js','text/javascript; charset=utf-8']],
  ['motion.css',['motion.css','text/css; charset=utf-8']],
  ['planner.js',['planner.js','text/javascript; charset=utf-8']],
  ['planner.css',['planner.css','text/css; charset=utf-8']],
  ['professional.js',['professional.js','text/javascript; charset=utf-8']],
  ['professional.css',['professional.css','text/css; charset=utf-8']],
  ['preferences.js', ['preferences.js','text/javascript; charset=utf-8']],
  ['studio.js', ['studio.js','text/javascript; charset=utf-8']],
  ['desk.js', ['desk.js','text/javascript; charset=utf-8']],
  ['finder.js', ['finder.js','text/javascript; charset=utf-8']],
  ['studio.css', ['studio.css','text/css; charset=utf-8']],
  ['fonts.js', ['fonts.js', 'text/javascript; charset=utf-8']],
  ['clients.js', ['clients.js', 'text/javascript; charset=utf-8']],
  ['practice.js', ['practice.js', 'text/javascript; charset=utf-8']],
  ['practice.css', ['practice.css', 'text/css; charset=utf-8']],
  ['security.js', ['security.js', 'text/javascript; charset=utf-8']],
  ['security.css', ['security.css', 'text/css; charset=utf-8']],
  ['payments.js', ['payments.js', 'text/javascript; charset=utf-8']],
  ['payment-report.js', ['payment-report.js', 'text/javascript; charset=utf-8']],
  ['payments.css', ['payments.css', 'text/css; charset=utf-8']],
  ['money.js', ['money.js', 'text/javascript; charset=utf-8']],
  ['tasks.js', ['tasks.js', 'text/javascript; charset=utf-8']],
  ['notifications.js', ['notifications.js', 'text/javascript; charset=utf-8']],
  ['notifications.css', ['notifications.css', 'text/css; charset=utf-8']],
  ['treatment-plan.js', ['treatment-plan.js', 'text/javascript; charset=utf-8']],
  ['editor.js', ['editor.js', 'text/javascript; charset=utf-8']]
].map(([route, [file, type]]) => [route, [readFileSync(new URL('./ui/' + file, import.meta.url)), type]]));
assets.set('fonts.css', [fontStyles(), 'text/css; charset=utf-8']);
for (const file of ['pink.svg','warm.png','honey-vellum.png','lagoon.png','monochrome.png','app.png','navigation.svg']) {
  const path = 'branding/' + file;
  assets.set(path, [readFileSync(new URL('./'+path,import.meta.url)), file.endsWith('.svg') ? 'image/svg+xml' : 'image/png']);
}
const iconRules = [];
for (const [name,file] of Object.entries(iconFiles)) {
  const path = 'icons/'+name+'.png';
  assets.set(path, [readFileSync(new URL('./icons/'+file,import.meta.url)), 'image/png']);
  iconRules.push('.icon-'+name+' { mask-image: url("'+path+'"); }');
}
assets.set('icons.css',[iconRules.join('\n'),'text/css; charset=utf-8']);
for (const file of ['pdf.mjs','pdf.worker.mjs'])
  assets.set(file,[readFileSync(new URL('./node_modules/pdfjs-dist/build/'+file,import.meta.url)),'text/javascript; charset=utf-8']);
for (const [path, { bytes }] of fontAssets) assets.set(path, [bytes, 'font/ttf']);

function field(value, limit, required = false) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    throw new Error('Please check the required fields and their lengths.');
  }
  return value;
}

function clientFilename(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100);
}

function appointmentDay(day) {
  const parsedDay = new Date(day + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+parsedDay) || parsedDay.toISOString().slice(0, 10) !== day) {
    throw new Error('Enter a valid appointment date.');
  }
  return day;
}

function appointment(data) {
  const { id, patient, day, start, end } = data;
  if (id != null && (!Number.isSafeInteger(id) || id < 1)) throw new Error('Invalid appointment.');
  appointmentDay(day);
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!time.test(start) || !time.test(end) || start >= end) throw new Error('Choose an end time after the start time.');
  return {
    id, day, start, end,
    title: field(data.title, 100, true).trim(),
    summary: field(data.summary, 600),
    session_type: field(data.session_type ?? '', 80).trim(),
    mode: field(data.mode ?? '', 50).trim(),
    terms: data.terms,
    patient: profile(patient)
  };
}

function profile(patient, editing = false) {
  const age = field(patient.age ?? '', 3);
  if (age && (!/^\d+$/.test(age) || Number(age) > 130)) throw new Error('Enter an age between 0 and 130.');
  const photo = field(patient.photo, 1_200_000);
  if (photo && !/^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+={0,2}$/i.test(photo)) {
    throw new Error('Choose a PNG, JPEG, WebP or GIF photo.');
  }
  return {
    id: editing || patient.id ? field(patient.id, 88, true) : undefined,
    newId: editing ? field(patient.newId, 88, true).trim() :
      field(patient.newId?.trim() || 'WF-' + randomUUID().slice(0, 8).toUpperCase(), 88),
    name: field(patient.name, 100, true).trim(),
    pronouns: field(patient.pronouns ?? '', 80).trim(),
    age: age ? String(Number(age)) : '',
    concerns: field(patient.concerns ?? '', 2000),
    contact: field(patient.contact, 160),
    details: field(patient.details, 500),
    source: field(patient.source ?? '', 100).trim(),
    archived: patient.archived === true,
    care:patient.care,
    photo
  };
}

async function readBody(request, limit = 2_000_000) {
  if (request.headers['content-type'] !== 'application/json') throw new Error('Expected JSON.');
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('This entry is too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  const send = (status, value) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(value));
  };
  const host=(desktop?'localhost':'127.0.0.1')+':'+server.address().port;
  if (request.headers.host !== host || !request.url?.startsWith(base + '/') ||
      (request.headers.origin && request.headers.origin!=='http://'+host)) {
    send(404, { error: 'Page unavailable.' });
    return;
  }
  const path = request.url.slice(base.length + 1);
  const method = request.method;
  const locked = () => send(401, { error: 'The workspace is locked.' });
  const protectedBody = async (handle,limit) => {
    const before=access.getSession(request);
    const body = await readBody(request,limit);
    const active = access.getSession(request);
    if (!active || active!==before) return locked();
    return handle(body, active);
  };
  try {
    if (method === 'GET' && assets.has(path)) {
      const [content, type] = assets.get(path);
      response.writeHead(200, { 'Content-Type': type });
      response.end(content);
      return;
    }
    if (method === 'GET' && path === 'api/security') {
      return send(200, { ...access.status(request),desktop });
    }
    if (method === 'POST' && ['api/setup','api/unlock','api/recover','api/hello'].includes(path)) {
      const status=await access.enter(path.slice(4),await readBody(request,32000),response);
      if (status.unlocked) {
        maintain();
        alerts=startDesktopAlerts(vault.store.reminders);
        alerts.start();
        configureWindow();
      }
      return send(200,status);
    }
    if (method === 'POST' && path === 'api/lock') {
      if (access.getSession(request)) vault.store.safety.set('resume',null);
      access.lock(request, response);
      return send(200, {});
    }
    if (!access.getSession(request)) return locked();
    const store=vault.store;
    if(method==='GET' && path==='api/storage')return send(200,store.storage());
    if(method==='POST' && path==='api/welcome')return await protectedBody(body=>{
      store.advanceWelcome(body);
      if(body.step===4 && body.values)vault.appearance();
      send(200,{});
    },4096);
    if (path==='api/safety' && method==='GET') return send(200,{...backups.status(),desktop,resume:store.safety.get('resume'),
      welcome:store.safety.get('welcome'),drive:store.driveSpace()});
    if (path==='api/integrity' && method==='POST') return await protectedBody(async(_,active)=>{
      await backups.perform('integrity');
      if (access.getSession(request)!==active) return locked();
      send(200,{});
    });
    if (path==='api/safety' && method==='PUT') return await protectedBody(body=>{
      if (body.dismiss) store.safety.set('resume',null);
      else store.safety.configure(body.days);
      send(200,{});
    });
    if (path==='api/bin' && method==='GET') return send(200,store.safety.list());
    if (path==='api/bin' && method==='POST') return await protectedBody(body=>{
      store.safety.recycle(field(body.id,36,true),body.permanent===true);
      send(200,{});
    });
    if (path==='api/versions' && method==='POST') return await protectedBody(body=>send(200,store.safety.history(body)??null));
    if (desktop && method==='POST' && ['backup','restore','verify','schedule','run-backup','stop-backups'].includes(path.slice(4)) && path.startsWith('api/')) {
      return await protectedBody(async(body,active)=>{
        if (!await access.authorizeTransfer(request,body.password)) return locked();
        const result=await backups.perform(path.slice(4),body,choose,()=>access.getSession(request)===active);
        if (access.getSession(request)!==active) return locked();
        send(200,result??{});
      },4096);
    }
    if (method==='PUT' && path==='api/protection') return await protectedBody((body,active)=>{
      vault.configure(body);
      access.activity(active,0);
      configureWindow();
      send(200,access.status(request));
    });
    if (method==='PUT' && ['api/password','api/rotate','api/hello'].includes(path)) {
      return await protectedBody(async body=>{
        const result=await access.manage(request,response,path.slice(4),body);
        return result ? send(200,result) : locked();
      });
    }
    const clientFor = body => {
      const client = store.getClientProfile(field(body.clientId,88,true));
      if (!client) throw new Error('Choose a client first.');
      return client;
    };
    if (path === 'api/therapist') {
      if (method === 'GET') return send(200,store.library.therapist());
      if (method === 'PUT') return await protectedBody(({profile})=>{
        store.library.saveProfile(profile);
        send(200,{});
      });
    }
    if (method === 'POST' && path === 'api/templates') return await protectedBody(body=>{
      if (!['read','save','reset'].includes(body.action)) throw new Error('Invalid template action.');
      send(200,store.library.document(clientFor(body),body.kind,body.action,body.source));
    });
    if (method==='PUT' && path==='api/schedule') return await protectedBody(body=>send(200,store.pro.configure(body)));
    if (method==='POST' && path==='api/session') return await protectedBody(body=>send(200,store.pro.record(store,body)));
    if (method==='PUT' && path==='api/clients/pin') return await protectedBody(body=>{
      const {id}=clientFor(body);
      if(typeof body.pinned!=='boolean')throw new Error('Invalid pin setting.');
      store.library.care(id,{...store.library.care(id),pinned:body.pinned});
      send(200,{pinned:body.pinned});
    });
    if (method==='POST' && path==='api/preparation') return await protectedBody(body=>{
      const id=clientFor(body).id;
      const links=new Set(store.library.care(id).links);
      const resources=[...store.library.list(id),...store.library.list(null).filter(r=>links.has(r.id))].map(({title})=>({title}));
      send(200,{notes:store.pro.notes(id),plan:store.getPlan(id),tasks:store.pro.followups(id),resources});
    });
    if (method==='POST' && path==='api/resources') return await protectedBody(body=>{
      const client=body.shared===true && body.clientId===null && body.action!=='link'?null:clientFor(body).id;
      const owner=body.shared?null:client;
      if (body.action==='link') {
        store.pro.link(client,body.id,body.linked);
        return send(200,{});
      }
      if (body.action==='preview') {
        const {bytes,filename}=store.library.download(owner,body.id);
        if (!/\.(png|jpe?g|webp|gif|pdf)$/i.test(filename)) throw new Error('Preview is unavailable for this format.');
        response.writeHead(200,{'Content-Type':'application/octet-stream'});
        return response.end(bytes);
      }
      const list=body.action==='remove'?store.safety.removeResource(owner,body.id):store.library.resources(owner,body);
      const links=client===null?[]:store.library.care(client).links??[];
      const shared=(body.shared?list:store.library.list(null)).map(row=>({...row,shared:true,linked:links.includes(row.id)}));
      send(200,body.shared?shared:[...list,...shared.filter(r=>r.linked)]);
    },15_000_000);
    if (method === 'POST' && ['api/receipt-pdf','api/session-pdf','api/history-pdf','api/plan-pdf','api/payments-pdf','api/backup','api/restore','api/template-pdf','api/resource-download'].includes(path)) {
      const active = access.getSession(request);
      let limit = 4096;
      if (path === 'api/restore') limit = Math.ceil(backupLimit * 4 / 3) + 8192;
      if (path === 'api/plan-pdf') limit = 2_000_000;
      const body = await readBody(request, limit);
      if (access.getSession(request)!==active) return locked();
      if (!await access.authorizeTransfer(request, body.password)) return locked();
      let bytes, filename;
      if (path === 'api/restore') {
        if (body.replace !== true || typeof body.file !== 'string') throw new Error('Confirm workspace replacement.');
        const data = await decryptBackup(Buffer.from(body.file,'base64'),body.passphrase);
        if (access.getSession(request) !== active) return locked();
        store.restore(data);
        vault.appearance();
        return send(200,{});
      }
      if (path === 'api/backup') {
        if (store.library.fileBytes() > backupLimit) throw new Error('Attachments alone exceed the 64 MiB backup limit. No backup was created.');
        const backup=store.backup();
        backup.reminders.lastBackup=localDay();
        bytes = await encryptBackup(backup,body.passphrase);
        filename = 'Wallflower Backup (' + new Date().toLocaleDateString('en-CA') + ').wallflower';
      } else if (path==='api/receipt-pdf') {
        const {html,number}=receipt(store,body.id,body.index);
        bytes=await printTemplate('Payment receipt',html,store.getAppearance().font);
        filename=number+' Receipt.pdf';
      } else if (path === 'api/template-pdf') {
        const client = clientFor(body);
        const doc = store.library.document(client,body.kind,'print');
        const title = body.kind === 'email' ? 'Welcome Email' : 'Client Consent Form';
        bytes = await printTemplate(title,doc.html,store.getAppearance().font);
        filename = clientFilename(client.name)+' '+title+'.pdf';
      } else if (path === 'api/resource-download') {
        ({bytes,filename} = store.library.download(body.shared?null:clientFor(body).id,field(body.id,36,true)));
      } else if (path === 'api/payments-pdf') {
        const report = paymentReport(store.paymentData(),body.month,body.currency);
        bytes = await printPayments(report,store.getAppearance().font);
        filename = 'Wallflower Payments (' + report.month + ' ' + report.currency + ').pdf';
      } else if (path === 'api/plan-pdf') {
        const client = store.getClientProfile(field(body.clientId, 88, true));
        if (!client) throw new Error('Choose a client first.');
        const date = new Date().toLocaleDateString('en-CA');
        bytes = await printTreatmentPlan(client, field(body.html, 500_000), date, store.getAppearance().font);
        filename = clientFilename(client.name) + ' (' + date + ') Treatment Plan.pdf';
      } else {
        const {patient,sessions} = store.exportNotes(body.id,path === 'api/history-pdf');
        bytes = await printNotes(patient,sessions,store.getAppearance().font);
        const first = sessions[0].day, last = sessions.at(-1).day;
        const name = clientFilename(patient.name);
        filename = name+' ('+first+(last !== first ? ' to '+last : '')+') Session Notes.pdf';
      }
      if (access.getSession(request) !== active) return locked();
      if (path==='api/backup') store.reminders.backedUp();
      response.writeHead(200,{'Content-Type':path.endsWith('pdf')?'application/pdf':'application/octet-stream',
        'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(filename)});
      return response.end(bytes);
    }
    if (method === 'POST' && path === 'api/activity') {
      return await protectedBody(({ ageMs }, active) => {
        access.activity(active, ageMs);
        send(200, {});
      });
    }
    if (method==='POST' && path==='api/search') return await protectedBody(body=>send(200,store.search(body)));
    if (method === 'GET' && path === 'api/state') {
      store.carryForwardTasks();
      return send(200, store.snapshot());
    }
    if (path==='api/reminders') {
      const result=()=>send(200,{...store.reminders.get(),desktopError:alerts.error()});
      if (method==='GET') return result();
      if (method==='PUT' || method==='PATCH') return await protectedBody(body=>{
        if (method==='PUT') store.reminders.configure(body);
        else store.reminders.act(body);
        result();
      });
    }
    if (method==='GET' && /^api\/tasks\/history\/(daily|weekly)$/.test(path))
      return send(200,store.pro.completed(path.split('/').at(-1)));
    const deadline=/^api\/tasks\/(\d+)\/deadline$/.exec(path);
    if (deadline && method==='PUT') return await protectedBody(body=>send(200,store.pro.options(Number(deadline[1]),body)));
    const taskAction=/^api\/tasks\/(\d+)\/(move|mark)$/.exec(path);
    if(taskAction && method==='PUT')return await protectedBody(body=>{
      const id=Number(taskAction[1]);
      if(!Number.isSafeInteger(id)||id<1)throw new Error('Invalid task.');
      send(200,taskAction[2]==='move'?store.transferTask(id,body):store.markTask(id,body.mark));
    });
    const calendarTasks = /^api\/tasks\/completed\/(\d{4}-\d{2}-\d{2})$/.exec(path);
    if (method === 'GET' && calendarTasks) return send(200, store.completedTasks(calendarTasks[1]));
    const taskList = /^api\/tasks\/(daily|weekly)\/(\d{4}-\d{2}-\d{2})$/.exec(path);
    if (taskList) {
      const [, period, day] = taskList;
      if (method === 'GET') {
        store.carryForwardTasks();
        return send(200, store.pro.decorate(store.listTasks(period,day)));
      }
      if (method === 'POST') return await protectedBody(({ text }) => send(200, store.addTask(period, day, text)));
      if (method === 'PUT') return await protectedBody(({ ids, incomingId }) => {
        const moved=store.reorderTasks(period, day, ids, incomingId);
        send(200, moved?store.pro.decorate([moved])[0]:{});
      });
    }
    const task = /^api\/tasks\/(\d+)$/.exec(path);
    if (task) {
      const id = Number(task[1]);
      if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid task.');
      if (method==='POST') return await protectedBody(()=>{store.pro.undo(id);send(200,{});});
      if (method === 'PATCH') return await protectedBody(({ completedOn }) => send(200, store.reopenTask(id, completedOn)));
      if (method === 'PUT') return await protectedBody(({ text, done }) => send(200, store.updateTask(id, text, done)));
      if (method === 'DELETE') {
        store.pro.removeTask(id);
        return send(200, {});
      }
    }
    if (method === 'POST' && path === 'api/clients') {
      return await protectedBody(body => send(200, { id: store.createClient(profile(body)) }));
    }
    if (method === 'DELETE' && path === 'api/clients') {
      return await protectedBody(({ id, updated }) => {
        store.deleteClient(field(id,88,true), field(updated,64),true);
        send(200, {});
      });
    }
    if (method === 'PUT' && path === 'api/clients') {
      return await protectedBody(body => {
        const client = profile(body, true);
        store.saveClient(client);
        send(200, { id: client.newId });
      });
    }
    if (method === 'PUT' && path === 'api/client-settings') {
      return await protectedBody(body => {
        store.saveClientSettings(body);
        send(200, {});
      });
    }
    const billing = /^api\/billing\/(\d+)$/.exec(path);
    if (method === 'PUT' && billing) {
      return await protectedBody(body => send(200,store.saveBill(Number(billing[1]),body)));
    }
    if (method === 'POST' && path === 'api/appointments') {
      return await protectedBody(body => send(200, { id: store.pro.book(store,appointment(body),body) }));
    }
    const selectedAppointment = /^api\/appointments\/(\d+)$/.exec(path);
    if (method === 'PATCH' && selectedAppointment) {
      return await protectedBody(({ day, start, end }) => {
        store.pro.move(store,Number(selectedAppointment[1]), appointmentDay(day),start,end);
        send(200, {});
      });
    }
    if (method === 'DELETE' && selectedAppointment) {
      store.cancelAppointment(Number(selectedAppointment[1]),true);
      return send(200, {});
    }
    const note = /^api\/notes\/(\d+)$/.exec(path);
    if (path.startsWith('api/treatment-plan?')) {
      const clientId = field(new URLSearchParams(path.slice(path.indexOf('?') + 1)).get('client'), 88, true);
      if (method === 'GET') return send(200, store.getPlan(clientId));
      if (method === 'PUT') return await protectedBody(({ html,checkpoint }) => send(200, store.savePlan(clientId, field(html, 500_000),checkpoint)));
    }
    if (note) {
      const id = Number(note[1]);
      if (method === 'GET') return send(200, store.getNote(id));
      if (method === 'PUT') {
        return await protectedBody(({ html, preview,checkpoint }) =>
          send(200, store.saveNote(id, field(html, 500_000), field(preview, 240),checkpoint)));
      }
    }
    if (method === 'PUT' && path === 'api/preferences') {
      return await protectedBody(({ theme, accent, calendarTasks, font, workspace }) => {
        if (calendarTasks !== undefined && !['on', 'off'].includes(calendarTasks)) throw new Error('Invalid calendar setting.');
        store.savePreferences(theme, accent, calendarTasks, font, workspace);
        vault.appearance();
        send(200, {});
      });
    }
    send(404, { error: 'Page unavailable.' });
  } catch (error) {
    const databaseError = /^(ERR_)?SQLITE/.test(error.code);
    const message = databaseError
      ? (String(error.message).includes('patients.id') ? 'That client ID is already in use.' : 'The local database could not save this change.')
      : error.code || error instanceof SyntaxError || error instanceof TypeError ? 'This operation could not be completed. Check your input and local storage.' : error.message;
    send(400, { error: message });
  }
});

server.listen(0,'127.0.0.1',async()=>{
  const url='http://'+(desktop?'localhost':'127.0.0.1')+':'+server.address().port+base+'/';
  if (!desktop) return console.log(url);
  const executable=join(fileURLToPath(new URL('.',import.meta.url)),'node_modules','electron','dist','electron.exe');
  if (!existsSync(executable)) {
    console.error('Install the desktop runtime first using node node_modules/electron/install.js');
    return stop();
  }
  shell=spawn(executable,[fileURLToPath(new URL('./desktop.cjs',import.meta.url))],{
    stdio:['ignore','ignore','ignore','ipc']
  });
  shell.on('message',message=>{
    if (message.picker) {
      pickers.get(message.picker)?.(message.path);
      pickers.delete(message.picker);
    }
    if (message==='closed') vault.store?.safety.set('resume',null);
    if (message==='ready') shell.send({url,options:vault.options});
    if (message==='lock') {
      access.forceLock();
      if (shell.connected) shell.send({locked:true});
    }
  });
  shell.once('error',stop);
  shell.once('exit',stop);
});

let stopping=false;
function stop() {
  if (stopping) return;
  stopping=true;
  access.forceLock();
  if (shell?.connected) shell.send({quit:true});
  server.close(()=>vault.close());
}
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
