import {statfsSync,statSync} from 'node:fs';
import {dirname} from 'node:path';

const GiB=1024**3;
export function driveSpace(path,read=statfsSync) {
  try {
    const {bsize,bavail}=read(dirname(path));
    const free=bsize*bavail;
    if(Number.isFinite(free)&&free>=0)return {free,low:free<GiB};
  } catch {}
  return {free:null,low:false};
}

export function storageReport(db,file,library,safety,privacy){
  const categories={},clients=new Map();
  if(!privacy)for(const c of db.prepare('SELECT id,name FROM patients').iterate())
    clients.set(c.id,{...c,bytes:0});
  function measure(label,sql){
    let total=0;
    for(const {client,bytes} of db.prepare(sql).iterate()){
      total+=bytes;
      const owner=clients.get(client);
      if(owner)owner.bytes+=bytes;
    }
    categories[label]=total;
  }
  measure('Session notes',`SELECT a.patient_id client, sum(octet_length(n.html)+octet_length(n.preview)) bytes
    FROM notes n JOIN appointments a ON a.id=n.appointment_id GROUP BY a.patient_id`);
  measure('Treatment plans','SELECT client_id client,octet_length(html) bytes FROM treatment_plans');
  measure('Earlier versions','SELECT client_id client,sum(octet_length(html)+octet_length(preview)) bytes FROM note_versions GROUP BY client_id');
  measure('Profile photos','SELECT id client,octet_length(photo) bytes FROM patients');
  measure('Attachments',`SELECT client_id client,sum(length(content)) bytes FROM client_documents WHERE content IS NOT NULL GROUP BY client_id
    UNION ALL SELECT NULL,coalesce(sum(length(content)),0) FROM shared_documents`);
  measure('Resource details, templates and care records',`SELECT client_id client,sum(length(metadata)) bytes FROM client_documents GROUP BY client_id
    UNION ALL SELECT NULL,coalesce(sum(length(metadata)),0) FROM shared_documents`);
  measure('Profiles, appointments and billing',`SELECT id client,octet_length(name)+octet_length(contact)+octet_length(details)+
    octet_length(pronouns)+octet_length(age)+octet_length(concerns)+octet_length(source) bytes FROM patients
    UNION ALL SELECT patient_id,sum(octet_length(title)+octet_length(summary)+octet_length(day)+octet_length(start)+
    octet_length(end)+octet_length(mode)+octet_length(session_type)+coalesce(length(sealed),0))
    FROM appointments LEFT JOIN billing ON appointment_id=id GROUP BY patient_id`);
  measure('Tasks','SELECT NULL client,coalesce(sum(octet_length(text)),0) bytes FROM tasks');
  measure('Recycle bin','SELECT NULL client,coalesce(sum(octet_length(value)),0) bytes FROM bin_records');
  const largest=[];
  if(!privacy){
    const rows=db.prepare(`SELECT client_id client,id,length(content) bytes FROM client_documents WHERE content IS NOT NULL
      UNION ALL SELECT NULL,id,length(content) FROM shared_documents WHERE content IS NOT NULL ORDER BY bytes DESC LIMIT 10`).all();
    for(const row of rows){
      const {filename,size}=library.fileDetails(row.client,row.id);
      largest.push({...row,filename,size,owner:clients.get(row.client)?.name??'Shared library'});
    }
  }
  const files=safety.get('schedule')?.files??[];
  const trackedBackups=files.reduce((sum,f)=>sum+f.size,0);
  const memory=file===':memory:';
  let database=0;
  if(!memory)for(const suffix of ['','-wal','-journal','-shm']){
    database+=statSync(file+suffix,{throwIfNoEntry:false})?.size??0;
  }
  const reusable=db.prepare('PRAGMA freelist_count').get().freelist_count*db.prepare('PRAGMA page_size').get().page_size;
  return {database,reusable,categories,largest,privacy,trackedBackups,backupCount:files.length,
    clients:[...clients.values()].sort((a,b)=>b.bytes-a.bytes),
    ...(memory?{free:null,low:false}:driveSpace(file))};
}
