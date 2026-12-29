import {emailAuth} from '../lib/email-auth.js';
import {captureInbox,manageInbox,isInboxAction,protectInboxSave,publicInboxLedger} from '../lib/inbox.js';
import {passkeys} from '../lib/passkeys.js';
import {checkpoint,loadPoints} from '../lib/restore-points.js';
import {recordActivity} from '../lib/activity-history.js';
import { randomBytes, createHash } from 'node:crypto';
import { get, put, del, BlobPreconditionFailedError } from '@vercel/blob';

const privateBlob={access:'private',addRandomSuffix:false,contentType:'application/json'};
const hash=value=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const lifetime=7*24*60*60;
const cookie=(value,seconds)=>`__Host-saldo=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;
async function backup(owner,before,state){
 const point=checkpoint(before,state);
 await Promise.all(point.slots.map(slot=>put('restore-points/'+owner+'/'+slot,JSON.stringify(point.document),{...privateBlob,allowOverwrite:true})));
 state.lastCheckpoint=point.date;
}
async function fetchDoc(path){
 // Request the original representation so its ETag works for conditional writes.
 const r=await get(path,{access:'private',useCache:false,headers:{'Accept-Encoding':'identity'}});
 if(!r)return null;
 return {data:await new Response(r.stream).json(),version:r.blob.etag};
}
async function signIn(res,owner){
 const secret=token();
 await put('sessions/'+hash(secret),JSON.stringify({owner,until:Date.now()+lifetime*1000}),{...privateBlob,ttlDays:7});
 res.setHeader('Set-Cookie',cookie(secret,lifetime));
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const fail=(status,error)=>res.status(status).json({error});
 try{
  if(!['GET','POST'].includes(req.method))return fail(405,'Unsupported method.');
  if(req.method==='POST'&&req.body?.action==='inboxCapture')return await captureInbox({req,res,fetchDoc,put,privateBlob,fail,backup});
  if(req.method==='POST'&&(req.headers.origin!=='https://'+req.headers.host||!req.headers['content-type']?.startsWith('application/json')))return fail(403,'Open Saldo to make changes.');
  const body=req.body||{},op=req.method==='GET'?'load':body.action;
  const keyFlow=owner=>passkeys({req,res,op,owner,fetchDoc,put,privateBlob,hash,token,signIn});
  if(op==='authenticateOptions'||op==='authenticateFinish')return await keyFlow(null);
  const emailFlow=owner=>emailAuth({body,owner,action:op,res,fail,fetchDoc,put,privateBlob,hash,signIn});
  if(op==='emailLogin')return await emailFlow(null);
  if(op==='create'||op==='login'){
   const key=body.key;
   if(!valid(key))return fail(400,'Enter a valid Saldo account key.');
   const owner=hash('saldo-account:'+key),path='ledgers/'+owner;
   if(op==='create'){
    await put(path,JSON.stringify({accounts:[],entries:[]}),privateBlob);
   }else if(!await fetchDoc(path))return fail(401,'Account key was not recognized.');
   await signIn(res,owner);return res.json({ok:true});
  }
  const secret=req.cookies?.['__Host-saldo'];
  if(!valid(secret))return fail(401,'Sign in to your account.');
  const path='sessions/'+hash(secret);
  if(op==='logout'){await del(path);res.setHeader('Set-Cookie',cookie('',0));return res.json({ok:true})}
  const session=await fetchDoc(path);
  if(!session||session.data.until<=Date.now())return fail(401,'Your session expired. Sign in again.');
  if(op==='registerOptions'||op==='registerFinish')return await keyFlow(session.data.owner);
  if(op==='emailLink')return await emailFlow(session.data.owner);
  const owner=session.data.owner;
  const ledger='ledgers/'+owner;
  if(op==='restorePoints'){
   if(body.owner!==owner)return fail(409,'Sign in to the original ledger to access its backups.');
   const result=await loadPoints(owner,body.slot,fetchDoc);
   return result?res.json(result):fail(404,'This restore point is unavailable.');
  }
  if(isInboxAction(op))return await manageInbox({req,res,owner,fetchDoc,put,privateBlob,fail,backup});
  if(op==='load'){
   const doc=await fetchDoc(ledger);
   if(!doc)return fail(404,'Your ledger could not be found.');
   return res.json({data:publicInboxLedger(doc.data),version:doc.version,owner});
  }
  if(op!=='save')return fail(400,'Unknown action.');
  if(body.owner!==session.data.owner)return fail(409,'The signed-in account changed. Reload Saldo.');
  if(typeof body.version!=='string'||!body.version||!Array.isArray(body.data?.accounts)||!Array.isArray(body.data?.entries))return fail(400,'Invalid ledger.');
  const canonical=await fetchDoc(ledger);
  if(!canonical||canonical.version!==body.version)return fail(409,'The ledger changed before this save could finish. Try saving again.');
  const state=protectInboxSave(body.data,canonical.data);
  const activityHistory=recordActivity(canonical.data,state);
  if(Buffer.byteLength(JSON.stringify(state))>2000000)return fail(413,'Ledger exceeds the 2 MB account limit.');
  await backup(owner,canonical.data,state);
  const json=JSON.stringify(state);
  if(Buffer.byteLength(json)>2000000)return fail(413,'Ledger exceeds the 2 MB account limit.');
  const saved=await put(ledger,json,{...privateBlob,allowOverwrite:true,ifMatch:body.version});
  return res.json({version:saved.etag,activityHistory});
 }catch(e){
  if(e instanceof BlobPreconditionFailedError)return fail(409,'The ledger changed before this save could finish. Try saving again.');
  return fail(503,'Account storage is unavailable. Try again shortly.');
 }
}
