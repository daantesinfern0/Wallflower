import { amount } from './ui/money.js';

function plain(html) {
  return html.replace(/<\/?(?:strong|em|u|b|i|mark|span|s)\b[^>]*>/gi,'').replace(/<[^>]*>/g,' ')
    .replace(/&(amp|nbsp|lt|gt|quot|#39);/g,(_,key)=>({amp:'&',nbsp:' ',lt:'<',gt:'>',quot:'"','#39':"'"}[key]));
}

export function searchWorkspace(db,library,pro,settings,bills,{query,scope='',offset=0}) {
  if(typeof query!=='string'||query.length>150||!Number.isSafeInteger(offset)||offset<0) throw new Error('Check the search terms.');
  const terms=query.toLowerCase().trim().split(/\s+/);
  const hits=[];
  if(!terms[0])return hits;
  const hidden=settings.privacy==='on';
  const accepts=k=>!scope||scope===k;
  function match(kind,title,fields,link) {
    const text=[title,...fields].join(' ').replace(/\s+/g,' ').trim();
    const lower=text.toLowerCase();
    if(!terms.every(t=>lower.includes(t)))return false;
    if(offset>0){offset--;return false;}
    const start=Math.max(0,lower.indexOf(terms[0])-45);
    hits.push({kind,title:hidden?'Private match':title,
      snippet:hidden?'Open to view':(start?'…':'')+text.slice(start,start+180)+(text.length>start+180?'…':''),
      ...link});
    return hits.length>=51;
  }
  if(accepts('Settings')&&!hidden){
    const profile=library.therapist();
    if(profile)match('Settings','Therapist profile',Object.values(profile),{profile:true});
  }
  const clients=new Map();
  if(!scope||['Clients','Appointments','Notes','Plans','Resources','Payments','Templates'].includes(scope))for(const c of db.prepare('SELECT id,name,pronouns,age,source,concerns,details,contact FROM patients ORDER BY name').iterate()){
    clients.set(c.id,c.name);
    if(accepts('Clients')){
      const care=library.care(c.id);
      const contacts=hidden?[]:[c.contact,care.emergency,care.relationship,care.phone,care.instructions];
      if(match('Clients',c.name,[c.id,c.pronouns,c.age,c.source,c.concerns,c.details,care.status,care.review,...contacts],{client:c.id}))return hits;
    }
  }
  if(accepts('Appointments')||accepts('Payments')||accepts('Notes')){
    const invoices=new Map(!hidden&&accepts('Payments')?bills().map(b=>[b.appointment_id,b]):[]);
    const sql='SELECT a.*,'+(accepts('Notes')?'n.html':'NULL AS html')+' FROM appointments a LEFT JOIN notes n ON n.appointment_id=a.id ORDER BY day DESC,start DESC';
    for(const a of db.prepare(sql).iterate()){
      const title=clients.get(a.patient_id)+' · '+a.day+' · '+a.title;
      const link={client:a.patient_id,id:a.id,day:a.day};
      if(accepts('Appointments')&&!a.cancelled&&match('Appointments',title,[a.patient_id,a.summary,a.session_type,a.mode,a.start,a.end],link))return hits;
      if(a.html&&match('Notes',title,[plain(a.html)],link))return hits;
      const b=invoices.get(a.id);
      if(b&&match('Payments',title,[b.currency,b.fee==null?'':amount(b.fee,b.currency),
        ...b.payments.flatMap(p=>[p.method,p.day,amount(p.amount,b.currency),p.refund?'refund':'received'])],link))return hits;
    }
  }
  if(accepts('Plans'))for(const p of db.prepare('SELECT client_id,html FROM treatment_plans').iterate()){
    if(match('Plans',clients.get(p.client_id)+' · Treatment Plan',[plain(p.html)],{client:p.client_id}))return hits;
  }
  if(accepts('Tasks'))for(const t of db.prepare('SELECT id,period,day,done,text,deadline,completed_on FROM tasks ORDER BY done,day DESC').iterate()){
    if(match('Tasks',t.period+' · '+(t.completed_on||t.day),[t.text,t.deadline],{task:t.id,period:t.period,done:t.done,day:t.day}))return hits;
  }
  if(accepts('Templates')){
    for(const [index,t] of pro.config().templates.entries())if(match('Templates',t.name,[t.body],{index}))return hits;
  }
  if(accepts('Resources')||accepts('Templates'))for(const r of library.searchable()){
    if(r.template){
      if(accepts('Templates')&&match('Templates',clients.get(r.client)+' · '+r.id,[r.source],{client:r.client,template:r.id}))return hits;
    }else if(accepts('Resources')&&match('Resources',r.title,[clients.get(r.client),r.filename,r.tags,r.folder,r.notes,r.url,r.version,r.received],
      {client:r.client,id:r.id}))return hits;
  }
  return hits;
}
