// Invoice-only durable ledger. No quotation or shared record storage is changed.
// Documents are AES-256-GCM encrypted even when using a public Vercel Blob store.
import {get as blobGet,put as blobPut,list as blobList} from '@vercel/blob';
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
const ROOT='resqhome-office/invoice-ledger-v1/';
const ACCESS='private'; // RESQHOME's existing Vercel Blob store is private; never request public access.
const documentKey=id=>ROOT+'documents/'+id+'.json';
const numberPrefix=year=>ROOT+'issued/'+year+'/';
function key(){
 const secret=process.env.SESSION_SECRET;
 if(!secret||secret.length<16)throw Error('SESSION_SECRET is required for secure invoice storage');
 return createHash('sha256').update('resqhome-invoice-ledger-v1:'+secret).digest();
}
function encrypt(record){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
 const data=Buffer.concat([cipher.update(JSON.stringify(record),'utf8'),cipher.final()]);
 return JSON.stringify({v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});
}
function decrypt(input){
 const p=JSON.parse(input);
 if(p.v!==1||!p.iv||!p.tag||!p.data)throw Error('Invalid secure invoice data');
 const c=createDecipheriv('aes-256-gcm',key(),Buffer.from(p.iv,'base64'));
 c.setAuthTag(Buffer.from(p.tag,'base64'));
 return JSON.parse(Buffer.concat([c.update(Buffer.from(p.data,'base64')),c.final()]).toString('utf8'));
}
function ready(){
 if(!process.env.BLOB_READ_WRITE_TOKEN)throw Error('Cloud invoice numbering requires BLOB_READ_WRITE_TOKEN in Vercel');
}
async function paths(prefix){
 ready();const found=[];let cursor;
 do{
  const response=await blobList({prefix,limit:1000,cursor});
  for(const b of response.blobs||[])found.push(b.pathname);
  cursor=response.hasMore?response.cursor:undefined;
 }while(cursor);
 return found;
}
async function read(pathname){
 ready();const result=await blobGet(pathname,{access:ACCESS,useCache:false});
 if(!result||result.statusCode===404)return null;
 if(result.statusCode!==200||!result.stream)throw Error('Cloud invoice storage unavailable');
 return decrypt(await new Response(result.stream).text());
}
export async function readDurableInvoice(id){return read(documentKey(id))}
export async function durableInvoiceRecords(){
 const list=await paths(ROOT+'documents/');
 const rows=await Promise.all(list.map(read));
 return rows.filter(Boolean);
}
export async function writeDurableInvoice(record){
 if(record.type!=='invoice')throw Error('Invoice-only storage');
 ready();await blobPut(documentKey(record.id),encrypt(record),{access:ACCESS,addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'});
}
export async function markDurableInvoiceDeleted(id){
 ready();await blobPut(documentKey(id),encrypt({id,type:'invoice',deleted:true}),{access:ACCESS,addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'});
}
export async function durableNumbers(year){
 const p=numberPrefix(year),result=new Set();
 for(const path of await paths(p)){
  const suffix=path.slice(p.length);
  if(/^\d+\.json$/.test(suffix))result.add(Number(suffix.slice(0,-5)));
 }
 return result;
}
export async function allDurableNumbers(){
 const result=[];
 for(const pathname of await paths(ROOT+'issued/')){
  const m=pathname.slice((ROOT+'issued/').length).match(/^(\d{4})\/(\d+)\.json$/);
  if(m)result.push({pathname:'resqhome-office/v1/issued-numbers/invoice/'+m[1]+'/'+m[2]+'.json',number:'RQ-INV-'+m[1]+'-'+m[2],issued_at:''});
 }
 return result;
}
export async function reserveDurableInvoice(year,n){
 ready();
 const number='RQ-INV-'+year+'-'+n;
 try{
  await blobPut(numberPrefix(year)+n+'.json',encrypt({number,issued_at:new Date().toISOString()}),{access:ACCESS,addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'});
  return true;
 }catch(e){
  const err=String(e?.name||'')+' '+String(e?.message||'');
  if(/already.?exists|precondition|conflict|409/i.test(err))return false;
  throw e;
 }
}
