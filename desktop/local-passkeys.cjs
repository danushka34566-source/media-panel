const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { installPasskeySelector } = require('./passkeys.cjs');

// A short-lived, private loopback origin permits real WebAuthn while offline.
// No dashboard/panel credentials or remote content enter this window.
function createLocalPasskeys({ BrowserWindow, session, parent, isCurrent }) {
  let revision = 0, cancelCurrent;
  async function ceremony(kind, keys, userId) {
    const started = revision;
    const sdk = await import('@simplewebauthn/server');
    const options = kind === 'register' ? await sdk.generateRegistrationOptions({
      rpName: 'Nileframe Desktop app lock', rpID: 'localhost',
      userName: 'Nileframe Desktop', userDisplayName: 'Nileframe Desktop app lock',
      userID: new Uint8Array(Buffer.from(userId,'base64url')), attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      excludeCredentials: keys.map(({id,transports})=>({id,transports})), timeout: 90000,
    }) : await sdk.generateAuthenticationOptions({
      rpID: 'localhost', userVerification: 'required',
      allowCredentials: keys.map(({id,transports})=>({id,transports})), timeout: 90000,
    });
    if (started !== revision || !isCurrent()) throw new Error('App passkey request was cancelled.');
    return new Promise((resolve,reject) => {
      const token = randomBytes(32).toString('hex');
      let popup, origin, finished = false, submitted = false;
      let cancel;
      const finish = (error,result) => {
        if (finished) return;
        finished=true;clearTimeout(timer);server.close();server.closeAllConnections();
        if (cancelCurrent === cancel) cancelCurrent = undefined;
        if (popup && !popup.isDestroyed()) popup.close();
        error ? reject(error) : resolve(result);
      };
      cancel = () => finish(new Error('App passkey request was cancelled.'));
      cancelCurrent = cancel;
      const server = createServer(async (req,res) => {
        res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        if (!origin || req.headers.host !== new URL(origin).host || !req.url?.startsWith('/'+token+'/')) {res.writeHead(404).end();return;}
        const route=req.url.slice(token.length+2);
        if(req.method==='GET' && route==='') {
          res.setHeader('Content-Type','text/html; charset=utf-8');
          res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nileframe app lock</title><link rel="stylesheet" href="style.css"></head><body><main><img src="logo.png" alt="Nileframe" width="32" height="32"><h2>'+ (kind==='register'?'Add an app passkey':'Unlock Nileframe')+'</h2><p id="status" role="status">Use Windows Hello or your security key. This passkey belongs to this app lock.</p><button id="start">Continue with passkey</button></main><script src="client.js"></script></body></html>');return;
        }
        if(req.method==='GET' && route==='style.css') {
          res.setHeader('Content-Type','text/css');res.end("@font-face{font-family:Geist;src:url('font.woff2')}*{box-sizing:border-box}html{color-scheme:light dark}body{margin:0;background:#fff;color:#171717;font:14px Geist,system-ui,sans-serif}main{padding:28px;max-width:480px;margin:auto;display:grid;gap:16px}h2{font-size:22px;font-weight:600;letter-spacing:-.03em;margin:0}p{font-size:13px;line-height:1.6;color:#626262;margin:0;min-height:42px}button{font:inherit;border:1px solid #171717;border-radius:8px;padding:10px 14px;background:#171717;color:#fff;cursor:pointer}button:disabled{opacity:.6;cursor:wait}button:focus-visible{outline:1px solid currentColor;outline-offset:3px}@media(prefers-color-scheme:dark){body{background:#000;color:#f4f4f4}p{color:#a9a9a9}button{background:#f4f4f4;color:#171717;border-color:#f4f4f4}img{filter:invert(1)}}");return;
        }
        if(req.method==='GET' && ['logo.png','font.woff2'].includes(route)) {
          res.setHeader('Content-Type',route==='logo.png'?'image/png':'font/woff2');
          try {res.end(readFileSync(path.join(__dirname,route==='logo.png'?'nileframe-transparent.png':'Geist-latin.woff2')));}
          catch {res.writeHead(404).end();}return;
        }
        if(req.method==='GET' && route==='options') {res.setHeader('Content-Type','application/json');res.end(JSON.stringify(options));return;}
        if(req.method==='GET' && route==='client.js') {
          res.setHeader('Content-Type','text/javascript');
          res.end(`const button=document.querySelector('#start');button.onclick=async()=>{button.disabled=true;try{const options=await fetch('options').then(r=>r.json());const credential=await navigator.credentials.${kind==='register'?'create':'get'}({publicKey:PublicKeyCredential.${kind==='register'?'parseCreationOptionsFromJSON':'parseRequestOptionsFromJSON'}(options)});const response=await fetch('complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credential.toJSON())});if(!response.ok)throw new Error('Verification failed. Close this window and try again.');document.querySelector('#status').textContent='Verified. Returning to Nileframe…';}catch(error){document.querySelector('#status').textContent=error.name==='NotAllowedError'?'No passkey was used. Close this window to choose another method.':error.message;button.disabled=false;}};button.click();`);return;
        }
        if(req.method!=='POST'||route!=='complete'||req.headers.origin!==origin||submitted||!isCurrent()) {res.writeHead(403).end();return;}
        submitted=true;
        try {
          if(req.headers['content-type']!=='application/json')throw new Error('Invalid credential response.');
          const chunks=[];let size=0;
          for await (const chunk of req) {size+=chunk.length;if(size>65536)throw new Error('Credential response is too large.');chunks.push(chunk);}
          const response=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const common={response,expectedChallenge:options.challenge,expectedOrigin:origin,expectedRPID:'localhost',requireUserVerification:true};
          let credential;
          if(kind==='register') {
            const result=await sdk.verifyRegistrationResponse(common);
            if(!result.verified||!result.registrationInfo)throw new Error('Passkey registration failed.');
            const key=result.registrationInfo.credential;
            credential={id:key.id,publicKey:Buffer.from(key.publicKey).toString('base64url'),counter:key.counter,transports:key.transports};
          } else {
            const key=keys.find(key=>key.id===response.id);
            if(!key)throw new Error('This passkey is not registered for this app.');
            const result=await sdk.verifyAuthenticationResponse({...common,credential:{...key,publicKey:new Uint8Array(Buffer.from(key.publicKey,'base64url'))}});
            if(!result.verified)throw new Error('Passkey verification failed.');
            credential={id:key.id,counter:result.authenticationInfo.newCounter};
          }
          if(!isCurrent())throw new Error('The app lock changed. Try again.');
          res.writeHead(200).end('{}');finish(null,credential);
        } catch(error) {res.writeHead(403).end('{}');finish(error);}
      });
      const timer=setTimeout(()=>finish(new Error('Passkey verification timed out.')),120000);
      server.on('error',error=>finish(error));
      server.listen(0,'127.0.0.1',()=>{
        if (finished || started !== revision || !isCurrent()) {finish(new Error('App passkey request was cancelled.'));return;}
        try {
        origin='http://localhost:'+server.address().port;
        const isolated=session.fromPartition('nileframe-app-passkey-'+token);
        isolated.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
        popup=new BrowserWindow({parent:parent(),modal:true,title:'Nileframe app lock',width:480,height:340,show:true,
          webPreferences:{session:isolated,nodeIntegration:false,contextIsolation:true,sandbox:true}});
        popup.setMenu(null);
        installPasskeySelector(isolated,{getContext:details=>!finished && isCurrent() && details.frame===popup.webContents.mainFrame ? {origin,window:popup} : undefined,
          chooseAccount:async (_context,accounts)=>accounts.find(account=>keys.some(key=>key.id===account.credentialId))?.credentialId});
        popup.webContents.setWindowOpenHandler(()=>({action:'deny'}));
        popup.webContents.on('will-navigate',event=>event.preventDefault());
        popup.on('closed',()=>finish(new Error('No passkey was used. Choose another unlock method or try again.')));
        popup.once('ready-to-show',()=>popup.show());
        void popup.loadURL(origin+'/'+token+'/').catch(error=>finish(error));
        } catch (error) {finish(error);}
      });
    });
  }
  return {register:(keys,userId)=>ceremony('register',keys,userId),authenticate:keys=>ceremony('authenticate',keys),
    cancel() {revision++;cancelCurrent?.();}};
}
module.exports={createLocalPasskeys};
