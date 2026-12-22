import { randomUUID } from 'node:crypto';
import { templates, renderTemplate } from './templates.mjs';

function text(value = '', limit = 160, required = false) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim()))
    throw new Error('Check the required fields and their lengths.');
  return value.trim();
}

function webAddress(value, required = false) {
  const url = text(value, 2048, required);
  if (!url) return '';
  const parsed = URL.parse(url);
  if (!parsed || !['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password)
    throw new Error('Enter a full web address starting with https:// or http://, without login details.');
  return parsed.href;
}

function profile(input) {
  const practice = input.practice;
  if (!['Independent','Organization'].includes(practice)) throw new Error('Select your practice type.');
  const result = {
    name:text(input.name,100,true), practice,
    organization:practice === 'Organization' ? text(input.organization,160,true) : '',
    website:webAddress(input.website), cancellation:text(input.cancellation,1000)
  };
  for (const key of ['credentials','registration','mode','email','phone','duration','booking','notice'])
    result[key] = text(input[key]);
  return result;
}

function fileInfo(filename, content) {
  const name = text(filename,180,true);
  if (/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name) || !name.includes('.'))
    throw new Error('Use a plain filename with an extension.');
  if (typeof content !== 'string' || !content || content.length > 14_000_000) throw new Error('Choose a file up to 10 MiB.');
  const bytes = Buffer.from(content,'base64');
  if (bytes.length > 10 * 1024 * 1024 || bytes.toString('base64') !== content) throw new Error('Invalid or oversized file.');
  const ext = name.split('.').pop().toLowerCase();
  const header = bytes.subarray(0,12).toString('hex');
  const accepted = {
    pdf:header.startsWith('255044462d'), png:header.startsWith('89504e470d0a1a0a'),
    jpg:header.startsWith('ffd8ff'), jpeg:header.startsWith('ffd8ff'),
    webp:header.startsWith('52494646') && header.endsWith('57454250'),
    gif:/^47494638(37|39)61/.test(header), docx:header.startsWith('504b0304'),
    txt:!bytes.includes(0), md:!bytes.includes(0)
  };
  if (accepted[ext] !== true) throw new Error('Choose a supported document or image with a matching extension.');
  return { filename:name, size:bytes.length };
}

function resource(input, file) {
  const title = text(input.title,180,true), notes = text(input.notes,100000);
  const url = webAddress(input.url);
  if (!file && !notes && !url) throw new Error('Add a note, article link or file.');
  if (input.signed && !file) throw new Error('Attach the signed form first.');
  const extras={};
  if (input.folder) extras.folder=text(input.folder,240);
  if (input.tags) extras.tags=text(input.tags,300);
  if (input.pinned) extras.pinned=true;
  if (input.signed && input.received) {
    extras.received=text(input.received,10);
    extras.version=text(input.version,100);
    extras.consentSource=text(input.consentSource,50000);
  }
  return { title, notes, url, signed:!!input.signed, ...extras, ...file };
}

export function clientLibrary(db, vault, defaults) {
  db.exec(`CREATE TABLE IF NOT EXISTS therapist (singleton INTEGER PRIMARY KEY CHECK(singleton=1), sealed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS client_documents (
      client_id TEXT NOT NULL REFERENCES patients(id) ON UPDATE CASCADE ON DELETE CASCADE,
      id TEXT NOT NULL, metadata BLOB NOT NULL, content BLOB, PRIMARY KEY(client_id,id)
    )`);
  db.exec('CREATE TABLE IF NOT EXISTS shared_documents (id TEXT PRIMARY KEY, metadata BLOB NOT NULL, content BLOB)');
  const key = (client,id) => JSON.stringify(['document',client,id]);
  const get = db.prepare('SELECT metadata FROM client_documents WHERE client_id=? AND id=?');
  const insert = db.prepare('INSERT INTO client_documents VALUES (?,?,?,?)');
  const update = db.prepare('UPDATE client_documents SET metadata=? WHERE client_id=? AND id=?');
  const isTemplate = id => typeof id === 'string' && Object.hasOwn(templates,id);
  function therapist() {
    const row = db.prepare('SELECT sealed FROM therapist').get();
    return row ? vault.open('therapist',row.sealed) : null;
  }
  function saveProfile(input) {
    db.prepare('INSERT OR REPLACE INTO therapist VALUES (1,?)').run(vault.seal('therapist',profile(input)));
  }
  function read(client,id) {
    const row = client===null?db.prepare('SELECT metadata FROM shared_documents WHERE id=?').get(id):get.get(client,id);
    if (!row) throw new Error('This resource no longer exists.');
    return vault.open(key(client,id),row.metadata);
  }
  function list(client) {
    const rows=client===null?db.prepare('SELECT id,metadata FROM shared_documents').all():
      db.prepare('SELECT id,metadata FROM client_documents WHERE client_id=?').all(client);
    return rows.filter(({id})=>!isTemplate(id)&&id!=='@care').map(({id,metadata})=>({id,...vault.open(key(client,id),metadata)}))
      .sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.updated.localeCompare(a.updated));
  }
  function add(client,id,input,content,updated) {
    let value;
    if (id==='@care' && client!=null) {
      value=input;
    } else if (isTemplate(id)) {
      if (content != null) throw new Error('Invalid template.');
      value = { source:text(input.source,50000,true) };
    } else {
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof updated !== 'string' || !Number.isFinite(Date.parse(updated)))
        throw new Error('Invalid resource.');
      const file = content != null ? fileInfo(input.filename,content) : null;
      if (!file && input.filename) throw new Error('Missing resource file.');
      value = { ...resource(input,file), updated };
    }
    const args=[id,vault.seal(key(client,id),value),content == null ? null : vault.seal('file/'+id,content)];
    if (client===null) {
      if (value.signed || isTemplate(id)) throw new Error('Only general resources belong in the shared library.');
      db.prepare('INSERT INTO shared_documents VALUES (?,?,?)').run(...args);
    } else insert.run(client,...args);
  }
  function document(client,kind,action='read',source) {
    if (!isTemplate(kind)) throw new Error('Unknown template.');
    const owner = therapist();
    if (!owner) throw new Error('Complete your therapist profile first.');
    const row = get.get(client.id,kind);
    const original = templates[kind];
    const saved = row ? vault.open(key(client.id,kind),row.metadata).source : original;
    const draft = action === 'reset' ? original : action === 'save' ? text(source,50000,true) : saved;
    const settings = defaults();
    if (action !== 'print' && settings.privacy === 'on') settings.fee = null;
    const result = renderTemplate(draft,client,owner,settings);
    if (action === 'reset') db.prepare('DELETE FROM client_documents WHERE client_id=? AND id=?').run(client.id,kind);
    if (action === 'save') {
      if (row) update.run(vault.seal(key(client.id,kind),{source:draft}),client.id,kind);
      else add(client.id,kind,{source:draft});
    }
    return { ...result,source:draft,custom:draft !== original,privateMode:settings.privacy === 'on' };
  }
  function* documents(client,resourceId) {
    if (client===null) {
      const row=db.prepare('SELECT * FROM shared_documents WHERE id=?').get(resourceId);
      if (row) yield {client_id:null,id:resourceId,value:vault.open(key(null,resourceId),row.metadata),
        content:row.content==null?null:vault.open('file/'+resourceId,row.content)};
      return;
    }
    if (client===undefined) {
      for (const {id,metadata,content} of db.prepare('SELECT * FROM shared_documents').iterate())
        yield {client_id:null,id,value:vault.open(key(null,id),metadata),content:content==null?null:vault.open('file/'+id,content)};
    }
    const where = client == null ? '' : ' AND client_id=?' + (resourceId == null ? '' : ' AND id=?');
    const args = [client,resourceId].filter(value=>value!=null);
    const next = db.prepare('SELECT rowid,* FROM client_documents WHERE rowid>?'+where+' ORDER BY rowid LIMIT 1');
    let cursor=0, row;
    while ((row=next.get(cursor,...args))) {
      const {client_id,id,metadata,content}=row;
      cursor=row.rowid;
      yield {client_id,id,value:vault.open(key(client_id,id),metadata),
        content:content==null ? null : vault.open('file/'+id,content)};
    }
  }
  return {
    therapist, saveProfile, document, documents,
    fileDetails(client,id){
      const {filename,size}=read(client,id);
      return {filename,size};
    },
    *searchable() {
      for(const row of db.prepare("SELECT client_id,id,metadata FROM client_documents WHERE id!='@care' UNION ALL SELECT NULL,id,metadata FROM shared_documents").iterate()){
        const {client_id:client,id,metadata}=row;
        yield {client,id,template:isTemplate(id),...vault.open(key(client,id),metadata)};
      }
    },
    list,
    care(client,value) {
      if (value!==undefined) {
        if (get.get(client,'@care')) update.run(vault.seal(key(client,'@care'),value),client,'@care');
        else add(client,'@care',value);
      }
      return get.get(client,'@care')?read(client,'@care'):{};
    },
    fileBytes() {
      return db.prepare('SELECT coalesce(sum(length(content)),0) AS size FROM client_documents').get().size;
    },
    resources(client,input) {
      const {action,id} = input;
      if (client===null && input.signed) throw new Error('Signed forms must stay in the client folder.');
      if (id==='@care') throw new Error('Choose a resource.');
      if (input.signed && (action==='add'||action==='edit')) {
        const old=action==='edit'?read(client,id):{};
        input={...input,received:input.received||old.received||new Date().toISOString().slice(0,10),
          version:input.version||old.version||'Current',consentSource:old.consentSource||
            (get.get(client,'consent')?read(client,'consent').source:templates.consent)};
      }
      if (action === 'add') {
        add(client,randomUUID(),input,input.content,new Date().toISOString());
      } else if (action !== 'list') {
        if (typeof id !== 'string' || isTemplate(id)) throw new Error('Choose a resource.');
        const {filename,size} = read(client,id);
        if (action==='remove' && client===null) db.prepare('DELETE FROM shared_documents WHERE id=?').run(id);
        else if (action === 'remove') db.prepare('DELETE FROM client_documents WHERE client_id=? AND id=?').run(client,id);
        else if (action === 'edit') {
          const value = resource(input,filename ? {filename,size} : null);
          const sealed=vault.seal(key(client,id),{...value,updated:new Date().toISOString()});
          if (client===null) db.prepare('UPDATE shared_documents SET metadata=? WHERE id=?').run(sealed,id);
          else update.run(sealed,client,id);
        } else throw new Error('Invalid resource action.');
      }
      return list(client);
    },
    download(client,id) {
      const {filename} = read(client,id);
      if (!filename) throw new Error('Choose an attached file.');
      const row = client===null?db.prepare('SELECT content FROM shared_documents WHERE id=?').get(id):
        db.prepare('SELECT content FROM client_documents WHERE client_id=? AND id=?').get(client,id);
      return {filename,bytes:Buffer.from(vault.open('file/'+id,row.content),'base64')};
    },
    renamed(oldId,newId) {
      for (const {id,metadata} of db.prepare('SELECT id,metadata FROM client_documents WHERE client_id=?').all(newId)) {
        update.run(vault.seal(key(newId,id),vault.open(key(oldId,id),metadata)),newId,id);
      }
    },
    backup(stream=false) {
      return { therapist:therapist(),documents:stream ? documents() : Array.from(documents()) };
    },
    restore(data,stream=false) {
      if (data === undefined) return;
      if (!stream && !Array.isArray(data?.documents)) throw new Error('Invalid document backup.');
      if (data.therapist != null) saveProfile(data.therapist);
      const ids = new Set();
      for (const {client_id,id,value,content} of data.documents) {
        if (id!=='@care' && !isTemplate(id) && ids.has(id)) throw new Error('Duplicate resource.');
        ids.add(id);
        add(client_id,id,value,content,value.updated);
      }
    }
  };
}
