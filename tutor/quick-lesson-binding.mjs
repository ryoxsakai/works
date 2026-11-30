const pendingKey='works_lesson_history_pending_operation';
const shortDate=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric'});
const post=(body,ms=25000)=>({method:'POST',signal:AbortSignal.timeout(ms),body:JSON.stringify(body)});
function plainError(error,fallback){
  try { return JSON.parse(error.message.slice(error.message.indexOf('{'))).error || fallback; }
  catch { return fallback; }
}

export function installQuickLessonBinding({root,manualRoots = [],dialog,request,getKind,isWinter,hasEdits,refresh,onRefreshError}){
  const el=key=>dialog.querySelector('[data-quick-'+key+']');
  const summary=el('summary'),dates=el('dates'),status=el('status'),details=el('details'),
    close=el('close'),confirm=el('confirm'),choice=el('choice'),kind=el('kind'),verify=el('verify');
  let target,termId,preview,trigger,generation=0,saving=false;
  const pending=()=>localStorage.getItem(pendingKey);
  const attempted=new Set();let autoBusy=false;
  const checking=id=>{
    confirm.hidden=true;verify.hidden=false;details.hidden=false;
    status.textContent='保存結果を確認できません。再送せず、保存結果を確認してください。';
    verify.dataset.operation=id;
  };
  async function showPreview(){
    const id=++generation;
    preview=null;confirm.hidden=true;details.hidden=true;dates.hidden=true;verify.hidden=true;
    summary.textContent=target.title;
    if(pending()){choice.hidden=true;checking(pending());return;}
    if(hasEdits()){
      choice.hidden=true;
      status.textContent='編集中の内容があるため、保存してからもう一度開いてください。';
      return;
    }
    choice.hidden=false;
    status.textContent='学期内の予定を確認しています…';
    try{
      const value=await request('/semester/preview',post({target,term_id:termId,new_owner:{name:target.title,kind:kind.value},quick_start:true}));
      if(id!==generation||!dialog.open)return;
      const items=value?.candidates?.items;
      if(value?.quick_start!==true||value.term?.id!==termId||value.new_owner?.name!==target.title||value.new_owner?.kind!==kind.value||
        !items?.length||value.candidates.eligible_count!==items.length||items.some(i=>i.reason)||
        !items.some(i=>i.target.id===target.id&&i.target.calendar_id===target.calendar_id))throw Error('No verified preview');
      summary.textContent=value.term.name+'・'+target.title+'（'+items.length+'回）';
      dates.textContent=items.map(i=>shortDate.format(new Date(i.target.start))).join('、');
      dates.hidden=false;status.textContent='新規登録し、表示した授業でメモを共有します。過去のメモは引き継ぎません。';
      preview=value;confirm.hidden=false;
    }catch(error){
      if(id!==generation||!dialog.open)return;
      status.textContent=plainError(error,'この予定は、詳しい画面で紐づけを確認してください。');
      details.hidden=false;
    }
  }
  async function finish(){
    try{await refresh(trigger);}catch{onRefreshError?.();}
    dialog.close();
  }
  async function resumeWinter(source=root,isCurrent=()=>true){
    // Progress views can be superseded while a read-only preview is in flight.
    const available=()=>isCurrent()&&document.visibilityState==='visible'&&!window.frameElement?.inert&&!source.closest('[hidden],[inert]')&&
      !(source.contains(document.activeElement)&&document.activeElement.matches('input,textarea,[contenteditable]'));
    if(autoBusy||saving||dialog.open||!available()||hasEdits()||pending())return;
    const links=[...source.querySelectorAll(source===root?'[data-quick-target]':'[data-quick-auto][data-quick-target]')];
    for(const link of links){
      if(autoBusy||saving||dialog.open||hasEdits()||pending()||!link.isConnected||!available())break;
      const ref=JSON.parse(link.dataset.quickTarget),id=Number(link.dataset.quickTerm);
      // A later standalone event in the same class must still be attempted.
      const key=JSON.stringify([id,ref.calendar_id,ref.id,ref.etag,ref.title]);
      if(!isWinter(id)||attempted.has(key))continue;
      attempted.add(key);autoBusy=true;
      const label=link.textContent;
      link.textContent='冬期のメモを準備中…';
      let operation;
      try{
        const owner={name:ref.title,kind:getKind(ref)};
        const shown=await request('/semester/preview',post({target:ref,term_id:id,new_owner:owner,quick_start:true,winter_auto:true}));
        if(shown?.winter_auto!==true||shown.quick_start!==true||shown.term?.id!==id||shown.requested_owner?.name!==ref.title||
          !shown.candidates?.items?.some(i=>i.target.id===ref.id&&i.target.calendar_id===ref.calendar_id&&!i.reason&&!i.existing_owner_id)||
          pending()||dialog.open||hasEdits()||!link.isConnected||!available()){attempted.delete(key);continue;}
        const requestId=crypto.randomUUID();
        localStorage.setItem(pendingKey,requestId);operation=requestId;
        const saved=await request('/semester/start',post({preview:shown,confirm_new_history:true,request_id:requestId},35000));
        if(saved?.operation_id!==requestId||!saved.owner_id)throw Error('No verified save');
        if(pending()===requestId)localStorage.removeItem(pendingKey);
        try{if(!hasEdits()&&link.isConnected&&available())await refresh(link);}catch{onRefreshError?.();}
      }catch(error){
        if(operation&&pending()===operation&&error.status&&error.status<500&&error.code!=='LESSON_HISTORY_RELOAD')localStorage.removeItem(pendingKey);
      }finally{
        autoBusy=false;
        if(link.isConnected)link.textContent=label;
      }
    }
    // A successful re-render replaced other links; process remaining visible groups once.
    if(available()&&links.some(link=>!link.isConnected))queueMicrotask(()=>void resumeWinter(source,isCurrent));
  }
  const handleManualClick=event=>{
    const link=event.target.closest('[data-quick-target]');
    if(!link||event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||dialog.open)return;
    try{target=JSON.parse(link.dataset.quickTarget);termId=Number(link.dataset.quickTerm);if(!target.title||!termId)return;}catch{return;}
    event.preventDefault();if(autoBusy)return;trigger=link;details.href=link.href;
    kind.value=getKind(target);dialog.showModal();void showPreview();
  };
  for(const element of [root,...manualRoots])element.addEventListener('click',handleManualClick);
  kind.onchange=showPreview;
  close.onclick=()=>dialog.close();
  dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
  dialog.addEventListener('close',()=>{generation++;if(trigger?.isConnected)trigger.focus();});
  function setBusy(value){saving=value;close.disabled=value;kind.disabled=value;confirm.disabled=value;verify.disabled=value;}
  confirm.onclick=async()=>{
    if(!preview||saving||pending())return;
    if(hasEdits()){void showPreview();return;}
    const requestId=crypto.randomUUID(),shown=preview;
    setBusy(true);status.textContent='紐づけています…';
    try{
      localStorage.setItem(pendingKey,requestId);
      const saved=await request('/semester/start',post({preview:shown,confirm_new_history:true,request_id:requestId},35000));
      if(saved?.operation_id!==requestId||!saved.owner_id)throw Error('No verified save');
      if(pending()===requestId)localStorage.removeItem(pendingKey);
      await finish();
    }catch(error){
      if(error.status&&error.status<500&&error.code!=='LESSON_HISTORY_RELOAD'){
        if(pending()===requestId)localStorage.removeItem(pendingKey);
        preview=null;confirm.hidden=true;details.hidden=false;
        status.textContent=plainError(error,'予定が更新されました。閉じて確認し直してください。');
      }else if(pending()===requestId)checking(requestId);
      else status.textContent='保存を開始できませんでした。';
    }finally{setBusy(false);}
  };
  verify.onclick=async()=>{
    const id=verify.dataset.operation;
    if(!id||pending()!==id||saving)return;
    setBusy(true);
    try{
      const audit=await request('/audit?operation_id='+encodeURIComponent(id));
      if(!audit?.some(a=>a.id===id&&a.action==='start_semester_series')){checking(id);return;}
      if(pending()===id)localStorage.removeItem(pendingKey);
      await finish();
    }catch{checking(id);}
    finally{setBusy(false);}
  };
  return {resumeWinter};
}
