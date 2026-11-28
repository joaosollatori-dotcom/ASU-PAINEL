// Real HTTP load; deliberately excluded from npm test. Never targets production.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {performance} = require('node:perf_hooks');
const os = require('node:os');

const base = new URL(process.env.STRESS_URL || 'http://127.0.0.1:8080');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Stress is restricted to loopback');
assert.equal(process.env.STRESS_ISOLATED, 'yes', 'Set STRESS_ISOLATED=yes only with a disposable local database');
const run = Date.now().toString(36);
const output = path.resolve(process.env.STRESS_OUTPUT || 'artifacts/stress-' + run + '.json');
const report = {run, startedAt: new Date().toISOString(), base: base.origin, runtime: process.version,
  machine: {platform:os.platform(),arch:os.arch(),cpus:os.cpus().length,totalMemoryBytes:os.totalmem()},
  scope: 'Real Java HTTP backend with disposable PostgreSQL; closed-loop concurrent workers; not a production capacity certification', phases: [], assertions: [], failures: []};
let unit, prefix, people = [], item, expectedBalance = 1000000, expectedMovements = 1;
const lastPhone = new Map();

async function request(method, url, body, expected = [200], metric) {
  const start = performance.now();
  let status = 0, text = '', error;
  try {
    const response = await fetch(new URL(url, base), {method,
      headers: body === undefined ? {} : {'Content-Type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000)});
    status = response.status; text = await response.text();
    if (!expected.includes(status)) error = `Unexpected HTTP ${status}: ${text.slice(0, 250)}`;
  } catch (e) { error = e.message; }
  if (metric) {
    metric.times.push(performance.now() - start);
    metric.statuses[status] = (metric.statuses[status] || 0) + 1;
    if (error) {metric.errors++; if (metric.examples.length < 8) metric.examples.push({method, url, error});}
  }
  if (error) {const failure = new Error(`${method} ${url}: ${error}`);failure.measured=!!metric;throw failure;}
  return {status, text, json: () => JSON.parse(text)};
}
async function json(method, url, body, expected = [200]) { return (await request(method, url, body, expected)).json(); }
function check(name, actual, expected) {
  const ok = Object.is(actual, expected); report.assertions.push({name, actual, expected, ok});
  if (!ok) report.failures.push(name);
}
async function phase(name, concurrency, total, operation) {
  const metric = {name, concurrency, total, errors: 0, statuses: {}, times: [], examples: []};
  const start = performance.now(); let next = 0;
  await Promise.all(Array.from({length: concurrency}, async (_, worker) => {
    while (next < total) {const i = next++; try {await operation(i, worker, metric);} catch (e) {
      // HTTP errors already counted. Assertion failures must also fail the phase.
      if (!e.measured) {
        metric.errors++; if (metric.examples.length < 8) metric.examples.push({error: e.message});
      }
    }}
  }));
  metric.seconds = (performance.now() - start) / 1000;
  metric.requests = metric.times.length; metric.requestsPerSecond = metric.requests / metric.seconds;
  metric.times.sort((a,b) => a-b);
  for (const p of [50,95,99]) metric['p'+p+'Ms'] = metric.times[Math.max(0, Math.ceil(metric.times.length*p/100)-1)] || 0;
  delete metric.times; report.phases.push(metric);
  if (metric.errors) report.failures.push(name);
  console.log(JSON.stringify(metric));
  return metric;
}
const personInput = (n, phone = '000') => ({category: 'Aluno', name: `STRESS ${run} pessoa ${n}`, email: '', phone, birth: '2010-01-01', education: '', contract: ''});

async function main() {
  const health = await json('GET', '/actuator/health'); assert.equal(health.status, 'UP');
  unit = await json('POST', '/api/v1/units', {name: `STRESS ${run}`, address: 'Base descartável'}, [201]);
  report.unit = unit; prefix = `/api/v1/units/${unit.id}`;
  for (let i = 0; i < 1000; i++) people.push(await json('POST', prefix+'/people', personInput(i), [201]));
  item = await json('POST', prefix+'/stock/items', {name:'Alimento stress', code:run, measure:'kg'}, [201]);
  await request('POST', prefix+'/stock/movements', {item:item.id,direction:'Entrada',quantity:expectedBalance}, [201]);
  const year = await json('POST', prefix+'/academic/years', {name:'2026', periods:4, minGrade:6, minAttendance:75}, [201]);
  const schoolClass = await json('POST', prefix+'/academic/classes', {year:year.id,name:'Stress',course:'Informática',shift:'Tarde',capacity:200,evaluationMode:'Notas'}, [201]);
  for (let i = 0; i < 200; i++) await request('POST', prefix+'/enrollments', {student:people[i].id,schoolClass:schoolClass.id,origin:'Stress'}, [201]);
  const book = await json('POST', prefix+'/library/books', {name:'Obra stress',author:'Sintético'}, [201]);
  const copy = await json('POST', prefix+'/library/copies', {book:book.id,name:'Único'}, [201]);
  const dueOn = new Date(Date.now()+86400000*30).toISOString().slice(0,10);
  const loanIds = [];
  await phase('100 empréstimos disputando um exemplar', 100, 100, async (_,__, m) => {
    const r = await request('POST', prefix+'/library/loans', {copy:copy.id,student:people[0].id,dueOn}, [201,409,422], m);
    if (r.status===201) loanIds.push(r.json().id);
  });
  check('Um único empréstimo aceito por exemplar', loanIds.length, 1);
  if (loanIds.length) {
    let returned = 0;
    await phase('100 devoluções simultâneas do mesmo empréstimo',100,100,async (_,__,m) => {
      const r=await request('POST',prefix+`/library/loans/${loanIds[0]}/return`,undefined,[200,404,409,422],m);
      if(r.status===200) returned++;
    });
    // Existing contract accepts exactly one transition; repeat rejection is expected.
    check('Uma devolução altera o empréstimo', returned, 1);
    check('Nenhum empréstimo aberto após devolução', (await json('GET',prefix+'/library/loans?openOnly=true')).length, 0);
  }
  let totalEdits = 0;
  const profile=process.env.STRESS_PROFILE||'massive';
  assert.ok(['massive','standard'].includes(profile),'STRESS_PROFILE must be massive or standard');
  report.profile=profile;
  const stages=[[10,1000],[50,2000],[100,4000],[200,8000]];
  if(profile==='massive')stages.push([500,20000],[1000,30000],[200,20000]);
  for (const [concurrency,total] of stages) {
    await phase('Carga mista '+concurrency, concurrency, total, async (i,worker,m) => {
      switch(i%10) {
        case 0: await request('GET', '/api/v1/dashboard', undefined,[200],m); break;
        case 1: await request('GET',prefix+'/people?query=STRESS',undefined,[200],m); break;
        case 2: case 3: {
          const direction=i%10===2?'Entrada':'Saída';
          await request('POST',prefix+'/stock/movements',{item:item.id,direction,quantity:0.125,note:`${run}-${concurrency}-${i}`},[201],m);
          expectedBalance += direction==='Entrada'?0.125:-0.125; expectedMovements++; break;
        }
        case 4: {
          const phone=`${concurrency}-${i}`;
          await request('PUT',prefix+`/people/${people[worker].id}`,personInput(worker,phone),[200],m);
          lastPhone.set(people[worker].id,phone);totalEdits++;break;
        }
        case 5: {
          const csv=await request('GET',prefix+'/enrollments/report.csv',undefined,[200],m);
          assert.match(csv.text,/Unidade/);assert.match(csv.text,/Usuário/);assert.match(csv.text,/STRESS/);
          const rows=csv.text.replace(/^\uFEFF/,'').trimEnd().split('\r\n');
          const dataHeader=rows.findIndex(row=>row.startsWith('"ID";"Aluno";'));
          assert.ok(dataHeader>0,'CSV data header exists');
          assert.equal(rows.length-dataHeader-1,200,'All 200 enrollment rows exported');
          assert.ok(rows.some(row=>row.startsWith('"Total de registros";"200";')),'Metadata row count matches');break;
        }
        case 6: await request('GET',prefix+'/stock/items',undefined,[200],m);break;
        case 7: await request('GET',prefix+'/library/copies',undefined,[200],m);break;
        case 8: await request('GET',prefix+'/enrollments',undefined,[200],m);break;
        case 9: await request('GET',prefix+'/academic/classes',undefined,[200],m);break;
      }
    });
  }
  report.acceptedEdits=totalEdits;
  const finalItem=(await json('GET',prefix+'/stock/items')).find(i=>i.id===item.id);
  check('Saldo corresponde a todas entradas e saídas confirmadas',Number(finalItem.balance),expectedBalance);
  const movements=await json('GET',prefix+'/stock/movements');
  check('Número de movimentos persistidos',movements.filter(v=>v.item===item.id).length,expectedMovements);
  const finalPeople=await json('GET',prefix+'/people');
  check('1000 pessoas preservadas após edição em massa',finalPeople.length,1000);
  check('Última edição confirmada de cada pessoa foi preservada',finalPeople.filter(p=>lastPhone.has(p.id)&&p.phone!==lastPhone.get(p.id)).length,0);
  check('200 matrículas preservadas',(await json('GET',prefix+'/enrollments')).length,200);
  const scarce=await json('POST',prefix+'/stock/items',{name:'Saldo limitado',code:'limited-'+run,measure:'un'},[201]);
  await request('POST',prefix+'/stock/movements',{item:scarce.id,direction:'Entrada',quantity:10},[201]);
  let accepted=0;
  await phase('100 baixas disputando saldo de 10',100,100,async (_,__,m)=>{
    const r=await request('POST',prefix+'/stock/movements',{item:scarce.id,direction:'Saída',quantity:1},[201,422],m);
    if(r.status===201)accepted++;
  });
  check('Exatamente 10 baixas aceitas',accepted,10);
  check('Saldo nunca ultrapassa o disponível',Number((await json('GET',prefix+'/stock/items')).find(i=>i.id===scarce.id).balance),0);
  await phase('Recuperação após pico',1,50,async (_,__,m)=>{
    const health=await request('GET','/actuator/health',undefined,[200],m);assert.equal(health.json().status,'UP');
  });
}

main().catch(error=>{report.failures.push(error.stack);console.error(error);}).finally(()=>{
  report.finishedAt=new Date().toISOString();report.ok=report.failures.length===0;
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  console.log(`Report: ${output}; passed: ${report.ok}`);if(!report.ok)process.exitCode=1;
});
