const q=selector=>document.querySelector(selector);
const form=q('#login'),home=q('#captain');
export async function request(path,body,token,method=body?'POST':'GET'){
 const response=await fetch(path,{method,credentials:'same-origin',redirect:'error',
  headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
  ...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();
 if(!response.ok)throw Error(data.error??'The local server refused this request.');
 return data;
}
export async function manage(){
 const ticket=await request('/account/world-ticket',{scope:'manage'});
 return (await request('/world/api/manage',ticket)).token;
}
export function notice(error){
 const target=q('[role=alert]');
 if(target)target.textContent=error.message;
}
if(form){
 const fields=form.elements;
 let signup=false;
 function select(create){
  signup=create;
  q('#signin').setAttribute('aria-pressed',String(!create));
  q('#signup').setAttribute('aria-pressed',String(create));
  fields.password.autocomplete=create?'new-password':'current-password';
  fields.confirmation.parentNode.hidden=!create;
  fields.confirmation.required=create;
  q('#help').hidden=!create;
  q('button[type=submit]').textContent=create?'Create account & log in':'Log in';
  q('[role=alert]').textContent='';
  fields.account.focus();
 }
 q('#signin').onclick=()=>select(false);
 q('#signup').onclick=()=>select(true);
 form.onsubmit=async event=>{
  event.preventDefault();
  const credentials={account:fields.account.value.trim(),password:fields.password.value};
  q('button[type=submit]').disabled=true;
  try{
   if(signup){
    if(credentials.password!==fields.confirmation.value)throw Error('The passwords do not match.');
    await request('/account/create',credentials);
   }
   await request('/account/session',credentials);
   location.replace('/');
  }catch(error){notice(error);q('button[type=submit]').disabled=false;}
 };
}else{
 setInterval(()=>request('/account/refresh',{}).catch(()=>location.replace('/')),9*60*1000);
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
}
if(home){
 let busy=false;
 const run=async action=>{
  if(busy)return;
  busy=true;
  try{await action();}catch(error){notice(error);busy=false;}
 };
 const prepare=(async()=>{
  const {account}=await request('/account/session');
  home.textContent=account.name;
  const management=await manage();
  await request('/world/api/return',{},management);
  sessionStorage.removeItem('pirates.local.captain');
 })();
 prepare.catch(notice);
 q('#logout').onclick=()=>run(async()=>{
  await prepare;
  await request('/world/api/manage-end',{},await manage());
  await request('/account/session',undefined,undefined,'DELETE');
  location.replace('/');
 });
 const kinds={'/training':'ship-wars','/deepwater':'fishing','/solo':'arcade'};
 for(const link of document.querySelectorAll('.card')){
  link.onclick=event=>{
   event.preventDefault();
   run(async()=>{
    await prepare;
    const kind=kinds[link.pathname];
    if(!kind){location.assign(link.pathname);return;}
    const data=await request('/world/api/game',{kind,career:'account'},await manage());
    sessionStorage.setItem('pirates.local.captain',JSON.stringify(data.captain));
    location.assign(data.path);
   });
  };
 }
}
