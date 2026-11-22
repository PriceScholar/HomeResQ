import {list,put,get,del} from './blob-mock';
import {readDurableInvoice,durableInvoiceRecords,writeDurableInvoice,markDurableInvoiceDeleted,durableNumbers,allDurableNumbers,reserveDurableInvoice} from './invoice-storage';
const ROOT='resqhome-office/v1/';
export const invoiceBankDefaults={"bank_payable_to":"HOME RESCUE TECHNICAL SERVICES L.L.C","bank_name":"","bank_branch":"","bank_account_number":"","bank_iban":"AE730860000009657476381","bank_swift_code":"WIOBAEADXXX","bank_address":"Etihad Airways Centre 5th Floor, Abu Dhabi, UAE"};
export const defaults={legal_name:'HOME RESCUE TECHNICAL SERVICES LLC',license_number:'1191464',phone:'+971 52 452 4295',email:'info@homerescue.ae',website:'www.resqhome.ae',location:'Al Nahda 1, Dubai, UAE',tax_rate:5,advance_percent:80,quotation_valid_days:30,tax_registration_number:'104570745000003',bank_payable_to:'HOME RESCUE TECHNICAL SERVICES L.L.C',bank_name:'',bank_branch:'',bank_account_number:'',bank_iban:'AE730860000009657476381',bank_swift_code:'WIOBAEADXXX',bank_address:'Etihad Airways Centre 5th Floor, Abu Dhabi, UAE'};
export const services=[
['AC Maintenance','Preventive inspection, filter cleaning and operational checks.'],['AC Emergency Repair','Fault diagnosis and repair of air conditioning equipment.'],['AC Installation','Installation, connection and performance testing of AC units.'],['Plumbing Services','Investigation and rectification of plumbing defects and leaks.'],['Kitchen Sink Leak Rectification','Repair and reseal leaking connections with final functional test.'],['Interior Wall Painting','Surface preparation, minor filling and two finishing coats.'],['Exterior Painting','External surface preparation and weather-resistant finishing.'],['Electrical Services','Fault diagnosis, safe repair and electrical checks.'],['LED Light Fixture Installation','Install, connect and test customer-supplied LED light fixtures.'],['Gypsum & Ceiling Works','Supply, installation and finishing of gypsum ceiling works.'],['Handyman Services','General residential maintenance and fitting repairs.'],['Home General Maintenance','Preventive and corrective maintenance across the property.'],['Wooden Work & Carpentry','Measure, supply and fit bespoke joinery and timber details.'],['Kitchen Carpentry','Kitchen cabinet and storage carpentry fabrication and installation.'],['Wardrobes & Cupboards','Custom-built wardrobes, shelving and cupboard fittings.'],['TV & Entertainment Units','Custom timber TV units and integrated entertainment fittings.']].map(([title,description])=>({title,description}));
const location=(type,id)=>`${ROOT}${type}/${id}.json`;
export async function fetchRecord(type,id){
 if(type==='documents'){
  const cloud=await readDurableInvoice(id);
  if(cloud)return cloud.deleted?null:cloud;
 }
 const result=await get(location(type,id),{access:'private',useCache:false});
 if(!result||result.statusCode===404)return null;
 if(result.statusCode!==200)throw new Error('Cloud storage returned '+result.statusCode);
 return JSON.parse(await new Response(result.stream).text());
}
export async function saveRecord(type,id,record){
 if(type==='documents'&&record.type==='invoice')await writeDurableInvoice({...record,id});
 await put(location(type,id),JSON.stringify(record),{access:'private',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'});
 return record;
}
export async function deleteRecord(type,id){
 if(type==='documents'){
  const record=await fetchRecord(type,id);
  if(record?.type==='invoice')await markDurableInvoiceDeleted(id);
 }
 await del(location(type,id));
}
export async function listRecords(type){
 let cursor,items=[],pages=0;
 do{
   const response=await list({prefix:`${ROOT}${type}/`,limit:1000,cursor});
   for(const item of response.blobs){
    const key=item.pathname.split('/').pop().replace(/\.json$/,'');
    const row=await fetchRecord(type,key); if(row)items.push(row);
   }
   cursor=response.hasMore?response.cursor:undefined;
 }while(cursor&&++pages<50);
 if(type==='documents'){
  const cloud=await durableInvoiceRecords();
  const combined=new Map(items.map(row=>[row.id,row]));
  for(const row of cloud){
   if(row.deleted){combined.delete(row.id);continue;}
   const local=combined.get(row.id);
   if(!local||String(row.updated_at||'')>=String(local.updated_at||''))combined.set(row.id,row);
  }
  return [...combined.values()];
 }
 return items;
}
export async function listIssuedNumbers(){
 let cursor,items=[],pages=0;
 do{
  const response=await list({prefix:`${ROOT}issued-numbers/`,limit:1000,cursor});
  for(const item of response.blobs||[]){
   const res=await get(item.pathname,{access:'private',useCache:false});
   if(res&&res.statusCode===200){
    try{const row=JSON.parse(await new Response(res.stream).text());items.push({pathname:item.pathname,...row});}catch{}
   }
  }
  cursor=response.hasMore?response.cursor:undefined;
 }while(cursor&&++pages<50);
 const byPath=new Map(items.map(x=>[x.pathname,x]));
 for(const row of await allDurableNumbers())byPath.set(row.pathname,row);
 return [...byPath.values()];
}
export async function restoreIssuedNumber(entry){
 const key=String(entry?.pathname||'');
 if(!/^resqhome-office\/v1\/issued-numbers\/(invoice|quotation)\/\d{4}\/\d+\.json$/.test(key))return;
 await put(key,JSON.stringify({number:String(entry.number||''),issued_at:String(entry.issued_at||new Date().toISOString())}),{access:'private',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'});
 const invoice=key.match(/issued-numbers\/invoice\/(\d{4})\/(\d+)\.json$/);
 if(invoice)await reserveDurableInvoice(invoice[1],Number(invoice[2]));
}
export async function readSettings(){try{return {...defaults,...(await fetchRecord('settings','company')||{})}}catch(e){if(String(e).includes('404'))return {...defaults};throw e}}
export async function bootstrap(){const [documents,clients,settings,expenses,payments,meta,issued_numbers]=await Promise.all([listRecords('documents'),listRecords('clients'),readSettings(),listRecords('expenses'),listRecords('payments'),fetchRecord('meta','state'),listIssuedNumbers()]);documents.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));clients.sort((a,b)=>a.name.localeCompare(b.name));expenses.sort((a,b)=>String(b.date||b.created_at).localeCompare(String(a.date||a.created_at)));payments.sort((a,b)=>String(b.date||b.created_at).localeCompare(String(a.date||a.created_at)));return {documents,clients,settings,services,expenses,payments,issued_numbers,server_mutated:Boolean(meta?.mutated),backup_count:0}}
export function validateExpense(obj){if(!obj||typeof obj!=='object')throw new Error('Invalid expense');if(!obj.invoice_id)throw new Error('Invoice ID required');if(!/^\d{4}-\d{2}-\d{2}$/.test(String(obj.date||'')))throw new Error('Valid date required (YYYY-MM-DD)');if(!String(obj.category||'').trim())throw new Error('Category required');const amount=Number(obj.amount);if(!Number.isFinite(amount)||amount<=0)throw new Error('Amount must be greater than 0');return {...obj,invoice_id:String(obj.invoice_id),invoice_number:String(obj.invoice_number||''),date:String(obj.date).slice(0,10),category:String(obj.category).trim().slice(0,100),description:String(obj.description||'').trim().slice(0,500),amount:Math.round(amount*100)/100}}
export function validatePayment(obj){if(!obj||typeof obj!=='object')throw new Error('Invalid payment');if(!obj.invoice_id)throw new Error('Invoice ID required');if(!/^\d{4}-\d{2}-\d{2}$/.test(String(obj.date||'')))throw new Error('Valid date required (YYYY-MM-DD)');const amount=Number(obj.amount);if(!Number.isFinite(amount)||amount<=0)throw new Error('Payment amount must be greater than 0');const methods=['Cash','Bank Transfer','Card','Other'];const method=methods.includes(obj.method)?obj.method:'Bank Transfer';return {...obj,invoice_id:String(obj.invoice_id),invoice_number:String(obj.invoice_number||''),date:String(obj.date).slice(0,10),amount:Math.round(amount*100)/100,method,reference:String(obj.reference||'').trim().slice(0,200)}}
export function totals(d){let subtotal=0;for(const item of (d.items||[])){subtotal+=Number(item.qty||0)*Number(item.rate||0)};subtotal=Math.round(subtotal*100)/100;const vat=Math.round(subtotal*Number(d.tax_rate??5))/100;return {subtotal:subtotal.toFixed(2),vat:vat.toFixed(2),total:(subtotal+vat).toFixed(2)}}
export function validateDoc(obj){
 if(!obj||!['invoice','quotation'].includes(obj.type))throw new Error('Invalid document type');
 if(!String(obj.client_name||'').trim())throw new Error('Client name required');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(obj.issue_date||'')))throw new Error('Invalid issue date');
 if(!Array.isArray(obj.items)||!obj.items.length||obj.items.length>80)throw new Error('Add 1–80 service lines');
 const status=obj.type==='invoice'?['draft','sent','partial','paid','cancelled']:['draft','sent','accepted','rejected','expired'];
 if(!status.includes(obj.status||'draft'))throw new Error('Invalid status');
 for(const item of obj.items){if(!String(item.title||'').trim()||!Number.isFinite(Number(item.qty))||Number(item.qty)<=0||!Number.isFinite(Number(item.rate))||Number(item.rate)<0)throw new Error('Invalid service line');if(String(item.title).length>220||String(item.description||'').length>1300)throw new Error('Service description too long')}
 return {...obj,client_name:String(obj.client_name).trim(),items:obj.items.map(i=>({title:String(i.title).trim(),description:String(i.description||''),qty:Number(i.qty),rate:Number(i.rate)})),status:obj.status||'draft',tax_rate:Math.min(100,Math.max(0,Number(obj.tax_rate??5))),advance_percent:Math.min(100,Math.max(0,Number(obj.advance_percent??80)))};
}
export function normalizeInvoiceNumber(value,year=new Date().getUTCFullYear()){
 const input=String(value??'').trim().toUpperCase();
 const full=/^\d{1,9}$/.test(input)?'RQ-INV-'+year+'-'+input.padStart(3,'0'):input;
 const match=full.match(/^RQ-INV-(\d{4})-(\d{3,9})$/);
 if(!match||Number(match[2])<1)throw Error('Invoice number must be RQ-INV-2026-510 or simply 510');
 return {number:'RQ-INV-'+match[1]+'-'+Number(match[2]),year:match[1],serial:Number(match[2])};
}
export async function reserveManualInvoiceNumber(input){
 const selected=normalizeInvoiceNumber(input);
 const docs=await listRecords('documents');
 if(docs.some(d=>d.number===selected.number))throw Error('Invoice number '+selected.number+' is already in use.');
 const issued=await listIssuedNumbers();
 if(issued.some(row=>row.number===selected.number))throw Error('Invoice number '+selected.number+' was previously issued.');
 if(!await reserveDurableInvoice(selected.year,selected.serial))throw Error('Invoice number '+selected.number+' is already reserved.');
 return selected.number;
}
async function nextDurableInvoiceNumber(){
 const year=new Date().getUTCFullYear(),prefix='RQ-INV-'+year+'-';
 const docs=await listRecords('documents');
 const issued=await listIssuedNumbers();
 let max=509;
 for(const entry of [...docs,...issued]){
  const value=String(entry.number||'');
  if(value.startsWith(prefix)){
   const n=Number(value.slice(prefix.length));
   if(Number.isSafeInteger(n))max=Math.max(max,n);
  }
 }
 for(const n of await durableNumbers(String(year)))max=Math.max(max,n);
 for(let n=max+1;n<max+1001;n++){
  if(await reserveDurableInvoice(String(year),n))return prefix+n;
 }
 throw Error('Could not allocate the next invoice number. Please retry.');
}
export async function nextNumber(type){
 if(type==='invoice')return nextDurableInvoiceNumber();
 // Separate consecutive series per document type and year; a deleted document never releases its number.
 const docs=await listRecords('documents');
 const year=new Date().getUTCFullYear();
 const prefix=type==='invoice'?'RQ-INV-':'RQ-QT-';
 const bucket=`${ROOT}issued-numbers/${type}/${year}/`;
 let max=509;
 for(const d of docs){
  if(String(d.number||'').startsWith(`${prefix}${year}-`)){
   const n=Number(String(d.number).split('-').pop());
   if(Number.isSafeInteger(n))max=Math.max(max,n);
  }
 }
 let cursor;do{
  const page=await list({prefix:bucket,limit:1000,cursor});
  for(const entry of page.blobs||[]){
   const n=Number(entry.pathname.slice(bucket.length).replace(/\.json$/,''));
   if(Number.isSafeInteger(n))max=Math.max(max,n);
  }
  cursor=page.hasMore?page.cursor:undefined;
 }while(cursor);
 // Atomic no-overwrite reservations prevent reuse after deletion and collisions on concurrent requests.
 for(let n=max+1;n<max+201;n++){
  try{
   await put(`${bucket}${n}.json`,JSON.stringify({number:`${prefix}${year}-${n}`,issued_at:new Date().toISOString()}),{
    access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'
   });
   return `${prefix}${year}-${n}`;
  }catch(e){
   if(/already.?exists|blobpreconditionfailed|precondition.?failed|409/i.test(String(e?.name||'')+' '+String(e?.message||'')))continue;
   throw e;
  }
 }
 throw Error('Could not allocate a unique document number. Please retry.');
}
