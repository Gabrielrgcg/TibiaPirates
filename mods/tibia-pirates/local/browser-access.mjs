const open=new Set(['/style.css','/account.mjs','/pirates/modules/naval/assets/ui/grenze-gotisch-latin-700-normal.woff2',
 '/pirates/modules/naval/assets/ui/pirates-sea-background-v1.webp','/pirates/modules/naval/assets/tibiapirates/brand/tibiapirates-logo.png',
 '/pirates/modules/naval/assets/ui/harbor-anchor.svg']);
const pages=new Map([['/training','ship-wars'],['/solo','arcade'],['/deepwater','fishing']]);
const redirect=res=>{res.writeHead(302,{Location:'/'});res.end();return true;};
const refuse=(res,status)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Log in and choose a game from the home page.'}));return true;};

export function browserAccess({accounts,profiles,lobby}){
 return async(req,res,url)=>{
  const path=url.pathname,raw=req.headers.cookie??'';
  const cookie=raw.split(/;\s*/).find(c=>c.startsWith('pirates_login='));
  const token=cookie?.slice('pirates_login='.length);
  // The local account credential stops at this gateway. Games receive their own scoped identity.
  req.headers.cookie=raw.split(/;\s*/).filter(c=>!c.startsWith('pirates_login=')).join('; ');
  if(open.has(path))return false;
  if(path.startsWith('/account/')){
   if(req.method!=='GET'&&!req.headers.origin)return refuse(res,403);
   if(token)req.headers.authorization='Bearer '+token;
   return false;
  }
  let session;
  if(token){
   try{session=accounts.authenticate(token);}
   catch(error){if(!error.message.includes('session has expired'))throw error;}
  }
  if(!session){
   if(path==='/')return lobby(req,res,url,'login.html');
   if(pages.has(path)||['/world','/world/','/versus'].includes(path))return redirect(res);
   return refuse(res,401);
  }
  const game=profiles.session(req);
  if(game&&game.account!==session.subject){
   req.headers.cookie=req.headers.cookie.split(/;\s*/).filter(c=>!c.startsWith('tw_pirates_game=')).join('; ');
   res.setHeader('Set-Cookie','tw_pirates_game=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');
  }
  if(path==='/')return lobby(req,res,url,'index.html');
  if(path==='/world'||path==='/world/')return lobby(req,res,url,'roster.html');
  if(pages.has(path)&&(!game||game.account!==session.subject||game.kind!==pages.get(path)||!profiles.valid(game.identity,game.kind)))return redirect(res);
  return false;
 };
}
