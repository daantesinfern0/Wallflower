const {createHash}=require('node:crypto');

function fingerprint(text) {
  return createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
}

module.exports=function protectedClipboard(clipboard) {
  let pending=Promise.resolve(), tracked;

  function enqueue(operation) {
    pending=pending.then(operation).catch(()=>false);
    return pending;
  }

  function clear(expected) {
    return enqueue(async()=>{
      if (!tracked || (expected && expected!==tracked)) return true;
      const current=await clipboard.readText();
      if (fingerprint(current)===tracked.hash) await clipboard.clear();
      clearTimeout(tracked.timer);
      tracked=undefined;
      return true;
    });
  }

  function track(text,seconds) {
    clearTimeout(tracked?.timer);
    tracked=undefined;
    if (!seconds || !text) return;
    const entry={hash:fingerprint(text)};
    entry.timer=setTimeout(()=>clear(entry),seconds*1000);
    tracked=entry;
  }

  return {
    copy(text,seconds) {
      return enqueue(async()=>{
        await clipboard.writeText(text);
        track(text,seconds);
        return true;
      });
    },
    watch(seconds) {
      return enqueue(async()=>{
        track(seconds ? await clipboard.readText() : '',seconds);
        return true;
      });
    },
    clear:()=>clear()
  };
};
