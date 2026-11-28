import {readSynopticToken,saveSynopticToken,removeSynopticToken,testSynopticToken,validPublicToken} from './credentials.js';
export function setupCredentials(){
  const el=id=>document.getElementById(id);
  const dialog=el('credentials-dialog'), input=el('synoptic-token'), result=el('synoptic-result');
  const save=el('synoptic-save'), test=el('synoptic-test'), remove=el('synoptic-remove');
  let pending=null, revision=0;
  function report(message='',state=''){result.textContent=message;result.dataset.state=state;}
  function refresh(){
    const stored=Boolean(readSynopticToken());
    el('synoptic-state').textContent=stored?'Token saved on this device.':'No token saved on this device.';
    el('open-credentials').textContent='API credentials · '+(stored?'Configured':'Not configured');
    input.placeholder=stored?'Saved token • paste to replace':'Paste public token';
    test.disabled=!stored||Boolean(pending);
    remove.disabled=!stored;
  }
  function cancel(){
    ++revision;
    if(pending)pending.abort();
    pending=null;
  }
  el('open-credentials').onclick=()=>{input.value='';report();refresh();dialog.showModal();};
  el('credentials-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{cancel();input.value='';report();refresh();});
  save.onclick=()=>{
    if(!validPublicToken(input.value)){report('Enter the 32-character public token, not your private key.','error');return;}
    cancel();
    try{saveSynopticToken(input.value);window.dispatchEvent(new Event('wx-synoptic-changed'));input.value='';report('Token saved on this device.','success');}
    catch{report('Unable to save. Check browser storage permissions.','error');}
    refresh();
  };
  remove.onclick=()=>{
    cancel();
    try{removeSynopticToken();window.dispatchEvent(new Event('wx-synoptic-changed'));input.value='';report('Saved token removed from this device.','success');}
    catch{report('Unable to remove the token. Check browser storage settings.','error');}
    refresh();
  };
  test.onclick=async()=>{
    const token=readSynopticToken();
    if(!token)return;
    cancel();const serial=revision;
    const controller=new AbortController();pending=controller;
    const timer=setTimeout(()=>controller.abort(),15000);
    refresh();report('Testing KMSY connection…');
    try{
      const status=await testSynopticToken(token,{signal:controller.signal});
      if(serial===revision&&dialog.open)report(status.message,status.ok?'success':'error');
    }finally{
      clearTimeout(timer);
      if(serial===revision){pending=null;refresh();}
    }
  };
  refresh();
}
