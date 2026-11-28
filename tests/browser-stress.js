// Real browser sessions against the Java backend. Explicit invocation only.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const {chromium}=require('playwright');
const base=new URL(process.env.STRESS_URL||'http://127.0.0.1:8080');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Only loopback is allowed');
assert.equal(process.env.STRESS_ISOLATED,'yes','Disposable database confirmation required');
const report={startedAt:new Date().toISOString(),scope:'20 isolated browser contexts against real Java and PostgreSQL; no API mocks',sessions:[],failures:[]};
const run=Date.now().toString(36);let browser;
async function api(method,url,body){const r=await fetch(new URL(url,base),{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});assert.ok(r.ok,`${method} ${url}: ${r.status} ${await r.clone().text()}`);return r.json();}
async function ready(page){await page.waitForFunction(()=>document.querySelector('#app h1')&&!document.querySelector('#app').hasAttribute('aria-busy'));assert.equal(await page.locator('#app .operation-error').count(),0);assert.doesNotMatch(await page.locator('#app h1').innerText(),/Não foi possível/);}
async function main(){
 const health=await api('GET','/actuator/health');assert.equal(health.status,'UP');
 const unit=await api('POST','/api/v1/units',{name:`BROWSER STRESS ${run}`,address:'Descartável'});report.unit=unit;
 const prefix=`/api/v1/units/${unit.id}`;
 const persons=await Promise.all(Array.from({length:20},(_,n)=>api('POST',prefix+'/people',{category:'Responsável',name:`Browser ${run} ${n}`,email:'',phone:'000',birth:'1990-01-01',education:'',contract:''})));
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH==='/usr/bin/chromium'&&!fs.existsSync('/usr/lib/chromium/chromium')?'/tmp/chromium':process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 await Promise.all(persons.map(async(person,n)=>{const start=performance.now();const context=await browser.newContext({acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(60000);const errors=[];let requests=0;
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().includes('/api/v1/')){requests++;if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)}});
 try{
  // Exercise current working-tree frontend while the same isolated Java process stays under load.
  await context.route('**/app.js*',route=>route.fulfill({path:path.join(__dirname,'..','app.js'),contentType:'application/javascript'}));
  await context.route('**/style.css*',route=>route.fulfill({path:path.join(__dirname,'..','style.css'),contentType:'text/css'}));
  await context.route('**/api/v1/**',async route=>{
    if(new URL(route.request().url()).origin!==base.origin){errors.push('External API blocked: '+route.request().url());await route.abort('blockedbyclient');return;}
    await route.continue();
  });
  await context.addInitScript(({id,origin})=>{localStorage.setItem('asu-unit',String(id));localStorage.setItem('asu-api-url',origin);},{id:unit.id,origin:base.origin});
  await page.goto(base.origin+`/#pessoas?person=${person.id}&edit=1`);await ready(page);
  const phone=`browser-${n}-${run}`;
  await page.locator('#person-form [name="phone"]').fill(phone);
  const saved=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith(`/people/${person.id}`));
  await page.locator('#person-form button').click();assert.equal((await saved).status(),200);
  await page.waitForFunction(()=>document.querySelector('#toast')?.textContent==='Pessoa salva.');await ready(page);
  assert.equal((await api('GET',prefix+`/people/${person.id}`)).phone,phone);
  for(const route of ['matriculas','materiais','almoxarifado','emprestimos','resultados']){
   await page.goto(base.origin+'/#'+route);await ready(page);
  }
  await page.goto(base.origin+'/#matriculas');await ready(page);
  const downloadPromise=page.waitForEvent('download');await page.locator('[data-enrollment-report]').click();const download=await downloadPromise;assert.equal(await download.failure(),null);
  const csv=fs.readFileSync(await download.path(),'utf8');for(const text of ['Unidade','Usuário',unit.name,'Data','Horário'])assert.ok(csv.includes(text),`CSV missing ${text}`);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({media:'print'});
  const header=page.locator('.print-report-header');assert.equal(await header.isVisible(),true);
  const metadata=await header.innerText();for(const text of ['Matrículas',unit.name,'Não identificado','Data de emissão','Horário de emissão','Identificador da emissão'])assert.ok(metadata.includes(text),`Print missing ${text}`);
  assert.equal(await page.locator('.sidebar').isVisible(),false);for(const omitted of await page.locator('.print-omit').all())assert.equal(await omitted.isVisible(),false);
  if(n===0){fs.mkdirSync('artifacts',{recursive:true});await page.screenshot({path:'artifacts/browser-report-sample.png',fullPage:true});}
  // PDF generation fires the browser's actual print lifecycle, including beforeprint.
  const pdf=await page.pdf({format:'A4',printBackground:true});assert.ok(pdf.length>1000);
  if(n===0)fs.writeFileSync('artifacts/browser-report-sample.pdf',pdf);
  assert.deepEqual(errors,[]);report.sessions.push({session:n,ok:true,requests,ms:performance.now()-start,pdfBytes:pdf.length});
 }catch(e){report.failures.push({session:n,error:e.stack||e.message,errors});report.sessions.push({session:n,ok:false,requests,ms:performance.now()-start});}
 finally{await context.close();}
 }));
 report.persistedPeople=(await api('GET',prefix+'/people')).length;assert.equal(report.persistedPeople,20);
}
main().catch(e=>report.failures.push({error:e.stack||e.message})).finally(async()=>{await browser?.close();report.finishedAt=new Date().toISOString();const file=path.resolve(process.env.BROWSER_STRESS_OUTPUT||'artifacts/browser-stress.json');fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(report.failures.length)process.exitCode=1;});
