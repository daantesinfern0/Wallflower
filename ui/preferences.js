export const themes = ['studio','dark','blue-hour','mono','warm','light','system'];
export const accents = ['mulberry','lavender','sage','slate','clay','petrol','honey','iris'];
// Theme IDs stay stable so existing workspaces and backups keep working.
export const accentDefaults = {sharedAccent:'mulberry',studioAccent:'mulberry',journalAccent:'clay',lagoonAccent:'petrol'};
export function accentKey(theme) {
  switch(theme){
    case 'studio': return 'studioAccent';
    case 'warm': return 'journalAccent';
    case 'blue-hour': return 'lagoonAccent';
    default: return 'sharedAccent';
  }
}
export const sections = ['notifications','tasks','calendar','notes','clients','payments','settings'];
export const options = {
  ...Object.fromEntries(Object.keys(accentDefaults).map(key=>[key,accents])),
  startup: ['calendar','tasks','notifications','clients','payments','settings','last'],
  lastView: sections, dateStyle:['long','day','month','iso'],
  navigation:['labelled','compact'], density:['comfortable','compact','spacious'], width:['standard','narrow','full'],
  clientPanel:['on','off'], agenda:['on','off'], layoutWeek:['off','on'], clientOrder:['updated','next','az','za','latest','count','balance'],
  contrast:['off','on'], motion:['off','on'], tips:['on','off'], selectionTools:['on','off'],
  scale:[85,150,5], size:[12,28,1], spacing:[12,20,1], texture:[0,100,1]
};
export const defaults = Object.fromEntries(Object.entries(options).map(([key,list])=>
  [key,({...accentDefaults,scale:100,size:16,spacing:17,texture:100,lastView:'calendar'})[key] ?? list[0]]));
export function validOptions(value) {
  return !!value && typeof value==='object' && !Array.isArray(value) &&
    Object.entries(value).every(([key,v])=>{
      if(!Object.hasOwn(options,key)) return false;
      const list=options[key];
      return typeof list[0]==='number' ? Number.isInteger(v)&&v>=list[0]&&v<=list[1]&&(v-list[0])%list[2]===0 : list.includes(v);
    });
}
export function shortDate(day,style) {
  if(style==='iso') return day;
  const [y,m,d]=day.split('-');
  if(style==='day') return [d,m,y].join('/');
  if(style==='month') return [m,d,y].join('/');
  return new Date(day+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
}
