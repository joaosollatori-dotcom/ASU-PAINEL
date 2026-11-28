const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let server,browser,page,base,writes,errors;
const people=[{id:1,unit:1,name:'Nome igual',birth:'2010-01-02',category:'Aluno',phone:'',email:''},{id:2,unit:1,name:'Nome igual',birth:'2011-03-04',category:'Aluno',phone:'',email:''}];
const years=[{id:10,unit:1,name:'2026',periods:4,minGrade:6,minAttendance:75}];
const classes=[{id:20,unit:1,year:10,yearName:'2026',name:'Grupo A',course:'Matemática',stage:'',grade:'',shift:'Tarde',capacity:10,occupied:1,available:9}];
const enrollment={id:30,unit:1,student:2,studentName:'Nome igual',schoolClass:20,className:'Grupo A',year:10,yearName:'2026',origin:'Presencial',status:'Ativa',documentStatus:'Pendente',notes:'Preservar',financialStatus:'Não informado'};
const doc={id:40,student:2,documentType:'Identificação',displayName:'Documento',fileName:'arquivo.pdf',sizeBytes:100,version:1,status:'Entregue',notes:'Preservar',enrollment:30};
before(async()=>{
  server=http.createServer((req,res)=>{const name=req.url==='/'?'index.html':req.url.split('?')[0].slice(1);const file=path.join(__dirname,'..',name);if(!fs.existsSync(file)){res.writeHead(404).end();return;}res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();server?.close();});
beforeEach(async()=>{
  if(page)await page.close();page=await browser.newPage();writes=[];errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/v1/**',async route=>{
    const req=route.request(),url=new URL(req.url()),endpoint=url.pathname,unit=Number(endpoint.split('/')[4]);
    let result=[];if(req.method()!=='GET'){writes.push({path:endpoint,body:req.postData()});result={id:99,token:'test-token'};}
    else if(endpoint==='/api/v1/units')result=[{id:1,name:'Unidade A'},{id:2,name:'Unidade B'}];
    else if(endpoint==='/api/v1/dashboard')result={totals:{students:200,classes:30,activeEnrollments:400,subjectsWithoutTeacher:20},units:[{id:1,name:'Unidade A',students:2,classes:1,active_enrollments:1,subjects_without_teacher:0},{id:2,name:'Unidade B',students:0,classes:0,active_enrollments:0,subjects_without_teacher:0}]};
    else if(unit===2)result=[];
    else if(endpoint.endsWith('/versions'))result=[];
    else if(/\/students\/\d+\/documents$/.test(endpoint))result=[doc];
    else if(/\/students\/\d+$/.test(endpoint)){const student=people.find(item=>item.id===Number(endpoint.split('/').at(-1)));result={student,guardians:[]};}
    else if(endpoint.endsWith('/students')||endpoint.endsWith('/people'))result=people;
    else if(endpoint.endsWith('/required-documents'))result=[{id:1,name:'Identificação',required:true,active:true,appliesTo:'Aluno'}];
    else if(endpoint.endsWith('/academic/years'))result=years;
    else if(endpoint.endsWith('/academic/classes'))result=classes;
    else if(endpoint.endsWith('/academic/subjects'))result=[{id:50,schoolClass:20,name:'Matemática',teacherName:'Educador'}];
    else if(endpoint.endsWith('/enrollments'))result=[enrollment];
    else if(endpoint.endsWith('/stock/items'))result=[{id:60,name:'Arroz',measure:'kg',code:'ARZ',balance:10.5}];
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
  });
});
async function open(hash){await page.goto(base+'/#'+hash);await page.locator('#app[aria-busy]').waitFor({state:'detached'});assert.deepEqual(errors,[]);}
async function go(hash){await page.evaluate(value=>location.hash=value,hash);await page.waitForFunction(()=>!document.querySelector('#app').hasAttribute('aria-busy'));await page.waitForTimeout(80);assert.deepEqual(errors,[]);}
test('ficha mantém pessoa nos documentos e distingue homônimos',async()=>{
  await open('alunos?student=2');await page.locator('#app a[href="#documentos-aluno?student=2"]').click();await page.locator('#document-form').waitFor();
  assert.equal(await page.locator('#document-form').getAttribute('data-student'),'2');assert.equal(await page.locator('#student-document-filter select').inputValue(),'2');
  assert.match(await page.locator('#app h1').innerText(),/cód. 2/);
  const options=await page.locator('#student-document-filter option').allTextContents();assert.notEqual(options[1],options[2]);
  await page.locator('#student-document-filter select').selectOption('1');await page.waitForFunction(()=>document.querySelector('#document-form')?.dataset.student==='1');
  assert.match(await page.locator('#app h1').innerText(),/cód. 1/);
});
test('documentos não escolhem uma pessoa automaticamente',async()=>{await open('documentos-aluno');assert.equal(await page.locator('#document-form').count(),0);assert.equal(await page.locator('#student-document-filter select').inputValue(),'');});
test('troca de unidade limpa participante e indicadores usam unidade',async()=>{
  await open('alunos?student=2');await page.locator('#unit-picker').selectOption('2');await page.waitForFunction(()=>!location.hash.includes('student='));await page.locator('#app h1').filter({hasText:'Participantes'}).waitFor();
  assert.doesNotMatch(await page.locator('#app').innerText(),/Servidor indisponível/);
  await go('inicio');assert.deepEqual(await page.locator('.metric strong').allTextContents(),['0','0','0','0']);
});
test('cancelar navegação preserva cadastro sem autorização pré-marcada',async()=>{
  await open('alunos?new=1');assert.equal(await page.locator('[name="motherPickup"]').isChecked(),false);
  await page.locator('[name="name"]').fill('Rascunho');page.once('dialog',dialog=>dialog.dismiss());await page.locator('#main-nav a[href="#pessoas"]').click();
  await page.waitForFunction(()=>location.hash==='#alunos?new=1');assert.equal(await page.locator('[name="name"]').inputValue(),'Rascunho');
});
test('cancelar análise não escreve; editar matrícula omite campos não editados',async()=>{
  await open('matriculas');let count=0;page.on('dialog',dialog=>{count++;return dialog.accept(count===1?'Origem nova':count===2?'Ativa':'Completo');});
  await page.locator('[data-edit-enrollment]').click();await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('alterada'));
  const body=JSON.parse(writes.find(write=>write.path.endsWith('/enrollments/30')).body);assert.equal('notes' in body,false);assert.equal('financialStatus' in body,false);assert.equal(count,3);
});
test('cancelar edição de documento não grava',async()=>{await open('documentos-aluno?student=2');page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-edit-document]').click();assert.equal(writes.length,0);});
test('diário limita etapas; biblioteca vazia bloqueia empréstimo',async()=>{
  await open('diario?class=20');assert.equal(await page.locator('[name="period"] option').count(),4);assert.match(await page.locator('#app').innerText(),/não possui inscrições ativas/);
  await go('emprestimos');assert.equal(await page.locator('#loan-form button').isDisabled(),true);assert.equal(await page.locator('[name="dueOn"]').inputValue(),'');
});
test('estoque aceita frações e identifica destinatário deliberadamente',async()=>{
  await open('almoxarifado');assert.equal(await page.locator('[name="quantity"]').getAttribute('step'),'0.001');
  await page.locator('[name="purpose"]').selectOption('Distribuição');assert.equal(await page.locator('#movement-form [name="direction"]').inputValue(),'Saída');
  assert.equal(await page.locator('[name="person"]').getAttribute('required'),'');await page.locator('[name="recipientType"]').selectOption('Evento');assert.equal(await page.locator('[name="recipientReference"]').getAttribute('required'),'');
});
test('presença começa não registrada e salva por encontro com observação',async()=>{
  await page.route('**/meetings*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:70,date:'2026-11-28',topic:'Encontro'}])}));
  await page.route('**/meetings/70/attendance',route=>{
    if(route.request().method()==='PUT'){writes.push({path:route.request().url(),body:route.request().postData()});}
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{enrollment:30,studentName:'Participante',status:'Não registrada',notes:''}])});
  });
  await open('encontros?class=20&meeting=70');assert.equal(await page.locator('[name="status_30"]').inputValue(),'Não registrada');
  await page.locator('[name="status_30"]').selectOption('Presente');await page.locator('[name="notes_30"]').fill('Acompanhamento');await page.locator('#attendance-form button').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Chamada salva.');assert.deepEqual(JSON.parse(writes[0].body).entries,[{enrollment:30,status:'Presente',notes:'Acompanhamento'}]);
});
test('atividade sem notas conduz a encontros e não apresenta boletim',async()=>{
  await page.route('**/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(classes.map(item=>({...item,evaluationMode:'Frequência'})))}));
  await open('resultados?class=20');assert.match(await page.locator('#app').innerText(),/Não há resultado classificatório/);assert.equal(await page.locator('#app a[href="#encontros?class=20"]').count(),1);
});
test('pendência de documento não exige arquivo fictício',async()=>{
  await open('documentos-aluno?student=2');const responses=['Não entregue','Aguardando entrega'];page.on('dialog',dialog=>dialog.accept(responses.shift()));
  await page.locator('[data-expectation]').click();await page.waitForTimeout(100);
  const write=writes.find(item=>item.path.endsWith('/document-expectations'));assert.ok(write);assert.equal(JSON.parse(write.body).status,'Não entregue');
});
test('saúde distingue desconhecimento e ausência declarada',async()=>{
  await open('alunos?new=1');assert.equal(await page.locator('[name="allergiesState"]').inputValue(),'Não informado');assert.equal(await page.locator('[name="allergies"]').isDisabled(),true);
  await page.locator('details').filter({has:page.locator('[name="allergiesState"]')}).locator('summary').click();await page.locator('[name="allergiesState"]').selectOption('Descrição informada');assert.equal(await page.locator('[name="allergies"]').isDisabled(),false);
});
test('todas as áreas abrem sem erro de execução',async()=>{
 await open('inicio');
 for(const route of ['unidades','pessoas','alunos','prematriculas','matriculas','documentos-aluno','uniformes','config-matriculas','anos','turmas','disciplinas','encontros','diario','resultados','acervo','exemplares','emprestimos','materiais','almoxarifado','conexao']){
  await go(route);assert.equal(await page.locator('#app .operation-error').count(),0,route);assert.doesNotMatch(await page.locator('#app h1').innerText(),/Não foi possível/);assert.deepEqual(errors,[],route);
 }
 if(process.env.ASU_SCREENSHOT){await go('alunos?student=2');await page.screenshot({path:process.env.ASU_SCREENSHOT,fullPage:true});}
});
test('cancelar análise de inscrição interrompe a operação',async()=>{
 await page.route('**/enrollment-applications',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:90,year:10,studentName:'Participante',kind:'Nova matrícula',yearName:'2026',guardianName:'Contato',guardianPhone:'',status:'Recebida'}])}));
 await open('prematriculas');page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-application-status]').first().click();assert.equal(writes.length,0);
});
test('gerar convite não registra envio por email ou WhatsApp',async()=>{
 await page.route('**/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([...classes,{...classes[0],id:21,year:11,yearName:'2027',name:'Grupo B'}])}));
 await open('matriculas');await page.locator('details').filter({has:page.locator('#invitation-form')}).locator('summary').click();await page.locator('#invitation-form [name="enrollment"]').selectOption('30');await page.locator('#invitation-form [name="destinationClass"]').selectOption('21');page.once('dialog',dialog=>dialog.accept());await page.locator('#invitation-form button').click();await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Link gerado'));
 assert.equal(writes.filter(write=>write.path.endsWith('/sent')).length,0);assert.equal(writes.filter(write=>write.path.endsWith('/reenrollment-invitations')).length,1);
});
test('pré-inscrição admite responsável com vínculo diferente de mãe e pai',async()=>{
 await open('prematriculas');await page.locator('details').evaluateAll(nodes=>nodes.forEach(node=>node.open=true));
 await page.locator('#application-form [name="year"]').selectOption('10');await page.locator('#application-form [name="name"]').fill('Participante');await page.locator('#application-form [name="birth"]').fill('2010-01-02');await page.locator('[name="otherRelationship"]').fill('Avó');await page.locator('[name="otherName"]').fill('Responsável indicado');await page.locator('#application-form button').click();await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Inscrição recebida.');
 const write=writes.find(item=>item.path.endsWith('/enrollment-applications'));const guardian=JSON.parse(write.body).student.additionalGuardians[0];assert.equal(guardian.relationship,'Avó');assert.equal(guardian.person.authorizedPickup,false);
});
test('sidebar abre sanfonas por teclado e acompanha a página ativa',async()=>{
 await open('inicio');
 const project=page.getByRole('button',{name:'Projeto',exact:true});const library=page.getByRole('button',{name:'Biblioteca',exact:true});
 assert.equal(await project.getAttribute('aria-expanded'),'true');
 await library.focus();await library.press('Enter');assert.equal(await library.getAttribute('aria-expanded'),'true');assert.equal(await project.getAttribute('aria-expanded'),'false');
 assert.equal(await page.locator('#nav-panel-0').getAttribute('inert'),'');
 await library.press('Enter');assert.equal(await library.getAttribute('aria-expanded'),'false');
 await library.press('Enter');await page.locator('#main-nav a[href="#acervo"]').click();await page.locator('#app h1').filter({hasText:'Obras'}).waitFor();
 assert.equal(await page.locator('#main-nav a[aria-current="page"]').getAttribute('href'),'#acervo');
 await page.reload();await page.locator('#app h1').filter({hasText:'Obras'}).waitFor();assert.equal(await page.getByRole('button',{name:'Biblioteca',exact:true}).getAttribute('aria-expanded'),'true');
 assert.equal(writes.length,0);
});
test('CSV preserva participante e busca da lista; impressão identifica contexto e registros visíveis',async()=>{
  await open('matriculas?student=2');
  const report=page.locator('[data-enrollment-report]');
  assert.equal(new URL(await report.getAttribute('href')).searchParams.get('student'),'2');
  const search=page.locator('.list-search input').first();
  await search.fill('Nome igual');
  assert.equal(new URL(await report.getAttribute('href')).searchParams.get('search'),'Nome igual');
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  const header=page.locator('.print-report-header');
  assert.match(await header.innerText(),/Matrículas/);
  const metadata=await header.textContent();
  for(const text of ['Data de emissão','Horário de emissão','America/Sao_Paulo','Unidade A · cód. 1','Não identificado','Participante (código): 2','Nome igual','1 em 1 lista(s)','Identificador da emissão']) assert.ok(metadata.includes(text),text);
  assert.doesNotMatch(metadata,/UsuárioAdministrador/);
  await page.emulateMedia({media:'print'});
  assert.equal(await header.isVisible(),true);assert.equal(await page.locator('.sidebar').isVisible(),false);assert.equal(await page.locator('.print-omit').filter({hasText:'Operações de matrícula'}).isVisible(),false);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  assert.equal(await header.count(),0);
  assert.equal(await page.locator('.print-field-value').count(),0);
  await search.fill('inexistente');
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  assert.match(await page.locator('.print-report-header').textContent(),/0 em 1 lista\(s\)/);
});
test('Ctrl+P gera cabeçalho atualizado após troca de unidade e remove filtros anteriores',async()=>{
  await open('matriculas?student=2');
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  await page.locator('#unit-picker').selectOption('2');
  await page.waitForFunction(()=>!location.hash.includes('student=')&&!document.querySelector('#app').hasAttribute('aria-busy'));
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  const text=await page.locator('.print-report-header').textContent();
  assert.match(text,/Unidade B · cód. 2/);assert.doesNotMatch(text,/Participante \(código\): 2/);
  assert.equal(await page.locator('.print-report-header').count(),1);
});
test('backend próprio usa mesma origem e conexão explícita prevalece sobre meta',async()=>{
 const requests=[];page.on('request',request=>{if(request.url().includes('/api/v1/'))requests.push(request.url());});
 await open('inicio');assert.ok(requests.length>0);assert.ok(requests.every(url=>new URL(url).origin===base),requests.join('\n'));
 requests.length=0;
 await page.evaluate(()=>localStorage.setItem('asu-api-url','http://127.0.0.1:61999'));
 await page.reload();await page.waitForFunction(()=>document.querySelector('#app h1')&&!document.querySelector('#app').hasAttribute('aria-busy'));
 assert.ok(requests.length>0);assert.ok(requests.every(url=>new URL(url).origin==='http://127.0.0.1:61999'),requests.join('\n'));
});
