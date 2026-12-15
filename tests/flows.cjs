const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let server,browser,page,base,writes,errors,requireLogin=false,passwordOnly=false,authPermissions=null,authProfiles=null,accessRequestsFixture=[],accessApprovalFixture=null,preEnrollmentsFixture=[];
let pwaApi=null,pwaVersion=null,pwaRequests=[];
const authFixture={userId:'00000000-0000-0000-0000-000000000001',name:'Teste',email:'teste@asu.local',units:[{id:1,name:'Unidade A'},{id:2,name:'Unidade B'}],selectedUnit:1,permissions:['*'],profiles:[{id:0,code:'NETWORK_ADMIN',name:'Administrador do sistema',scope:'REDE',rank:100,description:''}]};
const people=[{id:1,unit:1,name:'Nome igual',birth:'2010-01-02',category:'Aluno',phone:'',email:''},{id:2,unit:1,name:'Nome igual',birth:'2011-03-04',category:'Aluno',phone:'',email:''}];
const years=[{id:10,unit:1,name:'2026',minGrade:6,minAttendance:75},{id:11,unit:1,name:'2027',minGrade:6,minAttendance:75}];
const classes=[{id:20,unit:1,year:10,yearName:'2026',name:'Grupo A',groupName:'Grupo',section:'A',course:'Matemática',stage:'',grade:'',shift:'Tarde',capacity:10,occupied:1,available:9}];
const applicationStudent={id:3,unit:1,name:'Aluno Existente',cpf:'52998224725',birth:'2012-06-07',rgNumber:'12.345.678-9',phone:'11988887777',email:'aluno@example.com',currentSchool:'Escola Atual',motherName:'Mãe do Aluno',fatherName:'Pai do Aluno',hasPhoto:false};
const applicationStudentDetail={student:{...applicationStudent,rgIssuer:'SSP',rgState:'SP',rgIssuedOn:'2018-02-03',nationality:'Brasileira',birthPlace:'São Paulo',gender:'Masculino',previousSchool:'',postalCode:'',street:'',houseNumber:'',complement:'',district:'',city:'',state:'',emergencyContactName:'',emergencyContactPhone:'',bloodType:'',allergies:'',medications:'',disabilities:'',specialNeeds:'',transportRequired:false,notes:''},guardians:[{id:70,relationship:'Mãe',name:'Mãe do Aluno',email:'mae@example.com',phone:'11977776666',cpf:'',rgNumber:'',occupation:'',workplace:'',legalResponsible:true,financialResponsible:true,authorizedPickup:true,livesWithStudent:true,priority:1,notes:'',hasPhoto:false}]};
const enrollment={id:30,unit:1,student:2,studentName:'Nome igual',schoolClass:20,className:'Grupo A',year:10,yearName:'2026',origin:'Presencial',status:'Ativa',documentStatus:'Pendente',notes:'Preservar',financialStatus:'Não informado'};
const doc={id:40,student:2,documentType:'Identificação',displayName:'Documento',fileName:'arquivo.pdf',sizeBytes:100,version:1,status:'Entregue',notes:'Preservar',enrollment:30};
before(async()=>{
  server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(pwaApi && url.pathname==='/index.html'){res.writeHead(301,{Location:'/'}).end();return;}
    if(pwaApi){
      pwaRequests.push({method:req.method,url:req.url});
      if(url.pathname.startsWith('/api/v1/')){
        const response=pwaApi(req,url);
        if(response===null){req.socket.destroy();return;}
        res.writeHead(response.status||200,{'Content-Type':response.type||'application/json'});
        res.end(response.raw??JSON.stringify(response.body));
        return;
      }
    }
    const name=path.extname(url.pathname)?url.pathname.slice(1):'index.html';
    const file=path.join(__dirname,'..','public',name);
    if(!fs.existsSync(file)){res.writeHead(404).end();return;}
    const mime={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
    res.setHeader('Content-Type',mime[path.extname(name)]||'text/html');
    const contents=fs.readFileSync(file);
    res.end(name==='index.html'&&pwaVersion
      ? contents.toString().replace(/(\/app\.js\?v=)[^"]+/, `$1${pwaVersion}`)
      : contents);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
});
after(async()=>{await browser?.close();server?.close();});
beforeEach(async()=>{
  writes=[];errors=[];requireLogin=false;passwordOnly=false;authPermissions=null;authProfiles=null;accessRequestsFixture=[];accessApprovalFixture=null;preEnrollmentsFixture=[];
  pwaApi=null;pwaVersion=null;pwaRequests=[];
  await createPage();
});
async function createPage(options){
  if(page)await page.close();
  page=await browser.newPage({serviceWorkers:'block',...options});
  page.on('pageerror',error=>errors.push(error.message));
  if(options?.serviceWorkers==='allow')return;
  await page.route('**/api/v1/**',async route=>{
    const req=route.request(),url=new URL(req.url()),endpoint=url.pathname,unit=Number(endpoint.split('/')[4]);
    let body={};try{body=req.postData()?JSON.parse(req.postData()):{};}catch{}
    const demoAuth={...authFixture,permissions:authPermissions||authFixture.permissions,profiles:authProfiles||authFixture.profiles};
    let result=[];
    if(endpoint==='/api/v1/auth/me')result=requireLogin?null:demoAuth;
    else if(endpoint==='/api/v1/auth/login')result=passwordOnly?{...demoAuth,selectedUnit:1}:{challengeId:'test-challenge',email:body.email||'teste@asu.local',message:'Código enviado.'};
    else if(endpoint==='/api/v1/auth/verify')result={...demoAuth,selectedUnit:null};
    else if(endpoint==='/api/v1/auth/magic'){writes.push({path:endpoint,body:req.postData()});result=demoAuth;}
    else if(endpoint==='/api/v1/auth/resend')result={message:'Novo código enviado.'};
    else if(endpoint==='/api/v1/auth/select-unit')result={...demoAuth,selectedUnit:Number(body.unit)||1};
    else if(endpoint==='/api/v1/auth/logout')result={message:'Sessão encerrada.'};
    else if(endpoint==='/api/v1/auth/access-request')result={message:'Solicitação enviada.'};
    else if(endpoint==='/api/v1/access/users')result=[];
    else if(endpoint==='/api/v1/access/profiles')result=[
      {id:1,code:'NETWORK_ADMIN',name:'Administrador do sistema',scope:'REDE',rank:100,description:''},
      {id:2,code:'UNIT_DIRECTOR',name:'Diretor',scope:'UNIDADE',rank:80,description:''},
      {id:3,code:'SECRETARY',name:'Secretário',scope:'UNIDADE',rank:50,description:''},
      {id:4,code:'TEACHER',name:'Professor',scope:'TURMA',rank:30,description:''},
      {id:5,code:'STUDENT',name:'Aluno',scope:'PROPRIO',rank:10,description:''}
    ];
    else if(endpoint==='/api/v1/access/invitations')result=[];
    else if(endpoint==='/api/v1/access/requests')result=accessRequestsFixture;
    else if(endpoint.endsWith('/approve')&&req.method()==='POST')result=accessApprovalFixture||{id:99};
    else if(endpoint==='/api/v1/access/audit')result=[];
    else if(req.method()!=='GET'&&endpoint.endsWith('/stock/items')){writes.push({path:endpoint,body:req.postData()});result={id:99,code:'MAT-7Q4K',name:body.name,measure:body.measure,audience:body.audience||'Para alunos',variations:body.variations||[],balance:0};}
    else if(req.method()!=='GET'){writes.push({path:endpoint,body:req.postData()});result=endpoint.endsWith('/close-year')?{closed:1}:endpoint.endsWith('/enrollments/history')?{created:1,skipped:0}:{id:99,token:'test-token'};}
    else if(endpoint==='/api/v1/units')result=[{id:1,name:'Unidade A'},{id:2,name:'Unidade B'}];
    else if(endpoint==='/api/v1/dashboard')result={totals:{students:200,classes:30,activeEnrollments:400,subjectsWithoutTeacher:20},units:[{id:1,name:'Unidade A',students:2,classes:1,active_enrollments:1,subjects_without_teacher:0},{id:2,name:'Unidade B',students:0,classes:0,active_enrollments:0,subjects_without_teacher:0}]};
    else if(unit===2)result=[];
    else if(endpoint.endsWith('/enrollment-applications'))result=preEnrollmentsFixture;
    else if(endpoint.endsWith('/versions'))result=[];
    else if(/\/students\/\d+\/documents$/.test(endpoint))result=[doc];
    else if(/\/students\/\d+$/.test(endpoint)){const id=Number(endpoint.split('/').at(-1));result=id===3?applicationStudentDetail:{student:people.find(item=>item.id===id),guardians:[]};}
    else if(endpoint==='/api/v1/units/1/students'&&url.searchParams.get('query')){const term=url.searchParams.get('query').toLowerCase(),digits=term.replace(/\D/g,'');result=[applicationStudent].filter(item=>item.name.toLowerCase().includes(term)||(digits!==''&&item.cpf.includes(digits)));}
    else if(endpoint.endsWith('/students')||endpoint.endsWith('/people'))result=people;
    else if(endpoint.endsWith('/required-documents'))result=[{id:1,name:'Identificação',required:true,active:true,appliesTo:'Aluno'}];
    else if(endpoint==='/api/v1/units/1/documents')result=[doc];
    else if(endpoint==='/api/v1/units/1/students/2/documents')result=[doc];
    else if(endpoint.endsWith('/academic/years'))result=years;
    else if(endpoint.endsWith('/academic/classes'))result=classes;
    else if(endpoint.endsWith('/academic/subjects'))result=[{id:50,schoolClass:20,name:'Matemática',teacherName:'Educador',evaluationMode:'Notas',evaluationModes:['Notas','Frequência']}];
    else if(/\/classes\/\d+\/diary$/.test(endpoint))result={date:url.searchParams.get('date')||'2026-03-01',subject:50,subjectName:'Matemática',hadClass:false,students:[]};
    else if(endpoint.endsWith('/enrollments'))result=[enrollment];
    else if(endpoint.endsWith('/stock/items'))result=[{id:60,name:'Camiseta',measure:'un',code:'CAM',balance:10.5,variations:['P','M','G']}];
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
  });
}
async function open(hash){
  await page.goto(base+'/#'+hash);
  await page.locator('#app:not([aria-busy]) > *').first().waitFor({state:'attached'});
  assert.deepEqual(errors,[]);
}
async function confirmPrint(){const dialog=page.locator('dialog.print-dialog');await dialog.waitFor();await dialog.getByRole('button',{name:'Imprimir',exact:true}).click();await dialog.waitFor({state:'detached'});}
async function go(hash){await page.evaluate(value=>location.hash=value,hash);await page.waitForFunction(()=>!document.querySelector('#app').hasAttribute('aria-busy'));await page.waitForTimeout(80);assert.deepEqual(errors,[]);}
async function navFlyoutLink(href){
  const toggle=page.locator(`#main-nav a[href="${href}"]`).locator('xpath=ancestor::section[contains(@class,"nav-group")]//button');
  await toggle.hover();
  await page.locator('#nav-flyout').waitFor({state:'visible'});
  return page.locator(`#nav-flyout a[href="${href}"]`);
}
test('ficha mantém pessoa nos documentos e distingue homônimos',async()=>{
  await open('alunos?student=2');await page.locator('#app a[href="#documentos-aluno?student=2"]').click();await page.locator('.page-heading-actions [data-open-document]').click();await page.locator('#document-form').waitFor();
  assert.equal(await page.locator('#document-form').getAttribute('data-student'),'2');
  assert.equal(await page.locator('#student-document-filter').count(),0);
  assert.equal(await page.locator('.page-heading-actions [data-print-report]').count(),1);
  const title=await page.locator('#app h1').innerText();assert.match(title,/Documentos - Nome igual/);assert.doesNotMatch(title,/04\/03\/2011|·/);
  await page.locator('#document-dialog .modal-cancel').click();
  await go('documentos-aluno');
  assert.equal(await page.locator('#app a[href^="#documentos-aluno?student="]').count(),2);
  await page.locator('#app a[href="#documentos-aluno?student=1"]').click();
  await page.waitForFunction(()=>document.querySelector('#document-form')?.dataset.student==='1');
  assert.match(await page.locator('#app h1').innerText(),/Documentos - Nome igual/);
});
test('diário realizado não exibe texto introdutório',async()=>{
  await open('registros');
  assert.doesNotMatch(await page.locator('#app').innerText(),/Registre o que aconteceu em cada aula, tarefas e ocorrências/);
});
test('link mágico confirma a sessão e abre o painel',async()=>{
  await page.goto(base+'/#access_token=test-access&refresh_token=test-refresh&expires_in=3600&type=magiclink');
  await page.locator('#app[aria-busy]').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>location.pathname),'/inicio');
  assert.match(await page.locator('#app h1').innerText(),/Visão geral/);
  const write=writes.find(item=>item.path.endsWith('/auth/magic'));assert.ok(write);
  assert.equal(JSON.parse(write.body).accessToken,'test-access');assert.deepEqual(errors,[]);
});
test('topbar universal mantém busca e unidade sem painel de filtros avançados',async()=>{
  await open('matriculas');
  assert.equal(await page.locator('#module-title').isHidden(),true);
  assert.equal(await page.locator('#page-search').isVisible(),true);
  assert.equal(await page.locator('#theme-toggle').evaluate(element=>element.parentElement.id),'sidebar-footer');
  assert.equal(await page.locator('#account-button').evaluate(element=>element.closest('.account-menu').parentElement.id),'sidebar-footer');
  assert.equal(await page.locator('.quick-action').count(),0);
  assert.equal(await page.locator('#unit-picker').isVisible(),true);
  assert.equal(await page.locator('.page-heading .page-heading-actions a').count(),1);
 assert.equal(await page.locator('.page-heading .page-heading-actions button').count(),2);
  const titleBox=await page.locator('.page-heading h1').boundingBox();
  const actionsBox=await page.locator('.page-heading-actions').boundingBox();
  assert.ok(actionsBox.x>titleBox.x&&actionsBox.y<titleBox.y+titleBox.height,'ações devem ficar na mesma linha do título');
  assert.equal(await page.locator('.mode-badge').count(),0);
  assert.doesNotMatch(await page.locator('.topbar-heading').innerText(),/Unidade A/);
  assert.equal(await page.locator('.school-switch label').count(),0);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).scrollbarWidth),'none');
  assert.doesNotMatch(await page.locator('#app').innerText(),/O histórico é preservado/);
  await go('alunos');
  assert.equal(await page.locator('#module-title').isHidden(),true);
  assert.equal(await page.locator('#page-search').isVisible(),true);
  assert.match(await page.locator('#page-search-input').getAttribute('placeholder'),/participante/i);
  assert.equal(await page.locator('#app .list-search').count(),0);
  await go('unidades');
  assert.equal(await page.getByRole('button',{name:'Abrir filtros avançados'}).count(),0);
  const search=page.locator('#page-search-input');
  await search.fill('Unidade B');
  assert.equal(await page.locator('#app .table-wrap tbody tr:visible').count(),1);
  await search.fill('');
  assert.equal(await page.locator('#unit-picker').isVisible(),true);
  assert.equal(await page.locator('.mode-badge').count(),0);
  await page.setViewportSize({width:390,height:844});
  await go('inicio');
  assert.equal(await page.locator('#page-search').isVisible(),false);
  assert.equal(await page.locator('#notification-summary').isVisible(),false);
  assert.equal(Math.round((await page.locator('.notification-shell').boundingBox())?.width||0),40);
  assert.equal(await page.locator('#account-button').isVisible(),true);
  assert.equal(await page.locator('#account-button').evaluate(element=>element.closest('.account-menu').parentElement.id),'topbar-actions');
  assert.equal(await page.locator('#theme-toggle').isVisible(),true);
  assert.equal(await page.locator('#theme-toggle').evaluate(element=>element.parentElement.id),'topbar-actions');
  const bellBox=await page.locator('#notification-bell').boundingBox();
  const unitBox=await page.locator('#unit-picker').boundingBox();
  assert.ok(unitBox.x>=bellBox.x+bellBox.width-1,'seletor e sino devem permanecer alinhados sem sobreposição');
  assert.equal(await page.locator('#unit-picker').isVisible(),true);
  await page.setViewportSize({width:1280,height:720});
});

test('participantes usa tabela, ações no cabeçalho e filtros na página',async()=>{
  await open('alunos');
  assert.equal(await page.locator('#module-title').isHidden(),true);
  const heading=page.locator('.page-heading');
  assert.match(await heading.innerText(),/Participantes/);
  assert.equal(await heading.locator('[data-open-student-create]').count(),1);
  assert.equal(await heading.locator('[data-print-participants]').count(),1);
  assert.equal(await page.locator('#app .table-wrap table').count(),1);
  assert.equal(await page.locator('#app .table-wrap tbody tr').count(),2);
  assert.equal(await page.locator('#app .row-actions a[href="#alunos?student=1"]').count(),1);
  assert.match(await page.locator('#app .table-wrap thead').innerText(),/PARTICIPANTE/);
  assert.doesNotMatch(await page.locator('#app .table-wrap thead').innerText(),/NASCIMENTO/);
  const firstRow=await page.locator('#app .table-wrap tbody tr').first().innerText();
  assert.match(firstRow,/Nome igual/);assert.doesNotMatch(firstRow,/02\/01\/2010/);assert.notEqual((await page.locator('#app .table-wrap tbody tr td:nth-child(2)').first().innerText()).trim(),'—');
  assert.equal(await page.locator('#app [data-change-role="1"]').count(),1);
  assert.equal(await page.locator('#app #student-filter').count(),1);
  assert.equal(await page.locator('#student-filter button[type=submit]').count(),0);
  await page.locator('#student-filter [name="age"]').selectOption('15-17');
  await page.waitForFunction(()=>location.search.includes('age=15-17'));
  assert.equal(await page.locator('#app .table-wrap tbody tr').count(),2);
  await go('alunos');
  assert.doesNotMatch(await page.locator('#app').innerText(),/cód\./);
  const headingBox=await page.locator('.page-heading').boundingBox();
  const actionsBox=await page.locator('.participants-heading-actions').boundingBox();
  assert.ok(headingBox.x+headingBox.width-(actionsBox.x+actionsBox.width)<=1,'ações devem alinhar à direita');
  await page.setViewportSize({width:500,height:800});await page.waitForTimeout(120);
  const mobileHeadingBox=await page.locator('.page-heading').boundingBox();
  const mobileActionsBox=await page.locator('.participants-heading-actions').boundingBox();
  assert.ok(mobileHeadingBox.x+mobileHeadingBox.width-(mobileActionsBox.x+mobileActionsBox.width)<=1,'ações devem alinhar à direita no celular');
  await page.setViewportSize({width:1280,height:720});
  await page.locator('#page-search-input').fill('Nome igual');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#app .table-wrap tbody tr:visible').count(),2);
  await page.locator('#page-search-input').fill('');
  assert.equal(await page.locator('#student-filter').count(),1);
  await page.locator('#student-filter [name="contact"]').selectOption('sem');
  await page.waitForFunction(()=>location.search.includes('contact=sem'));
  assert.equal(await page.locator('#app .table-wrap tbody tr:visible').count(),2);
  await page.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed+=1;};});
  await page.locator('[data-print-participants]').click();
  await confirmPrint();
  assert.equal(await page.evaluate(()=>window.__printed),1);
  assert.deepEqual(errors,[]);
});
test('pessoas e responsáveis usa + e imprimir no título',async()=>{
  await open('pessoas');
  const heading=page.locator('.page-heading');
  assert.match(await heading.innerText(),/Pessoas e responsáveis/);
  assert.equal(await heading.getByRole('button',{name:'Cadastrar ou complementar pessoa'}).count(),1);
  assert.equal(await heading.getByRole('button',{name:'Imprimir lista de pessoas e responsáveis'}).count(),1);
  const titleBox=await heading.locator('h1').boundingBox();
  const actionsBox=await heading.locator('.people-heading-actions').boundingBox();
  assert.ok(actionsBox.x>titleBox.x&&actionsBox.y<titleBox.y+titleBox.height,'ações devem ficar na mesma linha do título');
  assert.equal(await page.locator('#person-form').isVisible(),false);
  assert.equal(await page.locator('details > summary').filter({hasText:'Cadastrar / complementar'}).count(),0);
  assert.match(await page.locator('#app .table-wrap thead').innerText(),/CATEGORIA/);
  assert.doesNotMatch(await page.locator('#app .table-wrap thead').innerText(),/NASCIMENTO|E-MAIL/);
  assert.equal(await page.locator('#app .table-wrap tbody .icon-action').count(),4);
  await heading.getByRole('button',{name:'Cadastrar ou complementar pessoa'}).click();
  assert.equal(await page.locator('#person-dialog').isVisible(),true);
  assert.equal(await page.locator('#person-form').isVisible(),true);
  assert.equal(await page.locator('#person-form [name="phone"]').evaluate(el=>el.required),true);
  assert.equal(await page.locator('#person-form [name="birth"]').evaluate(el=>el.required),true);
  assert.equal(await page.locator('#person-form .photo-field').count(),0);
  assert.equal(await page.locator('#person-form [name="photo"]').count(),1);
  await page.locator('#person-form [data-close-person]').click();
  assert.equal(await page.locator('#person-dialog').isVisible(),false);
  await page.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed+=1;};});
  await heading.getByRole('button',{name:'Imprimir lista de pessoas e responsáveis'}).click();
  await confirmPrint();
  assert.equal(await page.evaluate(()=>window.__printed),1);
  assert.deepEqual(errors,[]);
});
test('busca global encontra pessoas e ações de outros módulos',async()=>{
  await open('inicio');
  const search=page.locator('#page-search-input');
  await search.fill('Nome igual');
  const person=page.locator('#page-search-results a[href="/alunos?student=2"]');
  await person.waitFor();
  assert.equal(await person.locator('span').textContent(),'Nome igual');
  await search.fill('cadastrar educador');
  const educator=page.getByRole('link',{name:/Cadastrar educador/});
  await educator.click();
  await page.locator('#educator-dialog[open]').waitFor();
  assert.match(page.url(),/educator=new/);
  assert.deepEqual(errors,[]);
});
test('meu perfil salva automaticamente e encerra outra sessão com confirmação',async()=>{
  const id='00000000-0000-0000-0000-000000000002';
  let active=true;
  await page.route('**/api/v1/auth/me/sessions',route=>route.fulfill({json:active?[{
    id,userAgent:'Mozilla Chrome Linux',current:false,lastSeenAt:'2026-12-09T06:10:00Z'
  }]:[]}));
  await page.route(`**/api/v1/auth/me/sessions/${id}`,route=>{
    active=false;
    return route.fulfill({status:204});
  });
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{
    ...authFixture,...(route.request().method()==='PUT'?route.request().postDataJSON():{})
  }}));
  await open('perfil');
  await page.locator('#profile-form [name="name"]').fill('Nome atualizado');
  await page.getByText('Informações salvas.').waitFor();
  assert.equal(await page.locator('.my-profile-identity h2').textContent(),'Nome atualizado');
  await page.getByRole('button',{name:'Encerrar sessão de Chrome · Linux'}).click();
  await page.getByRole('button',{name:'Encerrar sessão',exact:true}).click();
  await page.getByText('Nenhuma sessão registrada.').waitFor();
  assert.equal(active,false);
});
test('filtros de pessoas ficam na página e combinam critérios',async()=>{
  await open('pessoas');
  assert.equal(await page.locator('#app #people-filter').count(),1);
  assert.equal(await page.locator('#people-filter button[type=submit]').count(),0);
  await page.locator('#people-filter [name="category"]').selectOption('Professor');
  await page.waitForFunction(()=>location.search.includes('category=Professor'));
  assert.match(await page.locator('#app .table-wrap tbody').innerText(),/Nenhum registro encontrado/);
  await go('pessoas?category=Aluno&contact=sem&birth=com&email=sem&photo=sem');
  assert.equal(await page.locator('#app .table-wrap tbody tr:visible').count(),2);
});
test('prévia de impressão ocupa o espaço e não reintroduz opções de cabeçalho',async()=>{
  await page.setViewportSize({width:1440,height:900});
  await open('alunos');
  await page.locator('[data-print-participants]').click();
  const dialog=page.locator('dialog.print-dialog');await dialog.waitFor();
  assert.match(await dialog.innerText(),/Preparar impressão/);
  assert.equal(await dialog.getByText('Informações do cabeçalho').count(),0);
  assert.equal(await dialog.locator('[name="includeDate"],[name="includeUser"],[name="includeUnit"],[name="includeFilters"],[name="accent"]').count(),0);
  assert.ok(await dialog.locator('[name="columns"]').count()>0);
  assert.equal(await dialog.locator('.print-sheet-row').count(),2);
  assert.match(await dialog.locator('.print-sheet-brand').innerText(),/NOW — Gestão de Projetos Sociais/);
  assert.match(await dialog.locator('.print-sheet-title').innerText(),/Lista de participantes/);
  assert.match(await dialog.locator('.print-sheet-meta').innerText(),/\d+ de \w+ de \d{4} · \d{2}:\d{2}:\d{2}/);
  assert.match(await dialog.locator('.print-sheet-footer').innerText(),/Total de registros: 2[\s\S]*Usuário: Teste[\s\S]*Página 1[\s\S]*Emitido em/);
  assert.equal(await dialog.locator('.print-style-options').evaluate(element=>getComputedStyle(element).boxShadow),'none');
  const preview=dialog.locator('.print-sheet-viewport'),sheet=dialog.locator('.print-sheet');
  const previewBox=await preview.boundingBox(),sheetBox=await sheet.boundingBox();
  assert.ok(sheetBox.width>=previewBox.width-76,`página ${sheetBox.width}px na área ${previewBox.width}px`);
  assert.ok(await preview.evaluate(element=>element.scrollHeight>element.clientHeight),'a página retrato deve continuar disponível por rolagem interna');
  await preview.evaluate(element=>element.scrollTop=element.scrollHeight);
  const footerState=await dialog.locator('.print-sheet-footer').evaluate(element=>{const rect=element.getBoundingClientRect(),viewport=document.querySelector('.print-sheet-viewport').getBoundingClientRect();return {visible:rect.bottom>viewport.top&&rect.top<viewport.bottom,rect:rect.toJSON(),viewport:viewport.toJSON(),scroll:[document.querySelector('.print-sheet-viewport').scrollTop,document.querySelector('.print-sheet-viewport').scrollHeight,document.querySelector('.print-sheet-viewport').clientHeight]};});
  assert.ok(footerState.visible,`rodapé da prévia fora da área rolável: ${JSON.stringify(footerState)}`);
  if(process.env.ASU_PRINT_FOOTER_SCREENSHOT)await page.screenshot({path:process.env.ASU_PRINT_FOOTER_SCREENSHOT});
  await preview.evaluate(element=>element.scrollTop=0);
  if(process.env.ASU_PRINT_SCREENSHOT)await page.screenshot({path:process.env.ASU_PRINT_SCREENSHOT});
  await dialog.locator('[name="title"]').fill('Lista personalizada');
  await dialog.locator('[name="orientation"]').selectOption('landscape');
  await page.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed+=1;};});
  await dialog.getByRole('button',{name:'Imprimir',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.__printed),1);
  assert.match(await page.locator('#print-meta').textContent(),/NOW — Gestão de Projetos Sociais[\s\S]*Lista personalizada[\s\S]*\d+ de \w+ de \d{4}[\s\S]*\d{2}:\d{2}:\d{2}/);
  assert.match(await page.locator('#print-footer').textContent(),/Total de registros: 2[\s\S]*Usuário: Teste[\s\S]*Emitido em/);
  assert.match(await page.locator('#print-style').textContent(),/landscape/);
  assert.match(await page.locator('#print-style').textContent(),/#2563eb/);
  assert.deepEqual(errors,[]);
});
test('impressão mantém o cabeçalho das tabelas em desktop e mobile',async()=>{
  await open('alunos');
  await page.emulateMedia({media:'print'});
  const header=page.locator('#app .table-wrap thead');
  const firstHeader=header.locator('th').first();
  assert.equal(await header.evaluate(element=>getComputedStyle(element).display),'table-header-group');
  assert.equal(await firstHeader.evaluate(element=>getComputedStyle(element).display),'table-cell');
  assert.equal(await firstHeader.locator('.table-sort').evaluate(element=>getComputedStyle(element).display),'inline-flex');
  assert.ok((await firstHeader.innerText()).trim().length>0);
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({media:'print'});
  assert.equal(await header.evaluate(element=>getComputedStyle(element).display),'table-header-group');
  assert.equal(await firstHeader.locator('.table-sort').evaluate(element=>getComputedStyle(element).display),'inline-flex');
  assert.equal(await page.locator('#app .table-wrap tbody tr').first().evaluate(element=>getComputedStyle(element).display),'table-row');
  assert.equal(await page.locator('#app .table-wrap tbody td').first().evaluate(element=>getComputedStyle(element).display),'table-cell');
  assert.equal(await page.locator('#app .table-wrap tbody td').first().evaluate(element=>getComputedStyle(element,'::before').content),'none');
  await page.emulateMedia({media:'screen'});
  await page.setViewportSize({width:1280,height:720});
});
test('documentos não escolhem uma pessoa automaticamente',async()=>{await open('documentos-aluno');assert.equal(await page.locator('#document-form').count(),1);assert.equal(await page.locator('#student-document-filter').count(),0);assert.equal(await page.locator('#app tbody tr').count(),2);assert.equal(await page.locator('.page-heading-actions [data-print-report]').count(),1);assert.equal(await page.locator('[data-open-document]').count(),1);await page.locator('[data-open-document]').click();assert.equal(await page.locator('#document-dialog').evaluate(element=>element.open),true);assert.equal(await page.locator('#document-form [name="student"] option').count(),3);await page.locator('#document-dialog .modal-cancel').click();});
test('documentos mostra uma coluna por documento solicitado com anexo',async()=>{
  await open('documentos-aluno');
  const headers=await page.locator('#app table thead th').allTextContents();
  assert.deepEqual(headers,['Participante','Identificação','Ações']);
  assert.equal(headers.includes('Responsável'),false);assert.equal(headers.includes('Contato'),false);
  const rows=page.locator('#app tbody tr');
  assert.equal(await rows.nth(0).locator('td').nth(1).innerText(),'—');
  assert.equal(await rows.nth(0).locator('a[aria-label^="Baixar"]').count(),0);
  assert.equal(await rows.nth(1).locator('a[aria-label="Baixar Documento de Nome igual"]').count(),1);
});
test('documentos anexa novo arquivo em modal ao lado da impressão',async()=>{
  await open('documentos-aluno?student=2');
  const heading=page.locator('.page-heading-actions');
  assert.equal(await heading.locator('[data-print-report]').count(),1);
  const upload=heading.locator('[data-open-document]');
  assert.equal(await upload.count(),1);
  const dialog=page.locator('#document-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),false);
  await upload.click();
  assert.equal(await dialog.evaluate(element=>element.open),true);
  assert.equal(await page.locator('#document-form').isVisible(),true);
  assert.deepEqual(await page.locator('#document-type-options option').evaluateAll(options=>options.map(option=>option.value)),['Identificação','Outro']);
  await page.locator('#document-form [name="documentType"]').fill('RG');
  await page.locator('#document-form [name="displayName"]').fill('RG do aluno');
  await page.locator('#document-form [name="file"]').setInputFiles({name:'rg.pdf',mimeType:'application/pdf',buffer:Buffer.from('pdf')});
  await page.locator('#document-form button:not([type="button"])').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Documento salvo'));
  await page.locator('#app[aria-busy]').waitFor({state:'detached'});
  const write=writes.find(item=>item.path.endsWith('/students/2/documents'));
  assert.ok(write);assert.match(String(write.body),/RG do aluno/);
  assert.equal(await page.locator('#document-dialog').evaluate(element=>element.open),false);
  await page.locator('[data-open-document]').click();
  await page.locator('#document-dialog .modal-cancel').click();
  assert.equal(await page.locator('#document-dialog').evaluate(element=>element.open),false);
});
test('modal de anexar documento se adapta a telas pequenas',async()=>{
  await page.setViewportSize({width:360,height:740});
  await open('documentos-aluno?student=2');
  await page.locator('[data-open-document]').click();
  const dialog=page.locator('#document-dialog');
  const box=await dialog.boundingBox();
  assert.ok(box&&box.width<=344);
  assert.equal(await page.locator('#document-form').evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length),1);
  assert.ok(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth+1));
  assert.ok((await page.locator('#document-form .file-control').boundingBox()).width<=box.width);
});
test('todos os modais usam tamanho de conteúdo dentro da viewport',async()=>{
  const viewport={width:1280,height:720};
  const cases=[
    ['unidades','#unit-dialog','[data-open-unit]'],
    ['pessoas','#person-dialog','[data-toggle-person-form]'],
    ['prematriculas','#application-dialog','[data-new-application]'],
    ['documentos-aluno?student=2','#document-dialog','[data-open-document]'],
    ['almoxarifado?tab=movimentos','#stock-movement-dialog','[data-open-stock-movement]'],
    ['uniformes','#uniform-dialog','[data-open-uniform]'],
    ['turmas','#class-dialog','[data-open-class]'],
  ];
  for(const [route,selector,opener] of cases){
    await open(route);
    await page.locator(opener).first().click();
    const dialog=page.locator(selector);
    await dialog.waitFor({state:'visible'});
    const box=await dialog.boundingBox();
    assert.ok(box,`${selector} deve ter dimensões`);
    assert.ok(box.width>0&&box.height>0,`${selector} deve ter conteúdo`);
    assert.ok(box.x>=0&&box.y>=0,`${selector} deve respeitar a margem`);
    assert.ok(box.x+box.width<=viewport.width+1,`${selector} não deve estourar a largura`);
    assert.ok(box.y+box.height<=viewport.height+1,`${selector} não deve estourar a altura`);
    assert.ok(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth+1),`${selector} não deve rolar horizontalmente`);
    await dialog.evaluate(element=>element.close());
  }
  await page.setViewportSize({width:360,height:740});
  await open('unidades');
  await page.locator('[data-open-unit]').click();
  const mobile=page.locator('#unit-dialog');
  const mobileBox=await mobile.boundingBox();
  assert.ok(mobileBox&&mobileBox.x>=8&&mobileBox.width<=344,`${JSON.stringify(mobileBox)}`);
  assert.ok(mobileBox.y>=8&&mobileBox.y+mobileBox.height<=732,`${JSON.stringify(mobileBox)}`);
  assert.ok(await mobile.evaluate(element=>element.scrollWidth<=element.clientWidth+1));
  await page.setViewportSize(viewport);
});
test('documentos exclui e alterna documento do participante',async()=>{
  await open('documentos-aluno?student=2');
  assert.equal(await page.locator('[data-document-delete="40"]').count(),1);
  assert.equal(await page.locator('[data-document-swap="40"]').count(),1);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-document-delete="40"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Documento excluído.'));
  assert.ok(writes.some(item=>item.path.endsWith('/students/2/documents/40')));
  await page.locator('[data-document-swap="40"]').click();
  const dialog=page.locator('#document-swap-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),true);
  assert.equal(await dialog.locator('[name="documentType"]').inputValue(),'Identificação');
  await dialog.locator('[name="documentType"]').fill('RG');
  await dialog.locator('[name="displayName"]').fill('RG alternado');
  await dialog.locator('[name="status"]').selectOption('Validado');
  await dialog.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Documento alternado.'));
  const swapWrite=writes.filter(item=>item.path.endsWith('/students/2/documents/40')).at(-1);assert.ok(swapWrite);
  assert.match(String(swapWrite.body),/RG alternado/);assert.match(String(swapWrite.body),/Validado/);
});
test('troca de unidade limpa participante e indicadores usam unidade',async()=>{
  await open('alunos?student=2');await page.locator('#unit-picker').selectOption('2');await page.waitForFunction(()=>!location.search.includes('student='));await page.locator('#app h1').filter({hasText:'Participantes'}).waitFor();
  assert.doesNotMatch(await page.locator('#app').innerText(),/Servidor indisponível/);
  await go('inicio');assert.deepEqual(await page.locator('.dashboard-page > .dash-grid .dash-card strong').allTextContents(),['0','0','0','0']);
});
test('cancelar navegação preserva cadastro sem autorização pré-marcada',async()=>{
  await open('alunos?student=2&edit=1');assert.equal(await page.locator('[name="motherPickup"]').isChecked(),false);
  await page.locator('[name="name"]').fill('Rascunho');page.once('dialog',dialog=>dialog.dismiss());await page.evaluate(()=>location.hash='pessoas');
  await page.waitForFunction(()=>location.pathname+location.search==='/alunos?student=2&edit=1');assert.equal(await page.locator('[name="name"]').inputValue(),'Rascunho');
});
test('participante troca o papel principal e passa para pessoas',async()=>{
  await open('pessoas?category=Aluno');
  await page.locator('[data-change-role="2"]').click();
  const underageDialog=page.locator('dialog').filter({hasText:'Alterar papel'});await underageDialog.waitFor();
  assert.equal(await underageDialog.locator('input[name="role"][value="Professor"]').isDisabled(),true);
  await underageDialog.locator('[data-cancel]').click();
  await page.locator('[data-change-role="1"]').click();
  const dialog=page.locator('dialog').filter({hasText:'Alterar papel'});
  await dialog.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('modal'),'editar-papel-1');
  assert.match(await dialog.innerText(),/Participante \(aluno\)/);
  assert.equal(await dialog.locator('input[name="role"][value="Voluntário"]').count(),1);
  await dialog.locator('input[name="role"][value="Professor"]').check();
  await dialog.getByRole('button',{name:'Salvar papel'}).click();
  await page.waitForFunction(()=>location.pathname+location.search==='/pessoas?category=Professor');
  const write=writes.find(item=>item.path.endsWith('/people/1/role'));
  assert.ok(write);
  assert.equal(JSON.parse(write.body).role,'Professor');
  assert.deepEqual(errors,[]);
});
test('cadastro impede professor com menos de 16 anos',async()=>{
  await open('pessoas');
  await page.locator('[data-toggle-person-form]').click();
  const form=page.locator('#person-form');
  await form.locator('[name="category"]').selectOption('Professor');
  await form.locator('[name="name"]').fill('Educador menor');
  await form.locator('[name="phone"]').fill('11999990000');
  await form.locator('[name="birth"]').fill('2011-12-10');
  assert.equal(await form.locator('#person-age-note').isVisible(),true);
  assert.match(await form.locator('[name="birth"]').evaluate(element=>element.validationMessage),/pelo menos 16 anos/);
  await form.locator('button[type="submit"],button:not([type])').last().click();
  assert.equal(writes.some(item=>item.path==='/api/v1/units/1/people'&&JSON.parse(item.body).name==='Educador menor'),false);
  assert.deepEqual(errors,[]);
});
test('cancelar análise não escreve; editar matrícula omite campos não editados',async()=>{
  await open('matriculas');
  const actions=page.locator('#app .enrollment-actions');
  assert.equal(await actions.locator('.icon-action').count(),2);
  assert.equal(await actions.locator('.icon-action.danger').count(),1);
  assert.equal(await actions.locator('[data-edit-enrollment]').count(),0);
  assert.equal((await actions.innerText()).trim(),'');
  await page.locator('[data-enrollment-actions]').click();
  const card=page.locator('#enrollment-action-card');await card.waitFor();
  assert.equal(await card.locator('.enrollment-action-operations [data-enrollment-operation]').count(),4);
  await card.locator('[name="origin"]').fill('Origem nova');
  await card.locator('[name="status"]').selectOption('Ativa');
  await card.locator('[name="documentStatus"]').fill('Completo');
  await card.locator('[data-save-enrollment]').click({noWaitAfter:true});
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('alterada'));
  const body=JSON.parse(writes.find(write=>write.path.endsWith('/enrollments/30')).body);assert.equal('notes' in body,false);assert.equal('financialStatus' in body,false);assert.equal(body.origin,'Origem nova');
});
test('ordena tabelas por texto e número, mas não por situação ou ações',async()=>{
  await page.route('**/api/v1/units/1/enrollments',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {...enrollment,id:31,student:1,studentName:'Zélia',year:10,yearName:'2026',className:'Grupo B',status:'Transferida'},
    {...enrollment,id:32,student:2,studentName:'Ana',year:11,yearName:'2025',className:'Grupo A',status:'Ativa'},
    {...enrollment,id:33,student:3,studentName:'Bruno',year:9,yearName:'2027',className:'Grupo C',status:'Cancelada'}
  ])}));
  await open('matriculas');
  const table=page.locator('#app table').first();
  const column=async index=>(await table.locator(`tbody tr td:nth-child(${index})`).allTextContents()).map(value=>value.trim());
  await table.locator('[data-table-sort="0"]').click();
  assert.deepEqual((await column(1)).map(value=>value.split(' · ')[0]),['Ana','Bruno','Zélia']);
  await table.locator('[data-table-sort="0"]').click();
  assert.deepEqual((await column(1)).map(value=>value.split(' · ')[0]),['Zélia','Bruno','Ana']);
  await table.locator('[data-table-sort="1"]').click();
  assert.deepEqual(await column(2),['2025','2026','2027']);
  await table.locator('[data-table-sort="1"]').click();
  assert.deepEqual(await column(2),['2027','2026','2025']);
  assert.equal(await table.locator('[data-table-sort="5"]').count(),0);
  assert.equal(await table.locator('[data-table-sort="6"]').count(),0);
  await table.locator('[data-table-sort="2"]').click();
  assert.deepEqual(await column(3),['Grupo A','Grupo B','Grupo C']);
  await table.locator('[data-table-sort="2"]').click();
  assert.deepEqual(await column(3),['Grupo C','Grupo B','Grupo A']);
  assert.equal(await table.locator('th[aria-sort="descending"]').count(),1);
});
test('matérias e educadores usa filtros no cabeçalho, ações em ícones e ordenação',async()=>{
  await page.route('**/api/v1/units/1/academic/subjects',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:1,unit:1,schoolClass:20,className:'Grupo A',name:'Matemática',teacher:1,teacherName:'Ana Professora',evaluationMode:'Notas'},
    {id:2,unit:1,schoolClass:21,className:'Grupo B',name:'Arte',teacher:2,teacherName:'Bruno Educador',evaluationMode:'Descritivo'},
    {id:3,unit:1,schoolClass:20,className:'Grupo A',name:'Ciências',teacher:null,teacherName:'',evaluationMode:'Frequência'}
  ])}));
  await page.route('**/api/v1/units/1/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:20,unit:1,year:10,yearName:'2026',name:'Grupo A',evaluationMode:'Notas'},
    {id:21,unit:1,year:10,yearName:'2026',name:'Grupo B',evaluationMode:'Descritivo'}
  ])}));
  await page.route(/\/api\/v1\/units\/1\/people\?category=Professor$/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:1,unit:1,name:'Ana Professora',category:'Professor'},
    {id:2,unit:1,name:'Bruno Educador',category:'Professor'}
  ])}));
  await open('disciplinas');
  assert.equal(await page.locator('#module-title').isHidden(),true);
  assert.equal(await page.locator('#page-search').isVisible(),true);
  assert.equal(await page.locator('#app .list-search').count(),0);
  assert.equal(await page.locator('#subject-form').isHidden(),true);
  assert.equal(await page.getByRole('button',{name:'Cadastrar matéria'}).count(),1);
  const table=page.locator('#app table').first();
  assert.equal(await table.locator('tbody tr').count(),3);
  assert.equal(await table.locator('.row-actions a.icon-action').count(),6);
  assert.equal(await table.locator('.row-actions button.icon-action').count(),6);
  for(let index=0;index<4;index+=1)assert.equal(await table.locator(`[data-table-sort="${index}"]`).count(),1);
  assert.equal(await table.locator('[data-table-sort="4"]').count(),0);
  const column=async index=>(await table.locator(`tbody tr td:nth-child(${index})`).allTextContents()).map(value=>value.trim());
  await table.locator('[data-table-sort="0"]').click();
  assert.deepEqual(await column(1),['Arte','Ciências','Matemática']);
  assert.equal(await page.locator('#subject-filter [name="class"]').count(),1);
  assert.equal(await page.locator('#subject-filter [name="teacher"]').count(),1);
  assert.equal(await page.locator('#subject-filter [name="format"]').count(),1);
  await page.locator('#subject-filter [name="class"]').selectOption('20');
  await page.waitForFunction(()=>location.search.includes('class=20'));
  await page.waitForFunction(()=>document.querySelectorAll('#app table tbody tr').length===2);
  assert.deepEqual((await column(1)).sort(),['Ciências','Matemática']);
  assert.deepEqual(await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Cadastrar matéria','Imprimir matérias']);
  await page.locator('[data-open-subject-dialog]').click();
  assert.equal(await page.locator('#subject-dialog').evaluate(element=>element.open),true);
  assert.equal(await page.locator('#subject-form').isVisible(),true);
  assert.equal(await page.locator('#subject-form').getAttribute('hidden'),null);
});
test('matrículas e histórico filtram por turma e classe na página',async()=>{
  await open('matriculas');
  assert.equal(await page.locator('#enrollment-history-filter [name="group"]').count(),1);
  assert.equal(await page.locator('#enrollment-history-filter [name="section"]').count(),1);
  await page.locator('#enrollment-history-filter [name="group"]').selectOption('Grupo');
  await page.waitForFunction(()=>location.search.includes('group=Grupo')&&!document.querySelector('#app').hasAttribute('aria-busy'));
  await page.locator('#enrollment-history-filter [name="section"]').selectOption('A');
  await page.waitForFunction(()=>location.search.includes('group=Grupo')&&location.search.includes('section=A'));
  assert.equal(await page.locator('#app table tbody tr').count(),1);
  await go('historico-unidade');
  assert.equal(await page.locator('#history-filter [name="group"]').count(),1);
  assert.equal(await page.locator('#history-filter [name="section"]').count(),1);
  await page.locator('#history-filter [name="group"]').selectOption('Grupo');
  await page.waitForFunction(()=>location.search.includes('group=Grupo')&&!document.querySelector('#app').hasAttribute('aria-busy'));
  await page.locator('#history-filter [name="section"]').selectOption('A');
  await page.waitForFunction(()=>location.search.includes('group=Grupo')&&location.search.includes('section=A'));
  assert.equal(await page.locator('#app table tbody tr').count(),1);
});
test('matrículas filtram cadastros sem matrícula ativa',async()=>{
  await page.route('**/api/v1/units/1/enrollments',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {...enrollment,id:31,student:1,status:'Cancelada'},
    {...enrollment,id:32,student:2,status:'Transferida'}
  ])}));
  await open('matriculas');
  assert.doesNotMatch(await page.locator('#enrollment-history-filter').innerText(), /opcional/);
  const filterWidth=await page.locator('#enrollment-history-filter').evaluate(element=>element.getBoundingClientRect().width);
  const contentWidth=await page.locator('#app').evaluate(element=>element.getBoundingClientRect().width);
  assert.ok(filterWidth<contentWidth,`filtro ${filterWidth} deveria ser menor que o conteúdo ${contentWidth}`);
  await page.locator('#page-search-input').fill('inexistente');
  assert.match(await page.locator('#page-search-status').textContent(),/Nenhum resultado/);
  assert.equal(await page.locator('#app .table-wrap tbody tr:visible').count(),0);
  await page.locator('#page-search-input').fill('');
  await page.locator('#enrollment-history-filter [name="link"]').selectOption('sem');
  await page.waitForFunction(()=>location.search.includes('link=sem'));
  await page.locator('#app h2').filter({hasText:'Cadastros sem matrícula ativa'}).waitFor();
  const unlinked=await page.locator('#app .table-wrap').innerText();
  assert.equal(await page.locator('#app .table-wrap tbody tr').count(),2);
  assert.match(unlinked,/02\/01\/2010/);
  assert.match(unlinked,/04\/03\/2011/);
  assert.equal(await page.locator('#app a[href="#matriculas?student=1&new=1"]').count(),1);
  await page.locator('#enrollment-history-filter [name="link"]').selectOption('');
  await page.waitForFunction(()=>location.pathname+location.search==='/matriculas');
  assert.match(await page.locator('#app .table-wrap').innerText(),/Nome igual/);
  assert.deepEqual(errors,[]);
});
test('cancelar edição de documento não grava',async()=>{await open('documentos-aluno?student=2');page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-edit-document]').click();assert.equal(writes.length,0);});
test('diário diário exige teve aula, marca P/F e imprime o planejamento',async()=>{
  const baseDay={date:'2026-03-01',subject:50,subjectName:'Matemática',hadClass:false,students:[{enrollment:1,studentName:'Ana Beatriz',grade:null,attendance:null,notes:''},{enrollment:2,studentName:'Carlos Eduardo',grade:null,attendance:null,notes:''}]};
  await page.route('**/classes/20/diary*',route=>{
    const request=route.request();
    if(request.method()==='PUT'){
      const payload=JSON.parse(request.postData());
      writes.push({path:new URL(request.url()).pathname,body:request.postData()});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...baseDay,hadClass:payload.hadClass,students:baseDay.students.map(student=>({...student,...(payload.entries||[]).find(entry=>entry.enrollment===student.enrollment)}))})});
    }
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(baseDay)});
  });
  await open('diario?class=20&subject=50&date=2026-03-01');
  assert.equal(await page.locator('#diary-filter .diary-status-field select').count(),1);
  assert.equal(await page.locator('#marks-form button[type="submit"]').count(),0);
  assert.equal(await page.locator('.page-heading-actions [data-print-report]').count(),1);
  assert.equal(await page.locator('.page-heading-actions [data-open-diary-occurrence]').count(),1);
  assert.equal(await page.locator('#diary-record-form').count(),1);
  assert.equal(await page.locator('#diary-filter [name="class"]').boundingBox().then(box=>box.width<200),true);
  assert.equal(await page.locator('#diary-filter [name="subject"]').boundingBox().then(box=>box.width<200),true);
  const diaryTable=page.locator('#marks-form table');
  assert.deepEqual(await diaryTable.locator('thead th').allTextContents(),['Aluno','Nota','Presença','Aula (planejamento)','Ações']);
  assert.equal(await page.locator('.diary-print-col').first().isVisible(),false);
  assert.equal(await diaryTable.locator('thead th').nth(3).isVisible(),false);
  assert.ok((await diaryTable.locator('tbody tr').first().locator('td').first().boundingBox()).width>(await page.locator('.diary-note').first().boundingBox()).width);
  assert.equal(await page.locator('#diary-had-class').inputValue(),'false');
  assert.equal(await page.locator('[name="grade_1"]').isDisabled(),true);
  assert.equal(await page.locator('[data-diary-dash]').first().isVisible(),true);
  await page.locator('#diary-had-class').selectOption('true');
  assert.equal(await page.locator('[name="grade_1"]').isEnabled(),true);
  assert.equal(await page.locator('[data-diary-dash]').first().isVisible(),false);
  await page.locator('[name="grade_1"]').fill('8.5');await page.locator('[name="present_1"]').check();
  await page.locator('[name="absent_1"]').check();assert.equal(await page.locator('[name="present_1"]').isChecked(),false);
  await page.locator('[name="present_1"]').check();
  await page.locator('[name="grade_2"]').fill('7');await page.locator('[name="absent_2"]').check();
  await page.waitForTimeout(1100);
  assert.equal(await page.locator('#diary-autosave').isVisible(),true);
  const write=writes.find(item=>item.path==='/api/v1/units/1/classes/20/diary');assert.ok(write);
  assert.deepEqual(JSON.parse(write.body),{subject:50,date:'2026-03-01',hadClass:true,entries:[{enrollment:1,grade:8.5,attendance:'P'},{enrollment:2,grade:7,attendance:'F'}]});
  await page.locator('#diary-filter [name="date"]').fill('2026-03-02');
  await page.waitForFunction(()=>location.search.includes('date=2026-03-02'));
  await page.unroute('**/classes/20/diary*');
});
test('diário de classe salva o registro da aula e lança ocorrências automaticamente',async()=>{
  await open('diario?class=20&subject=50&date=2026-03-01');
  assert.deepEqual(await page.locator('.diary-tabs:not(.module-tabs) .diary-tab').allTextContents(),['Diário de classe','Ocorrências','Advertência','Registro (aula)']);
  await go('diario?class=20&subject=50&date=2026-03-01&tab=registro');
  await page.locator('[data-open-diary-record]').click();
  assert.equal(await page.locator('#diary-record-dialog').evaluate(element=>element.open),true);
  await page.locator('#diary-record-form [name="content"]').fill('Frações e equivalência');
  await page.locator('#diary-record-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Registro salvo.');
  const recordWrite=writes.find(item=>item.path==='/api/v1/units/1/lesson-records');
  assert.ok(recordWrite);
  assert.equal(JSON.parse(recordWrite.body).content,'Frações e equivalência');
  await go('diario?class=20&subject=50&date=2026-03-01&tab=diario');
  await page.locator('[data-open-diary-occurrence]').click();
  assert.equal(await page.locator('#diary-occurrence-dialog').evaluate(element=>element.open),true);
  await page.locator('#diary-occurrence-form [name="description"]').fill('Conversa durante a atividade');
  await page.locator('#diary-occurrence-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Ocorrência registrada.');
  assert.ok(writes.find(item=>item.path==='/api/v1/units/1/lesson-records/99/occurrences'));
  assert.deepEqual(errors,[]);
});
test('diário separa ocorrências de advertências e fecha o lançamento ao sair',async()=>{
  await page.route('**/api/v1/units/1/classes/20/diary*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({date:'2026-03-01',subject:50,subjectName:'Matemática',hadClass:true,students:[{enrollment:30,studentName:'Nome igual',grade:8,attendance:'P',notes:''},{enrollment:31,studentName:'Outro Aluno',grade:null,attendance:'F',notes:''}]})}));
  await page.route('**/api/v1/units/1/lesson-records?*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:90,subjectId:50,date:'2026-03-01',occurrences:[{id:1,studentId:2,studentName:'Nome igual',description:'Falta',severity:'BAIXA',kind:'OCORRENCIA',createdAt:'2026-03-01T10:00:00Z'},{id:2,studentId:2,studentName:'Nome igual',description:'Advertência',severity:'ALTA',kind:'ADVERTENCIA',createdAt:'2026-03-01T10:00:00Z'}]}])}));
  await open('diario?class=20&subject=50&date=2026-03-01');
  assert.match(await page.locator('#diary-workspace').innerText(),/Nome igual/);
  await go('diario?class=20&subject=50&date=2026-03-01&tab=advertencia');
  assert.match(await page.locator('#diary-workspace').innerText(),/Advertência/);
  assert.doesNotMatch(await page.locator('#diary-workspace').innerText(),/Falta/);
  await go('diario?class=20&subject=50&date=2026-03-01&tab=ocorrencias');
  assert.match(await page.locator('#diary-workspace').innerText(),/Falta/);
  assert.doesNotMatch(await page.locator('#diary-workspace').innerText(),/Advertência/);
  const key=await page.locator('#diary-workspace').getAttribute('data-closed-key');
  await page.evaluate(value=>localStorage.setItem(value,'1'),key);
  await go('diario?class=20&subject=50&date=2026-03-01');
  assert.match(await page.locator('#diary-workspace').innerText(),/Lançamento concluído/);
  assert.equal(await page.locator('[data-edit-diary-entry]').count(),2);
  await page.locator('[data-edit-diary-entry="31"]').click();
  assert.equal(await page.locator('#diary-entry-dialog').evaluate(element=>element.open),true);
  await page.locator('#diary-entry-form [name="attendance"]').selectOption('F');
  await page.locator('#diary-entry-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Nota e presença atualizadas.');
  assert.ok(writes.find(item=>item.path.endsWith('/diary/50/2026-03-01/entries/31')));
  assert.deepEqual(errors,[]);
});
test('diário registra aula diária',async()=>{
  await open('diario?class=20');assert.equal(await page.locator('#diary-filter [name="date"]').count(),1);assert.match(await page.locator('#app').innerText(),/não possui inscrições ativas/);
});
test('estoque aceita frações e identifica destinatário deliberadamente',async()=>{
  await open('almoxarifado?tab=movimentos');
  assert.equal(await page.locator('.page-heading-actions [data-print-report]').count(),1);
  assert.equal(await page.locator('.page-heading-actions [data-open-stock-movement]').count(),1);
  const dialog=page.locator('#stock-movement-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),false);
  await page.locator('[data-open-stock-movement]').click();
  assert.equal(await dialog.evaluate(element=>element.open),true);
  assert.equal(await page.locator('[name="quantity"]').getAttribute('step'),'0.001');
  await page.locator('[name="purpose"]').selectOption('Distribuição');assert.equal(await page.locator('#movement-form [name="direction"]').inputValue(),'Saída');
  assert.equal(await page.locator('[name="person"]').getAttribute('required'),'');await page.locator('[name="recipientType"]').selectOption('Evento');assert.equal(await page.locator('[name="recipientReference"]').getAttribute('required'),'');
  assert.equal(await page.locator('#app table thead th').count(),9);
  assert.equal(await page.locator('#app tbody tr').count(),1);
  assert.deepEqual(await page.locator('#app tbody tr td').allTextContents(),['—','—','—','—','—','—','—','—','—']);
});
test('uniformes usa nomes completos, sugestões e baixa estoque sem vínculo manual',async()=>{
  await page.route('**/api/v1/units/1/students',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:1,unit:1,name:'Ana Aluna',birth:'2010-01-02',category:'Aluno'},{id:2,unit:1,name:'Beto Aluno',birth:'2011-03-04',category:'Aluno'}])}));
  await open('uniformes');
  assert.equal(await page.locator('.page-heading-actions [data-print-report]').count(),1);
  assert.equal(await page.locator('.page-heading-actions [data-open-uniform]').count(),1);
  const dialog=page.locator('#uniform-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),false);
  assert.equal(await page.locator('#app > #uniform-form').count(),0);
  await page.locator('[data-open-uniform]').click();
  assert.equal(await dialog.evaluate(element=>element.open),true);
  assert.equal(await page.locator('#uniform-form select[name="stockItem"]').count(),0);
  assert.equal(await page.getByText('Itens com o mesmo nome de um material do estoque baixam o saldo automaticamente.').count(),0);
  assert.deepEqual(await page.locator('#uniform-student-options option').evaluateAll(options=>options.map(option=>option.value)),['Ana Aluna','Beto Aluno']);
  assert.deepEqual(await page.locator('#uniform-item-options option').evaluateAll(options=>options.map(option=>option.value)),['Camiseta']);
  assert.deepEqual(await page.locator('#uniform-size-options option').evaluateAll(options=>options.map(option=>option.value)),['P','M','G']);
  await page.locator('#uniform-form [name="student"]').fill('Ana Aluna');
  await page.locator('#uniform-form [name="item"]').fill('Camiseta');
  const sizes=await page.locator('#uniform-size-options option').evaluateAll(options=>options.map(option=>option.value));
  assert.deepEqual(sizes,['P','M','G']);
  await page.locator('#uniform-form [name="size"]').fill('M');
  await page.locator('#uniform-form [name="quantity"]').fill('2');
  await page.locator('#uniform-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('registrada'));
  const write=writes.find(item=>item.path.endsWith('/students/1/uniforms'));assert.ok(write);
  assert.deepEqual(JSON.parse(write.body),{item:'Camiseta',size:'M',quantity:2,enrollment:null,notes:''});
});
test('uniformes sem estoque não inventa itens nem tamanhos',async()=>{
  await page.route('**/api/v1/units/1/stock/items',route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  await open('uniformes');
  await page.locator('[data-open-uniform]').click();
  assert.equal(await page.locator('#uniform-item-options option').count(),0);
  assert.equal(await page.locator('#uniform-size-options option').count(),0);
});
test('estoque avisa uniformes aguardando autorização e materiais têm destinação',async()=>{
  await page.route('**/api/v1/units/1/uniforms',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:81,studentName:'Ana Aluna',item:'Camiseta',size:'M',quantity:1,status:'Solicitado',requestedOn:'2026-11-01'}])}));
  await page.route('**/api/v1/units/1/stock/items',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([1,2,3,4].map(id=>({id,name:`Material ${id}`,measure:'Unidade',code:`MAT-${id}`,balance:id,variations:[]})))}));
  await page.setViewportSize({width:1440,height:900});
  await open('almoxarifado');
  const stockFilter=page.locator('#stock-heading-filter');
  const since=await stockFilter.locator('[name="from"]').boundingBox();
  const until=await stockFilter.locator('[name="to"]').boundingBox();
  const addItem=await page.locator('[data-open-item]').boundingBox();
  const printStock=await page.locator('.page-heading-actions [data-print-report]').boundingBox();
  assert.equal(await stockFilter.locator('select').count(),0);
  const center=box=>box.y+box.height/2;
  assert.ok(until.x>since.x+since.width&&printStock.x>addItem.x+addItem.width);
  for(const date of [since,until]){
    assert.ok(Math.abs(center(date)-center(addItem))<2,'datas e botões no mesmo eixo');
    assert.ok(Math.abs(date.height-addItem.height)<2,'datas e botões com a mesma altura');
  }
  assert.equal(await page.locator('.stock-summary').evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').length),4);
  await page.waitForFunction(()=>document.querySelector('#notification-badge')?.textContent==='1');
  assert.match(await page.locator('#notification-summary').innerText(),/1 solicitação\(ões\) de uniforme aguardando autorização/);
  assert.equal(await page.locator('#notification-badge').isVisible(),true);
  await page.locator('#notification-bell').click();
  const panel=page.locator('#notification-panel');
  assert.match(await panel.innerText(),/1 solicitação\(ões\) de uniforme aguardando autorização/);
  assert.equal(await panel.locator('a').getAttribute('href'),'#almoxarifado?tab=solicitacoes');
  await go('almoxarifado?tab=solicitacoes');
  assert.match(await page.locator('#app table').innerText(),/Aguardando autorização/);
  await page.setViewportSize({width:390,height:844});
  await go('almoxarifado?tab=estoque');
  assert.equal(await page.locator('.stock-summary').evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').length),1);
  assert.equal(await page.locator('.stock-data-table tbody tr').first().evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').length),1);
  await page.setViewportSize({width:1440,height:900});
  await go('materiais');
  assert.deepEqual(await page.locator('#item-form [name="audience"] option').allTextContents(),['Para alunos','Uso interno','Geral']);
});
test('uniformes usa ícones para entregar e devolver',async()=>{
  await page.route('**/api/v1/units/1/uniforms',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:71,studentName:'Ana Aluna',item:'Camiseta',size:'M',quantity:1,status:'Solicitado',requestedOn:'2026-11-01'},
    {id:72,studentName:'Beto Aluno',item:'Calça',size:'G',quantity:1,status:'Entregue',requestedOn:'2026-11-02',deliveredOn:'2026-11-03'}
  ])}));
  await open('uniformes');
  assert.deepEqual(await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Registrar solicitação','Imprimir uniformes']);
  assert.equal(await page.locator('#uniform-form button[type="submit"]').getAttribute('aria-label'),'Solicitar');
  assert.equal((await page.locator('#uniform-form button[type="submit"]').innerText()).trim(),'Solicitar');
  assert.equal(await page.locator('#uniform-form input[name="student"][role="combobox"][data-system-list-id="uniform-student-options"]').count(),1);
  assert.equal(await page.locator('#uniform-form input[name="item"][role="combobox"][data-system-list-id="uniform-item-options"]').count(),1);
  assert.equal(await page.locator('#uniform-form input[name="size"][role="combobox"][data-system-list-id="uniform-size-options"]').count(),1);
  const table=page.locator('#app table');
  assert.equal(await table.locator('[data-uniform-status="71"][data-status="Entregue"]').getAttribute('aria-label'),'Entregar uniforme de Ana Aluna');
  assert.equal(await table.locator('[data-uniform-status="72"][data-status="Devolvido"]').getAttribute('title'),'Devolver');
  assert.equal(await table.locator('[data-uniform-status]').evaluateAll(buttons=>buttons.every(button=>button.querySelector('svg'))),true);
  assert.equal(await table.locator('[data-uniform-delete]').count(),2);
  assert.equal(await table.locator('[data-uniform-swap]').count(),2);
  await table.locator('[data-uniform-swap="71"]').click();
  const swapDialog=page.locator('#uniform-swap-dialog');
  assert.equal(await swapDialog.evaluate(element=>element.open),true);
  assert.equal(await swapDialog.locator('[name="item"]').inputValue(),'Camiseta');
  assert.equal(await swapDialog.locator('[name="size"]').inputValue(),'M');
  assert.equal(await swapDialog.locator('button[type="submit"]').getAttribute('aria-label'),'Alterar');
  assert.match(page.url(),/modal=editar-uniforme-71/);
  await swapDialog.locator('[name="size"]').fill('P');
  await swapDialog.locator('[name="quantity"]').fill('2');
  await swapDialog.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Uniforme alternado.'));
  const swapWrite=writes.filter(item=>item.path.endsWith('/uniforms/71')).at(-1);assert.ok(swapWrite);
  assert.deepEqual(JSON.parse(swapWrite.body),{item:'Camiseta',size:'P',quantity:2});
  await table.locator('[data-uniform-delete="71"]').click();
  await page.getByRole('dialog',{name:'Excluir solicitação'}).getByRole('button',{name:'Excluir solicitação'}).click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Solicitação de uniforme excluída.'));
  assert.ok(writes.some(item=>item.path.endsWith('/uniforms/71')));
  await open('uniformes?modal=editar-devolucao-72');
  const returnDialog=page.locator('#uniform-return-dialog[open]');
  await returnDialog.waitFor();
  assert.match(await returnDialog.innerText(),/Beto Aluno/);
  const stateField=await returnDialog.locator('[name="conditionOnReturn"]').boundingBox();
  const notesField=await returnDialog.locator('[name="notes"]').boundingBox();
  assert.ok(notesField.y>stateField.y+stateField.height,'observações abaixo do estado do item');
  assert.ok(Math.abs(stateField.width-notesField.width)<2,'campos ocupam a mesma largura');
  await returnDialog.getByRole('button',{name:'Cancelar'}).click();
  await page.waitForFunction(()=>!location.search.includes('modal='));
});
test('materiais cadastram variações até 50',async()=>{
  await open('materiais');
  await page.locator('[data-open-item]').click();
  const field=page.locator('#item-form [data-variations-field]');
  assert.equal(await field.isHidden(),true);
  await page.locator('#item-form [data-variations-toggle]').check();
  assert.equal(await field.isVisible(),true);
  assert.equal(await page.locator('#item-form [name="code"]').getAttribute('readonly'),'');
  await page.locator('#item-form [name="name"]').fill('Camiseta infantil');
  await page.locator('#item-form [name="measure"]').selectOption('Unidade');
  const variationEntry=field.locator('.tag-entry-input');
  for(let i=1;i<=51;i++){
    await variationEntry.fill(`V${i}`);
    await variationEntry.press('Enter');
  }
  await page.locator('#item-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('salvo'));
  const itemWrite=writes.find(item=>item.path.endsWith('/stock/items'));assert.ok(itemWrite);
  const variations=JSON.parse(itemWrite.body).variations;
  assert.equal(variations.length,50);assert.equal(variations[0],'V1');assert.equal(variations.at(-1),'V50');
});
test('estoque cadastra material com variações dentro da movimentação',async()=>{
  await open('almoxarifado?tab=movimentos');
  await page.locator('[data-open-stock-movement]').click();
  await page.locator('#inline-item').click();
  const inline=page.locator('dialog.inline-item-dialog');
  assert.equal(await inline.locator('[data-variations-field]').isHidden(),true);
  await inline.locator('[data-variations-toggle]').check();
  assert.equal(await inline.locator('[name="code"]').getAttribute('readonly'),'');
  assert.equal(await inline.locator('[name="code"]').getAttribute('placeholder'),'Gerado automaticamente');
  await inline.locator('[name="name"]').fill('Blusa');
  await inline.locator('[name="measure"]').selectOption('Unidade');
  const variationEntry=inline.locator('[data-variations-field] .tag-entry-input');
  await variationEntry.fill('Único');
  await variationEntry.press('Enter');
  await inline.getByRole('button',{name:'Salvar material'}).click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('cadastrado'));
  assert.equal(await inline.locator('[name="code"]').inputValue(),'MAT-7Q4K');
  const inlineWrite=writes.filter(item=>item.path.endsWith('/stock/items')).at(-1);assert.ok(inlineWrite);
  assert.deepEqual(JSON.parse(inlineWrite.body).variations,['Único']);
  assert.equal(JSON.parse(inlineWrite.body).code,'');
});
test('pendência de documento não exige arquivo fictício',async()=>{
  await open('documentos-aluno?student=2');
  assert.equal(await page.locator('[data-expectation]').count(),2);
  assert.deepEqual(await page.locator('#app table').first().locator('thead th').allTextContents(),['Documento esperado','Aplicação','Situação','Ações']);
  await page.locator('[data-expectation][data-status="Não entregue"]').click();
  await page.getByRole('dialog',{name:'Registrar pendência'}).getByRole('button',{name:'Registrar'}).click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Pendência registrada.');
  const toastStyle=await page.locator('#toast').evaluate(element=>{const style=getComputedStyle(element);return{color:style.color,background:style.backgroundColor};});
  assert.equal(toastStyle.color,'rgb(255, 255, 255)');
  const [red,green,blue]=toastStyle.background.match(/\d+/g).map(Number);
  assert.ok(red<60&&green<60&&blue<60,'toast deve ter fundo escuro');
  const write=writes.find(item=>item.path.endsWith('/document-expectations'));assert.ok(write);assert.equal(JSON.parse(write.body).status,'Não entregue');
  await page.locator('[data-expectation][data-status="Dispensado"]').click();
  const dispenseDialog=page.getByRole('dialog',{name:'Registrar dispensa'});
  await dispenseDialog.getByLabel('Motivo da dispensa').fill('Documento não se aplica');
  await dispenseDialog.getByRole('button',{name:'Registrar'}).click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Dispensa registrada.');
  const dispense=writes.filter(item=>item.path.endsWith('/document-expectations')).at(-1);assert.ok(dispense);assert.deepEqual(JSON.parse(dispense.body),{requirement:1,status:'Dispensado',notes:'Documento não se aplica'});
});
test('saúde distingue desconhecimento e ausência declarada',async()=>{
  await open('alunos?student=2&edit=1');assert.equal(await page.locator('[name="allergiesState"]').inputValue(),'Não informado');assert.equal(await page.locator('[name="allergies"]').isDisabled(),true);
  await page.evaluate(()=>{let node=document.querySelector('[name="allergiesState"]');while(node){if(node.tagName==='DETAILS')node.open=true;node=node.parentElement;}});await page.locator('[name="allergiesState"]').selectOption('Descrição informada');assert.equal(await page.locator('[name="allergies"]').isDisabled(),false);
});
test('galeria e eventos usam modais, agrupamento e seleção de evento',async()=>{
  const events=[{id:70,title:'Festa Junina',startsAt:'2026-06-01T10:00',location:'Pátio',status:'PLANEJADO',checklist:'Som'},{id:71,title:'Mostra Cultural',startsAt:'2026-09-10T09:00',location:'Auditório',status:'PLANEJADO',checklist:''}];
  await page.route('**/events',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(events)}));
  await page.route('**/gallery*',route=>{
    if(route.request().method()==='POST'){writes.push({path:route.request().url(),body:route.request().postData()});return route.fulfill({status:201,contentType:'application/json',body:JSON.stringify({id:90})});}
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
      {id:80,title:'Foto da festa',mediaType:'IMAGE',eventId:70,eventTitle:'Festa Junina',eventDate:'2026-06-01',hasFile:true,url:''},
      {id:81,title:'Vídeo da mostra',mediaType:'VIDEO',eventId:71,eventTitle:'Mostra Cultural',eventDate:'2026-09-10',hasFile:false,url:'https://example.com/video.mp4'}
    ])});
  });
  await open('galeria');
  assert.equal(await page.locator('.gallery-group').count(),2);
  assert.equal(await page.locator('#app #gallery-event-filter-form').count(),1);
  await page.locator('[data-open-gallery]').click();
  assert.equal(await page.locator('#gallery-dialog').evaluate(dialog=>dialog.open),true);
  assert.match(await page.locator('#gallery-form input[type="file"]').getAttribute('accept'),/video/);
  await page.locator('#gallery-form [name="title"]').fill('Novo vídeo');
  await page.locator('#gallery-form [name="eventId"]').selectOption('70');
  await page.locator('#gallery-form [name="mediaType"]').selectOption('VIDEO');
  await page.locator('#gallery-form [name="url"]').fill('https://example.com/novo.mp4');
  await page.locator('#gallery-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Mídia adicionada'));
  const galleryWrite=writes.find(item=>item.path.endsWith('/gallery'));assert.ok(galleryWrite);assert.match(galleryWrite.body,/name="mediaType"\r?\n\r?\nVIDEO/);
  await open('eventos');
  await page.locator('[data-open-event]').waitFor();
  assert.equal(await page.locator('[data-open-event]').count(),1);
  await page.locator('[data-open-event]').click();
  assert.equal(await page.locator('#event-dialog').evaluate(dialog=>dialog.open),true);
  await page.locator('[data-close-event]').first().click();
  await page.locator('[data-edit-event="70"]').click();
  assert.equal(await page.locator('#event-form [name="title"]').inputValue(),'Festa Junina');
});

test('educadores cadastram por modal com ações no título',async()=>{
  await page.route('**/api/v1/units/1/people',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([...people,{id:80,unit:1,name:'Pessoa Nova',birth:'1990-01-01',category:'Funcionário',phone:'',email:''}])}));
  await open('anos?tab=educadores');
  await page.locator('[data-open-educator]').click();
  const options=await page.locator('#educator-form [name="person"] option').allTextContents();
  assert.ok(options.some(text=>text.includes('Pessoa Nova')));
  await page.locator('#educator-form [name="person"]').selectOption('80');
  await page.locator('#educator-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('educador'));
  const roleWrite=writes.find(item=>item.path.endsWith('/people/80/role'));assert.ok(roleWrite);assert.deepEqual(JSON.parse(roleWrite.body),{role:'Professor'});
});
test('todos os modais usam o mesmo padrão de 90% da viewport',async()=>{
  const expected=page.viewportSize().width*0.9;
  await open('unidades');
  await page.locator('[data-print-report]').first().click();
  const print=page.locator('dialog.print-dialog');
  await print.waitFor();
  const printBox=await print.boundingBox();
  assert.ok(Math.abs(printBox.width-expected)<=1,`impressão: ${printBox.width}px`);
  await print.locator('.modal-cancel').first().click();
  await print.waitFor({state:'detached'});
  await open('pessoas');
  await page.locator('[data-change-role]').first().click();
  const role=page.locator('dialog.role-dialog');
  await role.waitFor();
  const roleBox=await role.boundingBox();
  assert.ok(Math.abs(roleBox.width-expected)<=1,`papel: ${roleBox.width}px esperado ${expected}px viewport ${page.viewportSize().width}px`);
  await role.locator('[data-cancel]').first().click();
});
test('todas as áreas abrem sem erro de execução',async()=>{
 await open('inicio');
 for(const route of ['unidades','pessoas','alunos','prematriculas','matriculas','historico-unidade','documentos-aluno','uniformes','config-matriculas','anos','turmas','disciplinas','diario','registros','resultados','materiais','almoxarifado','conexao']){
  await go(route);assert.equal(await page.locator('#app .operation-error').count(),0,route);assert.doesNotMatch(await page.locator('#app h1').innerText(),/Não foi possível/);assert.doesNotMatch(await page.locator('#app').innerText(),/cód\./,route);assert.equal(await page.locator('#app .status').count(),0,route);assert.deepEqual(errors,[],route);
 }
 if(process.env.ASU_SCREENSHOT){await go('alunos?student=2');await page.screenshot({path:process.env.ASU_SCREENSHOT,fullPage:true});}
});
test('unidades usa cadastro em modal e ações de ícone no cabeçalho',async()=>{
  await open('unidades');
  assert.deepEqual(await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Cadastrar unidade','Imprimir unidades']);
  assert.equal(await page.locator('#app > #unit-form').count(),0);
  const dialog=page.locator('#unit-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),false);
  await page.locator('[data-open-unit]').click();
  assert.deepEqual(errors,[]);
  assert.equal(await dialog.evaluate(element=>element.open),true);
  assert.equal(await page.locator('#unit-dialog-title').innerText(),'Cadastrar unidade');
  await page.locator('#unit-form [name="name"]').fill('Unidade Nova');
  await page.locator('#unit-form [name="address"]').fill('Rua A');
  await page.locator('#unit-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Unidade salva.');
  const created=writes.find(item=>item.path==='/api/v1/units'&&JSON.parse(item.body).name==='Unidade Nova');assert.ok(created);
  await page.locator('[data-edit-unit="1"]').click();
  assert.equal(await dialog.evaluate(element=>element.open),true);
  assert.equal(await page.locator('#unit-dialog-title').innerText(),'Editar unidade');
  assert.equal(await page.locator('#unit-form [name="name"]').inputValue(),'Unidade A');
  await page.locator('#unit-form [name="name"]').fill('Unidade A2');
  await page.locator('#unit-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Unidade salva.');
  const updated=writes.find(item=>item.path==='/api/v1/units/1');assert.ok(updated);assert.equal(JSON.parse(updated.body).name,'Unidade A2');
});
test('anos letivos e turmas usam cadastro em modal e ações de ícone',async()=>{
  await open('anos');
  assert.deepEqual(await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Cadastrar ano letivo','Imprimir anos letivos']);
  assert.equal(await page.locator('#app > #year-form').count(),0);
  await page.locator('[data-open-year]').click();
  const yearDialog=page.locator('#year-dialog');
  assert.equal(await yearDialog.evaluate(element=>element.open),true);
  await page.locator('#year-form [name="name"]').fill('2028');
  await page.locator('#year-form [name="minGrade"]').fill('6');
  await page.locator('#year-form [name="minAttendance"]').fill('75');
  await page.locator('#year-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Registro salvo com sucesso.');
  await yearDialog.waitFor({state:'hidden'});
  const yearWrite=writes.find(item=>item.path.endsWith('/academic/years'));assert.ok(yearWrite);assert.equal(JSON.parse(yearWrite.body).name,'2028');
  await page.waitForTimeout(1300);
  await go('turmas');
  assert.deepEqual(await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Cadastrar turma','Imprimir turmas']);
  assert.equal(await page.locator('#app > #class-form').count(),0);
  await page.locator('[data-open-class]').click();
  const classDialog=page.locator('#class-dialog');
  assert.equal(await classDialog.evaluate(element=>element.open),true);
  await page.locator('#class-form [name="name"]').fill('Grupo B');
  await page.locator('#class-form [name="shift"]').fill('Tarde');
  await page.locator('#class-form [name="capacity"]').fill('12');
  await page.locator('#class-form [name="year"]').selectOption('10');
  await page.locator('#class-form [name="evaluationModes"]').fill('Notas, Frequência');
  await page.locator('#class-form button[type="submit"]').click();
  await classDialog.waitFor({state:'hidden'});
  const classWrite=writes.find(item=>item.path.endsWith('/academic/classes'));assert.ok(classWrite);assert.equal(JSON.parse(classWrite.body).name,'Grupo B');
});
test('configuração de matrículas permite editar o processo',async()=>{
  const config={unit:1,year:10,portalEnabled:true,reenrollmentEnabled:true,financialStageRequired:false,documentsRequiredBeforeApproval:true,instructions:'Instruções atuais',terms:'Termos atuais',updatedAt:'2026-11-30T12:00:00Z'};
  const phaseFixture=[{id:71,unit:1,year:10,name:'Cadastro',phaseType:'Cadastro',position:1,required:true,active:true},{id:72,unit:1,year:10,name:'Documentos',phaseType:'Documentos',position:2,required:true,active:true}];
  const documentFixture=[{id:81,name:'Certidão de nascimento',appliesTo:'Aluno',required:true,active:true,notes:'Cópia legível'},{id:82,name:'Autorização de imagem',appliesTo:'Matrícula',required:false,active:false,notes:''}];
  const settingsResponse=(fixture,route)=>{const req=route.request();if(req.method()!=='GET')writes.push({path:new URL(req.url()).pathname,body:req.postData()});return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)});};
  await page.route('**/enrollment-settings/10/phases',route=>settingsResponse(phaseFixture,route));
  await page.route('**/enrollment-settings/10',route=>settingsResponse(config,route));
  await page.route('**/required-documents',route=>settingsResponse(documentFixture,route));
  await open('config-matriculas');
  assert.equal(await page.locator('.settings-stat').count(),0);
  assert.equal(await page.locator('.settings-count').count(),0);
  assert.doesNotMatch(await page.locator('#app').innerText(),/Defina quando as inscrições ficam disponíveis|Organize a ordem da análise|Defina o que precisa ser apresentado|\d+\s+ativ[ao]s?\b/);
  assert.equal(await page.locator('.settings-phase').count(),2);
  assert.equal(await page.locator('.settings-document').count(),2);
  assert.equal(await page.locator('.settings-aside').count(),0);
  assert.doesNotMatch(await page.locator('#app').innerText(),/Visão geral|Dica|Ainda não salvo|As alterações valem/);
  assert.equal(await page.locator('#settings-year-filter button').count(),0);
  assert.equal(await page.locator('#settings-year-filter label').count(),0);
  assert.equal(await page.locator('#settings-year-filter [name="year"]').getAttribute('aria-label'),'Ano letivo');
  assert.deepEqual(await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Adicionar fase','Imprimir configuração de matrículas']);
  await page.locator('.settings-switch-row').filter({hasText:'Portal de pré-matrícula'}).click();
  assert.equal(await page.locator('#enrollment-settings-form input[name="portalEnabled"]').isChecked(),false);
  await page.getByRole('button',{name:'Salvar configurações'}).click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Configurações salvas'));
  const saved=writes.find(item=>item.path.endsWith('/enrollment-settings/10'));assert.ok(saved);assert.equal(JSON.parse(saved.body).portalEnabled,false);
  await page.getByRole('button',{name:'Nova fase'}).click();
  assert.equal(await page.locator('#phase-dialog').evaluate(element=>element.open),true);
  assert.equal(await page.locator('#phase-form').isVisible(),true);
  assert.equal(await page.locator('#phase-form [name="position"]').inputValue(),'3');
  await page.locator('#phase-form [name="name"]').fill('Entrevista');
  await page.locator('#phase-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Registro salvo'));
  const phaseWrite=writes.find(item=>item.path.endsWith('/phases'));assert.ok(phaseWrite);assert.deepEqual(JSON.parse(phaseWrite.body),{name:'Entrevista',phaseType:'Cadastro',position:3,required:true,active:true});
  assert.equal(await page.locator('[data-phase-active="71"]').getAttribute('aria-label'),'Desativar fase Cadastro');
  await page.locator('[data-phase-active="71"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Fase desativada'));
  const phaseToggle=writes.filter(item=>item.path.endsWith('/phases/71')).at(-1);assert.ok(phaseToggle);assert.deepEqual(JSON.parse(phaseToggle.body),{name:'Cadastro',phaseType:'Cadastro',position:1,required:true,active:false});
  await page.getByRole('button',{name:'Novo documento'}).click();
  assert.equal(await page.locator('#required-document-dialog').evaluate(element=>element.open),true);
  assert.equal(await page.locator('#required-document-form').isVisible(),true);
  await page.locator('#required-document-form [name="name"]').fill('RG');
  await page.locator('#required-document-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Registro salvo'));
  const documentWrite=writes.find(item=>item.path.endsWith('/required-documents'));assert.ok(documentWrite);assert.deepEqual(JSON.parse(documentWrite.body),{name:'RG',appliesTo:'Aluno',notes:'',required:true,active:true});
  assert.equal(await page.locator('[data-requirement-required="81"]').getAttribute('aria-label'),'Tornar documento opcional');
  assert.equal(await page.locator('[data-requirement-active="81"]').getAttribute('aria-label'),'Desativar documento');
  assert.equal(await page.locator('[data-requirement-required="82"]').getAttribute('aria-label'),'Tornar documento obrigatório');
  assert.equal(await page.locator('[data-requirement-active="82"]').getAttribute('aria-label'),'Ativar documento');
  await page.locator('[data-requirement-required="81"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('opcional'));
  const optionalWrite=writes.filter(item=>item.path.endsWith('/required-documents/81')).at(-1);assert.ok(optionalWrite);assert.deepEqual(JSON.parse(optionalWrite.body),{name:'Certidão de nascimento',appliesTo:'Aluno',required:false,active:true,notes:'Cópia legível'});
  await page.locator('[data-requirement-active="81"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('desativado'));
  const inactiveWrite=writes.filter(item=>item.path.endsWith('/required-documents/81')).at(-1);assert.ok(inactiveWrite);assert.deepEqual(JSON.parse(inactiveWrite.body),{name:'Certidão de nascimento',appliesTo:'Aluno',required:true,active:false,notes:'Cópia legível'});
  const assertPlusOnTitleAxis=async(card,action)=>{const titleBox=await page.locator(`${card} h2`).boundingBox();const plusBox=await page.locator(`${card} ${action}`).boundingBox();assert.ok(titleBox&&plusBox);assert.ok(Math.abs(titleBox.y+titleBox.height/2-(plusBox.y+plusBox.height/2))<=12,'+ deve ficar próximo ao eixo do título');};
  const assertSettingsPlusButtons=async()=>{await assertPlusOnTitleAxis('#settings-phases','[data-open-phase-modal]');await assertPlusOnTitleAxis('#settings-documents','[data-open-required-document]');};
  await assertSettingsPlusButtons();
  await page.setViewportSize({width:1280,height:844});
  await page.locator('#settings-year-filter [name="year"]').selectOption('11');
  await page.waitForFunction(()=>location.search.includes('year=11'));
});
test('ações do título permanecem no mesmo eixo em desktop',async()=>{
  const cases=[['pessoas','Pessoas'],['alunos','Participantes'],['prematriculas','Pré-matrículas'],['matriculas','Matrículas'],['disciplinas','Matérias'],['historico-unidade','Histórico'],['documentos-aluno','Documentos'],['documentos-aluno?student=2','Documentos'],['uniformes','Uniformes'],['almoxarifado','Estoque'],['unidades','Unidades'],['anos','Anos letivos'],['turmas','Turmas']];
  for(const width of [1280]){
    await page.setViewportSize({width,height:844});
    await open('inicio');
    for(const [route,label] of cases){
      await go(route);
      const title=page.locator('.page-heading h1'),actions=page.locator('.page-heading-actions');
      assert.equal(await actions.count(),1,`${route}@${width}`);
      const titleBox=await title.boundingBox(),actionsBox=await actions.boundingBox();
      assert.ok(titleBox&&actionsBox,route);
      assert.ok(actionsBox.y<titleBox.y+titleBox.height&&actionsBox.y+actionsBox.height>titleBox.y,`${route}@${width}: ações fora do eixo do título`);
      assert.ok(actionsBox.x>=titleBox.x,`${route}@${width}: ações antes do título`);
      assert.ok(actionsBox.x+actionsBox.width<=width,`${route}@${width}: ações ultrapassam a tela`);
      assert.match((await title.innerText()).trim(),new RegExp(`^${label}`),`${route}@${width}`);
    }
  }
});
test('cancelar análise de inscrição interrompe a operação',async()=>{
 await page.route('**/enrollment-applications',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:90,year:10,studentName:'Participante',kind:'Nova matrícula',yearName:'2026',guardianName:'Contato',guardianPhone:'',status:'Recebida'}])}));
 await open('prematriculas');await page.locator('[data-open-application-review]').first().click();await page.locator('[data-cancel-application-review]').click();assert.equal(writes.length,0);
});
test('transferências e rematrícula abrem pela URL e solicitam uma única confirmação',async()=>{
 const destinations=[
   {...classes[0],id:21,name:'Nova turma',groupName:'Nova turma'},
   {...classes[0],id:22,year:11,yearName:'2027',name:'Novo período',groupName:'Novo período'}
 ];
 await page.route('**/units/1/academic/classes',route=>route.fulfill({json:[...classes,...destinations]}));
 await page.route('**/units/2/academic/classes',route=>route.fulfill({json:[{...classes[0],id:23,unit:2,name:'Turma destino',groupName:'Turma destino'}]}));
 const scenarios=[
   {operation:'class-transfer-form',id:21,path:'class-transfer'},
   {operation:'reenrollment-form',id:22,path:'reenrollment'},
   {operation:'unit-transfer-form',id:23,path:'unit-transfer',unit:2}
 ];
 for(const scenario of scenarios){
   await open(`matriculas?modal=matricula-30-${scenario.operation}`);
   const card=page.locator('#enrollment-action-card[open]');
   await card.waitFor();
   assert.equal(await card.locator('button[type=submit]').count(),0);
   const choose=async()=>{
     if(scenario.unit)await card.locator('[name=destinationUnit]').selectOption(String(scenario.unit));
     await card.locator('[name=destinationClass]').selectOption(String(scenario.id));
   };
   await choose();
   const confirmation=page.locator('.confirm-action-dialog[open]');
   await confirmation.getByRole('button',{name:'Cancelar'}).click();
   assert.equal(writes.length,0);
   await page.waitForFunction(()=>document.querySelector('#enrollment-action-card [name=destinationClass]')?.value==='');
   await choose();
   await confirmation.getByRole('button',{name:'Confirmar operação'}).click();
   await card.waitFor({state:'detached'});
   const write=writes.pop();
   assert.ok(write.path.endsWith(`/30/${scenario.path}`));
   assert.deepEqual(JSON.parse(write.body),{...(scenario.unit?{destinationUnit:scenario.unit}:{}),destinationClass:scenario.id});
   await page.waitForFunction(()=>!location.search.includes('modal='));
 }
 assert.deepEqual(errors,[]);
});
test('gerar convite não registra envio por email ou WhatsApp',async()=>{
 await page.route('**/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([...classes,{...classes[0],id:21,year:11,yearName:'2027',name:'Grupo B'}])}));
 await open('matriculas');
 await page.locator('[data-enrollment-actions]').click();
 const card=page.locator('#enrollment-action-card');await card.waitFor();
 await card.locator('[data-enrollment-operation="invitation-form"]').click();
 await card.locator('[name="destinationClass"]').selectOption('21');
 await card.getByRole('button',{name:'Gerar link de rematrícula'}).click();
 await card.getByLabel('Link do convite').waitFor();
 assert.match(await card.getByLabel('Link do convite').inputValue(),/\/rematricula\?token=test-token$/);
 assert.equal(writes.filter(write=>write.path.endsWith('/sent')).length,0);assert.equal(writes.filter(write=>write.path.endsWith('/reenrollment-invitations')).length,1);
});
test('turmas cadastra variações de classe em uma única operação',async()=>{
  await open('turmas');
  await page.locator('[data-open-class]').click();
  const dialog=page.locator('#class-dialog');
  await dialog.locator('[name="year"]').selectOption('10');
  await dialog.locator('[name="name"]').fill('Esmeralda');
  await dialog.locator('[name="shift"]').fill('Tarde');
  await dialog.locator('[name="capacity"]').fill('20');
  await dialog.locator('[name="evaluationModes"]').fill('Notas, Frequência');
  await dialog.locator('[name="variations"]').fill('A, B');
  await dialog.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Turma cadastrada.');
  const write=writes.find(item=>item.path.endsWith('/academic/classes'));
  assert.ok(write);
  const payload=JSON.parse(write.body);
  assert.equal(payload.name,'Esmeralda');
  assert.deepEqual(payload.variations,['A','B']);
  assert.deepEqual(payload.evaluationModes,['Notas','Frequência']);
  assert.equal(payload.year,10);
});

test('modal de turma remove curso, etapa e nível e usa vagas',async()=>{
  await open('turmas');
  await page.locator('[data-open-class]').click();
  const dialog=page.locator('#class-dialog');
  assert.equal(await dialog.locator('[name="course"]').count(),0);
  assert.equal(await dialog.locator('[name="stage"]').count(),0);
  assert.equal(await dialog.locator('[name="grade"]').count(),0);
  assert.equal(await dialog.locator('[name="capacity"]').count(),1);
  assert.match(await dialog.innerText(),/Vagas/);
  assert.equal(await dialog.locator('[data-variations-toggle]').count(),0);
  assert.equal(await dialog.locator('[name="variations"]').count(),1);
  assert.equal(await dialog.locator('[name="variations"]').isVisible(),true);
  assert.match(await dialog.innerText(),/Separe por vírgula/);
  assert.equal(await dialog.locator('[name="evaluationMode"]').count(),0);
  assert.equal(await dialog.locator('fieldset.mode-picker').count(),0);
  assert.equal(await dialog.locator('[name="evaluationModes"]').count(),1);
  assert.equal(await dialog.locator('.evaluation-mode-field').count(),1);
  const formBox=await dialog.locator('#class-form').boundingBox();
  const comboBox=await dialog.locator('.combo-field').boundingBox();
  assert.ok(comboBox.width>=formBox.width*0.9,'acompanhamento deve ocupar a largura do formulário');
  assert.equal(await dialog.locator('[data-combo-toggle]').count(),1);
  assert.equal(await dialog.locator('[data-combo-menu]').isVisible(),false);
  await dialog.locator('[data-combo-toggle]').click();
  assert.equal(await dialog.locator('[data-combo-menu]').isVisible(),true);
  assert.equal(await dialog.locator('[data-combo-value]').count(),4);
  await dialog.locator('[data-combo-value="Notas"]').click();
  assert.equal(await dialog.locator('[name="evaluationModes"]').inputValue(),'Notas');
  assert.match(await dialog.locator('.evaluation-mode-field').innerText(),/Acompanhamento padrão \* \(escolha 2 ou mais\)/);
  assert.equal(await dialog.locator('.actions .modal-cancel').count(),1);
  assert.equal(await dialog.locator('form > .modal-cancel').count(),0);
  assert.deepEqual(await page.locator('#app table thead th').allTextContents(),['Turma','Classe','Ano','Turno','Ações']);
});

test('modal de turma exige duas formas de acompanhamento',async()=>{
  await open('turmas');
  await page.locator('[data-open-class]').click();
  const dialog=page.locator('#class-dialog');
  await dialog.locator('[name="year"]').selectOption('10');
  await dialog.locator('[name="name"]').fill('Modalidade única');
  await dialog.locator('[name="shift"]').fill('Tarde');
  await dialog.locator('[name="capacity"]').fill('10');
  await dialog.locator('[name="evaluationModes"]').fill('Notas');
  await dialog.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('pelo menos duas'));
  assert.equal(writes.filter(item=>item.path.endsWith('/academic/classes')).length,0);
  assert.equal(await dialog.evaluate(element=>element.open),true);
});
test('edição de turma exibe e envia as variações existentes',async()=>{
  await page.route('**/api/v1/units/1/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:20,unit:1,year:10,yearName:'2026',name:'Esmeralda A',groupName:'Esmeralda',section:'A',shift:'Tarde',capacity:10,occupied:1,available:9,evaluationMode:'Notas, Frequência',evaluationModes:['Notas','Frequência']},
    {id:21,unit:1,year:10,yearName:'2026',name:'Esmeralda B',groupName:'Esmeralda',section:'B',shift:'Tarde',capacity:10,occupied:0,available:10,evaluationMode:'Notas, Frequência',evaluationModes:['Notas','Frequência']}
  ])}));
  await open('turmas');
  assert.equal(await page.locator('#app table tbody tr').count(),2);
  assert.match(await page.locator('#app table tbody tr').first().innerText(),/Esmeralda/);
  assert.match(await page.locator('#app table tbody tr').first().innerText(),/2026/);
  await page.locator('[data-edit-academic="20"]').click();
  const dialog=page.locator('dialog[open]');
  await dialog.waitFor();
  assert.equal(await dialog.locator('.modal-cancel').count(),1);
  assert.equal(await dialog.locator('.actions .modal-cancel').count(),1);
  assert.equal(await dialog.locator('form > .modal-cancel').count(),0);
  assert.equal(await dialog.locator('[data-variations-toggle]').count(),0);
  assert.equal(await dialog.locator('[name="variations"]').inputValue(),'A, B');
  assert.equal(await dialog.locator('[name="evaluationModes"]').inputValue(),'Notas, Frequência');
  await dialog.locator('[name="variations"]').fill('A, B, C');
  await dialog.locator('[name="evaluationModes"]').fill('Notas, Relatório narrativo');
  await dialog.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Cadastro atualizado.');
  const write=writes.filter(item=>item.path.endsWith('/academic/classes/20')).at(-1);
  assert.ok(write);
  assert.deepEqual(JSON.parse(write.body).variations,['A','B','C']);
  assert.deepEqual(JSON.parse(write.body).evaluationModes,['Notas','Relatório narrativo']);
});

test('prévia do planejamento mostra seus dados e pode ser aberta pela URL',async()=>{
  await page.route('**/api/v1/units/1/lesson-plans',route=>route.fulfill({json:[{
    id:40,title:'Aula de frações',className:'Grupo A',subjectName:'Matemática',objective:'Comparar frações',status:'ENVIADO'
  }]}));
  await open('aulas?print=plan-40');
  const dialog=page.locator('.print-dialog--plan[open]');
  await dialog.waitFor();
  assert.match(await dialog.locator('.print-sheet-plan').innerText(),/Comparar frações/);
  await dialog.getByRole('button',{name:'Cancelar'}).click();
  await page.waitForFunction(()=>!location.search.includes('print='));
});
test('planejamento não exibe aviso de matéria sem vínculo',async()=>{
  await page.route('**/api/v1/units/1/academic/subjects',route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  await open('aulas?new=1');
  const text=await page.locator('#lesson-plan-dialog').innerText();
  assert.doesNotMatch(text,/Não há opções disponíveis em Matéria/);
  assert.equal(await page.locator('#lesson-plan-form').count(),1);
});

test('seleção de turma Esmeralda revela o campo classe A ou B',async()=>{
  await page.route('**/api/v1/units/1/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:20,unit:1,year:10,yearName:'2026',name:'Esmeralda A',groupName:'Esmeralda',section:'A',course:'Matemática',stage:'',grade:'',shift:'Tarde',capacity:10,occupied:1,available:9},
    {id:21,unit:1,year:10,yearName:'2026',name:'Esmeralda B',groupName:'Esmeralda',section:'B',course:'Matemática',stage:'',grade:'',shift:'Tarde',capacity:10,occupied:0,available:10}
  ])}));
  await open('matriculas');
  await page.getByRole('button',{name:'Nova matrícula'}).click();
  const picker=page.locator('#enrollment-create-card .class-picker');
  await picker.waitFor();
  const selects=picker.locator('select');
  assert.equal(await selects.count(),3);
  assert.equal(await picker.locator('.class-picker-section').isVisible(),false);
  await selects.nth(0).selectOption({label:'Esmeralda'});
  assert.equal(await picker.locator('.class-picker-section').isVisible(),true);
  const sectionOptions=await selects.nth(1).locator('option').allTextContents();
  assert.deepEqual(sectionOptions,['A','B']);
  await selects.nth(1).selectOption('21');
  assert.equal(await selects.nth(2).inputValue(),'21');
});

test('planejamento de aulas exige a classe quando a turma tem variações',async()=>{
  await page.route('**/api/v1/units/1/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:20,unit:1,year:10,yearName:'2026',name:'Esmeralda A',groupName:'Esmeralda',section:'A',course:'Matemática',stage:'',grade:'',shift:'Tarde',capacity:10,occupied:1,available:9},
    {id:21,unit:1,year:10,yearName:'2026',name:'Esmeralda B',groupName:'Esmeralda',section:'B',course:'Matemática',stage:'',grade:'',shift:'Tarde',capacity:10,occupied:0,available:10}
  ])}));
  await open('aulas');
  await page.locator('[data-open-lesson-plan]').click();
  await page.locator('#lesson-plan-dialog').waitFor();
  const picker=page.locator('#lesson-plan-form .class-picker');
  await picker.waitFor();
  const selects=picker.locator('select');
  const section=picker.locator('.class-picker-section');
  assert.equal(await section.isVisible(),false);
  await selects.nth(0).selectOption({label:'Esmeralda'});
  assert.equal(await section.isVisible(),true);
  assert.equal(await selects.nth(1).evaluate(element=>element.required),true);
  await selects.nth(1).selectOption('21');
  assert.equal(await selects.nth(2).inputValue(),'21');
  assert.equal(await page.locator('#lesson-plan-form [name="title"]').evaluate(element=>element.required),false);
  assert.equal(await page.locator('#lesson-plan-form [name="level"]').evaluate(element=>element.required),true);
  assert.equal(await page.locator('#lesson-plan-form [name="scheduledOn"]').evaluate(element=>element.required),true);
  assert.equal(await page.locator('#lesson-plan-form [name="objective"]').evaluate(element=>element.required),true);
  assert.equal(await page.locator('#lesson-plan-form [name="referenceStart"]').evaluate(element=>element.required),false);
  assert.equal(await page.locator('#lesson-plan-form [name="referenceEnd"]').evaluate(element=>element.required),false);
  assert.match(await section.innerText(),/Classe \*/);
  const labels=await page.locator('#lesson-plan-form label').allTextContents();
  assert.ok(labels.some(text=>text.trim()==='Título do planejamento'),'título sem marca de obrigatório');
  assert.ok(labels.some(text=>text.trim().startsWith('Objetivo da aula *')),'objetivo marcado como obrigatório');
  assert.ok(labels.some(text=>text.trim().startsWith('Turma *')),'turma marcada como obrigatória');
  assert.ok(labels.some(text=>/Início da referência/.test(text)),'referência presente');
  assert.ok(!labels.some(text=>/Título do planejamento/.test(text)&&/opcional/.test(text)),'título não pode exibir opcional');
  assert.ok(!labels.some(text=>/Data da aula/.test(text)&&/opcional/.test(text)),'data da aula não pode exibir opcional');
  assert.equal(await page.locator('#lesson-plan-form [name="provocation"]').evaluate(element=>element.tagName),'INPUT');
  assert.equal(await page.locator('#lesson-plan-form [name="evaluation"]').evaluate(element=>element.tagName),'INPUT');
  assert.equal(await page.locator('#lesson-plan-form [data-tag-field="bnccSkills"]').getAttribute('data-max-items'),'15');
  assert.equal(await page.locator('#lesson-plan-form [data-tag-field="methodology"]').getAttribute('data-max-items'),'5');
  assert.equal(await page.locator('#lesson-plan-form [data-tag-field="activities"]').getAttribute('data-max-items'),'10');
  assert.equal(await page.locator('#lesson-plan-form .field-full textarea[name="notes"]').count(),1);
  assert.equal(await page.locator('#lesson-plan-form [data-attachment-counter]').innerText(),'0/5');
  assert.match(await page.locator('#lesson-plan-form').innerText(),/50 MB/);
});

test('planejamento de aulas anexa arquivos e lista os existentes',async()=>{
  await page.route('**/api/v1/units/1/people',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    ...people,{id:9,unit:1,name:'Professor Fictício',category:'Professor'}
  ])}));
  const plan={id:99,unit:1,classId:20,className:'Esmeralda A',section:'A',subjectId:50,subjectName:'Matemática',teacherId:9,teacherName:'Professor Fictício',level:'LESSON',title:'Plano com anexo',scheduledOn:'2026-03-01',referenceStart:'2026-03-01',referenceEnd:'2026-03-31',startsOn:'2026-03-01',endsOn:'2026-03-31',status:'RASCUNHO',objective:'Objetivo',provocation:'Provocação',referencesText:'Referências',warmup:'Acolhida',creation:'Criação',sharing:'Compartilhamento',resources:'Recursos',methodology:'Metodologia',activities:'Atividades',evaluation:'Avaliação',notes:'Observações',bnccSkills:['EF05MA03'],createdAt:'2026-03-01T10:00:00Z'};
  await page.route(/\/api\/v1\/units\/1\/lesson-plans(?:\/.*)?$/,route=>{
    const request=route.request(),pathname=new URL(request.url()).pathname,method=request.method();
    const reply=value=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
    if(method==='GET'&&pathname.endsWith('/lesson-plans'))return reply([plan]);
    if(method==='GET'&&pathname.endsWith('/attachments'))return reply([{id:7,unit:1,lessonPlan:99,fileName:'roteiro.pdf',mimeType:'application/pdf',sizeBytes:2048,createdAt:'2026-03-01T10:00:00Z'}]);
    if(method!=='GET')writes.push({path:pathname,body:request.postData()});
    return reply({id:99});
  });
  await open('aulas?plan=99');
  assert.equal(await page.locator('#lesson-plan-form [name="attachments"][multiple]').count(),1);
  assert.equal(await page.locator('#lesson-plan-form [data-attachment-counter]').innerText(),'1/5');
  assert.match(await page.locator('#app').innerText(),/roteiro\.pdf/);
  assert.equal(await page.locator('a[href$="/lesson-plans/99/attachments/7/download"]').count(),1);
  await page.locator('#lesson-plan-form [name="attachments"]').setInputFiles([
    {name:'plano.pdf',mimeType:'application/pdf',buffer:Buffer.from('plano')},
    {name:'imagem.png',mimeType:'image/png',buffer:Buffer.from('imagem')}
  ]);
  const planLabels=await page.locator('#lesson-plan-form label').allTextContents();
  assert.ok(planLabels.every(text=>!/opcional/i.test(text)),'nenhum rótulo pode exibir (opcional)');
  await page.locator('#lesson-plan-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('2 arquivo(s)'));
  const uploads=writes.filter(item=>item.path.endsWith('/lesson-plans/99/attachments'));
  assert.equal(uploads.length,2);
  assert.ok(writes.some(item=>item.path.endsWith('/lesson-plans/99/submit')));
  assert.match(uploads[0].body,/filename="plano.pdf"/);
  assert.match(uploads[1].body,/filename="imagem.png"/);
});

test('matrículas remove formulários inline e abre nova inscrição em modal',async()=>{
 await page.route('**/api/v1/units/1/students',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([...people,{id:9,unit:1,name:'Professor Fictício',category:'Professor'}])}));
 await open('matriculas');
 assert.equal(await page.locator('#enrollment-form').count(),0);
 assert.equal(await page.locator('#app').getByText('Operações de matrícula').count(),0);
 const heading=page.locator('.page-heading-actions');
 assert.equal(await heading.getByRole('button',{name:'Nova matrícula'}).count(),1);
 assert.equal(await heading.locator('a.icon-action').count(),1);
 assert.equal(await heading.locator('button.icon-action').count(),2);
 assert.equal((await heading.locator('button.icon-action').allTextContents()).join('').trim(),'');
 assert.equal(await heading.getByRole('button',{name:'Imprimir relatório'}).count(),1);
 await page.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed+=1;};});
 await heading.getByRole('button',{name:'Imprimir relatório'}).click();
 await confirmPrint();
 assert.equal(await page.evaluate(()=>window.__printed),1);
 await heading.getByRole('button',{name:'Nova matrícula'}).click();
 const card=page.locator('#enrollment-create-card');await card.waitFor();
 assert.equal(await card.evaluate(element=>element.tagName),'DIALOG');
 const studentOptions=await card.locator('[name="student"] option').allTextContents();
 assert.equal(studentOptions.some(text=>/Professor Fictício/.test(text)),false);
 assert.ok(studentOptions.some(text=>/Nome igual/.test(text)));
 await card.locator('[name="student"]').selectOption('1');
 await card.locator('[name="schoolClass"]').selectOption('20');
 await card.locator('[name="origin"]').fill('Matrícula presencial');
 await card.locator('form button[type=submit]').click({noWaitAfter:true});
 await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Matrícula registrada'));
 const body=JSON.parse(writes.find(write=>write.path.endsWith('/enrollments')).body);
 assert.equal(body.student,1);assert.equal(body.schoolClass,20);assert.equal(body.origin,'Matrícula presencial');
});
test('ações de matrícula permanecem na linha do título em desktop',async()=>{
 await open('matriculas');
 const heading=page.locator('.page-heading');
 const actions=page.locator('[data-heading-actions]');
 for(const width of [1280]){
   await page.setViewportSize({width,height:800});await page.waitForTimeout(120);
   const titleBox=await heading.locator('h1').boundingBox(),actionsBox=await actions.boundingBox();
   assert.ok(actionsBox.y<titleBox.y+titleBox.height,`${width}: ações desceram para outra linha`);
   assert.ok(actionsBox.x+actionsBox.width<=width,`${width}: ações ultrapassaram a tela`);
 }
 assert.equal(await page.locator('[data-new-enrollment]').isVisible(),true);
 assert.equal(await page.locator('[data-secondary-action]').first().isVisible(),true);
 await page.setViewportSize({width:1280,height:720});
});
test('pré-matrículas usa +, ações em ícones e ordenação seletiva',async()=>{
 preEnrollmentsFixture=[
  {id:90,year:10,student:1,studentName:'Zélia',kind:'Nova matrícula',yearName:'2026',guardianName:'Resp A',guardianPhone:'',origin:'Portal',status:'Recebida'},
  {id:91,year:11,student:2,studentName:'Ana',kind:'Rematrícula',yearName:'2027',guardianName:'Resp B',guardianPhone:'',origin:'Portal',status:'Deferida'},
  {id:92,year:10,student:null,studentName:'Bruno',kind:'Nova matrícula',yearName:'2026',guardianName:'Resp C',guardianPhone:'',origin:'Portal',status:'Convertida',createdEnrollment:30}
 ];
 await open('prematriculas');
 assert.doesNotMatch(await page.locator('#app').innerText(),/Pré-matrículas geradas pela ficha do aluno/);
 assert.equal(await page.getByRole('button',{name:'Nova inscrição'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Imprimir pré-matrículas'}).count(),1);
 assert.equal(await page.locator('#application-form').isVisible(),false);
 await page.getByRole('button',{name:'Nova inscrição'}).click();
 await page.locator('#application-form').waitFor({state:'visible'});
 await page.locator('#application-dialog .modal-cancel').click();
 assert.equal(await page.locator('#application-form').isVisible(),false);
 const table=page.locator('#app table').first();
 for(const index of [0,1,2,3,6])assert.equal(await table.locator(`[data-table-sort="${index}"]`).count(),1,`coluna ${index}`);
 for(const index of [4,5,7])assert.equal(await table.locator(`[data-table-sort="${index}"]`).count(),0,`coluna ${index}`);
 assert.equal(await table.locator('.row-actions .icon-action').count(),6);
  assert.equal(await table.locator('[data-open-application-review][aria-label="Analisar inscrição de Zélia"]').count(),1);
  assert.equal(await table.locator('[data-open-application-review][aria-label="Analisar inscrição de Ana"]').count(),1);
 assert.equal(await table.getByRole('button',{name:'Escolher turma e inscrever Ana'}).count(),1);
 const column=async index=>(await table.locator(`tbody tr td:nth-child(${index})`).allTextContents()).map(value=>value.trim());
 await table.locator('[data-table-sort="6"]').click();
 assert.deepEqual(await column(7),['Convertida','Deferida','Recebida']);
 await table.locator('[data-table-sort="6"]').click();
 assert.deepEqual(await column(7),['Recebida','Deferida','Convertida']);
});
test('inscrição indeferida vira arquivada e pode voltar a deferida',async()=>{
 preEnrollmentsFixture=[
  {id:93,year:10,student:1,studentName:'Arquivada',kind:'Nova matrícula',yearName:'2026',guardianName:'Resp A',guardianPhone:'',origin:'Portal',status:'Indeferida'},
  {id:94,year:11,student:2,studentName:'Deferida',kind:'Rematrícula',yearName:'2027',guardianName:'Resp B',guardianPhone:'',origin:'Portal',status:'Deferida'}
 ];
 await page.route('**/enrollment-applications/*/status',async route=>{
  const body=JSON.parse(route.request().postData());
  const item=preEnrollmentsFixture.find(entry=>entry.id===Number(route.request().url().split('/').at(-2)));
  item.status=body.status;
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(item)});
 });
 await open('prematriculas');
 assert.doesNotMatch(await page.locator('#app table tbody').innerText(),/Arquivada/);
 assert.equal(await page.locator('#app table tbody tr:visible').count(),1);
 assert.equal(await page.locator('#app #application-filter').count(),1);
 await page.locator('#application-filter [name="status"]').selectOption('Indeferida');
 await page.waitForFunction(()=>location.search.includes('status=Indeferida'));
 await page.waitForFunction(()=>!document.querySelector('#app').hasAttribute('aria-busy'));
 assert.match(await page.locator('#app table tbody').innerText(),/Arquivada/);
 assert.equal(await page.locator('#app table tbody tr:visible').count(),1);
 const reopen=page.getByRole('button',{name:'Tornar inscrição de Arquivada deferida'});
 assert.equal(await reopen.count(),1);
 await reopen.click();
 const review=page.locator('#application-review-form');
 assert.equal(await review.locator('[name=status][value=Deferida]').isChecked(),true);
 await review.locator('[name=reviewNotes]').fill('documentos conferidos');
 await review.getByRole('button',{name:'Salvar análise'}).click();
 await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Inscrição deferida'));
 await page.waitForFunction(()=>location.pathname+location.search==='/prematriculas');
 await page.waitForFunction(()=>!document.querySelector('#app').hasAttribute('aria-busy'));
 assert.equal(await page.locator('#app #application-filter').count(),1);
 const row=page.locator('#app table tbody tr').filter({hasText:'Arquivada'});
 await row.waitFor();
 assert.match(await row.innerText(),/Deferida/);
 assert.equal(await row.getByRole('button',{name:'Tornar inscrição de Arquivada deferida'}).count(),0);
 assert.equal(await row.getByRole('button',{name:'Escolher turma e inscrever Arquivada'}).count(),1);
});
test('deferir remove as decisões da linha',async()=>{
 preEnrollmentsFixture=[{id:95,year:10,student:1,studentName:'Pendente',kind:'Nova matrícula',yearName:'2026',guardianName:'Resp A',guardianPhone:'',origin:'Portal',status:'Recebida'}];
 await page.route('**/enrollment-applications/*/status',async route=>{
  const body=JSON.parse(route.request().postData());
  const item=preEnrollmentsFixture.find(entry=>entry.id===Number(route.request().url().split('/').at(-2)));
  item.status=body.status;
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(item)});
 });
 await open('prematriculas');
 await page.locator('[data-open-application-review]').click();
 const review=page.locator('#application-review-form');
 await review.locator('[name=status][value=Deferida]').check();
 await review.getByRole('button',{name:'Salvar análise'}).click();
 await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Inscrição deferida'));
 assert.match(await page.locator('#app table tbody').innerText(),/Deferida/);
 assert.equal(await page.locator('[data-open-application-review][data-status=Deferida]').count(),1);
 assert.equal(await page.locator('[data-convert-application]').count(),1);
});
test('indeferir arquiva e oculta a inscrição',async()=>{
 preEnrollmentsFixture=[{id:96,year:10,student:1,studentName:'Recusada',kind:'Nova matrícula',yearName:'2026',guardianName:'Resp A',guardianPhone:'',origin:'Portal',status:'Recebida'}];
 await page.route('**/enrollment-applications/*/status',async route=>{
  const body=JSON.parse(route.request().postData());
  const item=preEnrollmentsFixture.find(entry=>entry.id===Number(route.request().url().split('/').at(-2)));
  item.status=body.status;
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(item)});
 });
 await open('prematriculas');
 await page.locator('[data-open-application-review]').click();
 const review=page.locator('#application-review-form');
 await review.locator('[name=status][value=Indeferida]').check();
 await review.getByRole('button',{name:'Salvar análise'}).click();
 await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Inscrição recusada'));
 assert.doesNotMatch(await page.locator('#app table tbody').innerText(),/Recusada/);
 await page.locator('#application-filter [name="status"]').selectOption('Indeferida');
 await page.waitForFunction(()=>location.search.includes('status=Indeferida'));
 await page.waitForFunction(()=>!document.querySelector('#app').hasAttribute('aria-busy'));
 await page.locator('#app table tbody').getByText('Recusada').waitFor();
 assert.match(await page.locator('#app table tbody').innerText(),/Recusada/);
 assert.match(await page.locator('#app table tbody').innerText(),/Arquivada/);
});
test('documentos da inscrição exige motivo só na dispensa e estiliza arquivo',async()=>{
 preEnrollmentsFixture=[{id:90,year:10,student:1,studentName:'Zélia',kind:'Nova matrícula',yearName:'2026',guardianName:'Resp A',guardianPhone:'',origin:'Portal',status:'Recebida'}];
 await open('prematriculas');
 await page.locator('[data-application-documents="90"]').click();
 const dialog=page.locator('dialog').filter({hasText:'Documentos da inscrição'});
 await dialog.waitFor();
 assert.equal(await dialog.evaluate(el=>getComputedStyle(el).scrollbarWidth),'none');
 const form=dialog.locator('form');
 const notes=form.locator('[name="notes"]');
 const file=form.locator('[name="file"]');
 assert.equal(await notes.isVisible(),true);
 assert.equal(await notes.evaluate(el=>el.required),false);
 assert.equal(await file.evaluate(el=>el.required),true);
 assert.equal(await form.locator('.file-control').count(),1);
 assert.match(await form.locator('.file-control').innerText(),/Escolher arquivo/);
 assert.match(await form.locator('[data-file-label]').innerText(),/Arquivo \*/);
 await form.locator('[name="status"]').selectOption('Dispensado');
 assert.equal(await notes.isVisible(),true);
 assert.equal(await notes.evaluate(el=>el.required),true);
 assert.equal(await file.evaluate(el=>el.required),false);
 assert.equal((await form.locator('[data-file-label]').innerText()).trim(),'Arquivo');
 await file.setInputFiles({name:'comprovante.pdf',mimeType:'application/pdf',buffer:Buffer.from('pdf')});
 assert.equal(await form.locator('[data-file-name]').innerText(),'comprovante.pdf');
 await form.locator('[name="status"]').selectOption('Validado');
 assert.equal(await notes.isVisible(),true);
 assert.equal(await file.evaluate(el=>el.required),true);
 assert.equal(await notes.isDisabled(),false);
});
test('nova inscrição é rápida, sugere aluno e reaproveita cadastro existente',async()=>{
 await page.route('**/api/v1/units/1/academic/classes',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([...classes,{...classes[0],id:21,year:11,yearName:'2027',name:'Grupo B'}])}));
 await open('prematriculas');
 assert.doesNotMatch(await page.locator('#app').innerText(),/Pré-matrícula para um novo participante|Saúde: um campo vazio/);
 await page.getByRole('button',{name:'Nova inscrição'}).click();
 const form=page.locator('#application-form');await form.waitFor({state:'visible'});
 const submitApplication=async action=>{
   await Promise.all([
     page.waitForResponse(response=>response.request().method()==='POST' &&
       new URL(response.url()).pathname.endsWith('/enrollment-applications')),
     action()
   ]);
   await form.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Inscrição recebida.');
   return JSON.parse(writes.filter(item=>item.path.endsWith('/enrollment-applications')).at(-1).body);
 };
 assert.equal(await form.locator('[name="year"]').inputValue(),'11');
 assert.deepEqual(await form.locator('[name="year"] option').evaluateAll(options=>options.map(option=>option.textContent.trim())),['Selecione','2026','2027']);
 assert.equal(await form.locator('[name="desiredGroup"]').evaluate(el=>el.required),true);
 assert.equal(await form.locator('[name="desiredSection"]').evaluate(el=>el.required),false);
 assert.equal(await form.locator('[name="kind"]').evaluate(el=>el.required),true);
 assert.equal(await form.locator('[name="origin"]').evaluate(el=>el.required),false);
 assert.equal(await form.locator('[name="birth"]').count(),0);
 assert.equal(await form.locator('[name="motherName"]').count(),0);
 assert.deepEqual(await form.locator('[name="desiredGroup"] option').evaluateAll(options=>options.map(option=>option.textContent.trim())),['Selecione','Grupo']);
 assert.deepEqual(await form.locator('[name="desiredSection"] option').evaluateAll(options=>options.map(option=>option.textContent.trim())),['Selecione','A']);
 await form.locator('[name="name"]').fill('Aluno Ex');
 await page.waitForTimeout(350);
 assert.equal(await page.locator('#application-student-results-name [data-application-student]').count(),1);
 assert.match(await page.locator('#application-search-status').innerText(),/1 cadastro/);
 await form.locator('[name="name"]').fill('Aluno Existente');
 await page.waitForTimeout(350);
 assert.equal(await page.locator('#application-student-results-name [data-application-student="3"]').count(),1);
 let body=await submitApplication(()=>page.locator('#application-student-results-name [data-application-student="3"]').click());
 assert.equal(body.studentId,3);assert.equal(body.desiredClass,21);
 await page.getByRole('button',{name:'Nova inscrição'}).click();
 assert.equal(await form.locator('[name="name"]').inputValue(),'');
 await form.locator('[name="cpf"]').fill('52998224725');
 await page.waitForTimeout(350);
 assert.equal(await page.locator('#application-student-results-cpf [data-application-student="3"]').count(),1);
 body=await submitApplication(()=>page.locator('#application-student-results-cpf [data-application-student="3"]').click());
 assert.equal(body.studentId,3);
 await page.getByRole('button',{name:'Nova inscrição'}).click();
 assert.equal(await form.locator('[name="name"]').inputValue(),'');
 await form.locator('[name="name"]').fill('Novo Aluno');
 await form.locator('[name="cpf"]').fill('');
 body=await submitApplication(()=>form.locator('button').filter({hasText:'Enviar inscrição'}).click());
 assert.equal(body.year,11);assert.equal(body.desiredClass,21);assert.equal(body.kind,'Nova matrícula');assert.equal(body.origin,'Portal de pré-matrícula');
 assert.deepEqual(body.student,{name:'Novo Aluno',cpf:''});assert.equal(body.studentId,undefined);
});
test('login com código e escolha de unidade',async()=>{
  requireLogin=true;
  await open('inicio');
  await page.locator('#login-form [name="email"]').fill('teste@asu.local');
  await page.locator('#login-form [name="password"]').fill('senha');
  await page.locator('#login-form button').click();
  await page.locator('#verify-form').waitFor();
  assert.match(await page.locator('#verify-countdown').innerText(), /^\d{1,2}:\d{2}(?::\d{2})?$/);
  await page.reload();
  await page.locator('#verify-form').waitFor();
  assert.match(await page.locator('#verify-countdown').innerText(), /^\d{1,2}:\d{2}(?::\d{2})?$/);
  await page.locator('#verify-form [name="code"]').fill('12345678');
  await page.locator('#verify-form button').first().click();
  await page.locator('.unit-option').first().waitFor();
  await page.locator('.unit-option').first().click();
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
  assert.deepEqual(errors,[]);
});
test('login usa a duração do desafio quando o relógio do navegador está adiantado',async()=>{
  requireLogin=true;
  const issuedAt=new Date(Date.now()-2*3600000).toISOString();
  const expiresAt=new Date(Date.now()-3600000).toISOString();
  await page.route('**/api/v1/auth/login',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({challengeId:'test-challenge',email:'t***@asu.local',message:'Código enviado.',issuedAt,expiresAt})}));
  await open('inicio');
  await page.locator('#login-form [name="email"]').fill('teste@asu.local');
  await page.locator('#login-form [name="password"]').fill('senha');
  await page.locator('#login-form button').click();
  await page.locator('#verify-form').waitFor();
  assert.deepEqual(errors,[]);
});
test('sessão é renovada automaticamente ao reabrir dentro do prazo',async()=>{
  requireLogin=true;
  let meCalls=0,refreshCalls=0;
  await page.route('**/api/v1/auth/me',route=>{
    meCalls++;
    return route.fulfill({status:meCalls===1?401:200,contentType:'application/json',body:JSON.stringify(meCalls===1?{message:'Sessão expirada.'}:authFixture)});
  });
  await page.route('**/api/v1/auth/refresh',route=>{
    refreshCalls++;
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(authFixture)});
  });
  await open('inicio');
  assert.equal(refreshCalls,1);
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
  assert.deepEqual(errors,[]);
});
test('login direto com senha quando a verificação por e-mail está desativada',async()=>{
  requireLogin=true;passwordOnly=true;
  await open('inicio');
  await page.locator('#login-form [name="email"]').fill('teste@asu.local');
  await page.locator('#login-form [name="password"]').fill('senha');
  await page.locator('#login-form button').click();
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
  assert.deepEqual(errors,[]);
});
test('menu esconde áreas sem permissão',async()=>{
  authPermissions=['people.read'];
  await open('inicio');
  const nav=await page.locator('#main-nav').innerText();
  assert.match(nav,/Pessoas e turmas/);
  assert.doesNotMatch(nav,/Biblioteca/);
  assert.doesNotMatch(nav,/Acessos/);
});
const mobileGatingViewport={viewport:{width:375,height:667},hasTouch:true};
const teacherProfile={id:4,code:'TEACHER',name:'Professor',scope:'TURMA',rank:30,description:''};
const secretaryProfile={id:3,code:'SECRETARY',name:'Secretário',scope:'UNIDADE',rank:50,description:''};
const navPaths=()=>page.locator('#main-nav a').evaluateAll(links=>links.map(link=>link.pathname).sort());

const mobileNavigationCases=[
  {
    profiles:['TEACHER'],
    paths:['/aulas','/diario','/inicio','/registros'],
    bottom:['Início','Aulas','Diário','Busca','Perfil'],
    searchHint:'Busque por página ou ação (ex.: cadastrar)...'
  },
  {
    profiles:['STUDENT','GUARDIAN'],
    paths:['/eventos','/galeria','/inicio'],
    bottom:['Início','Notas','Eventos','Galeria','Perfil'],
    searchHint:'Busque por página...'
  },
  {
    profiles:['SECRETARY'],
    paths:['/alunos','/documentos-aluno','/historico-unidade','/inicio','/matriculas','/pessoas','/prematriculas'],
    bottom:['Início','Participantes','Matrículas','Documentos','Perfil'],
    searchHint:'Busque por nome, página ou ação (ex.: cadastrar)...'
  },
  {
    profiles:['UNIT_DIRECTOR','PEDAGOGICAL'],
    paths:['/eventos','/inicio','/resultados','/revisao'],
    bottom:['Início','Revisão','Resultados','Eventos','Perfil'],
    searchHint:'Busque por página ou ação (ex.: cadastrar)...'
  },
  {
    profiles:['STOCK','LIBRARIAN'],
    paths:['/almoxarifado/estoque','/almoxarifado/materiais','/almoxarifado/movimentos','/almoxarifado/solicitacoes','/inicio','/uniformes'],
    bottom:['Início','Almoxarifado','Uniformes','Perfil'],
    searchHint:'Busque por página ou ação (ex.: cadastrar)...'
  },
  {
    profiles:['NETWORK_ADMIN'],
    paths:['/inicio'],
    bottom:['Início','Busca','Perfil'],
    searchHint:'Busque por página...'
  }
];
const desktopOnlyPaths=[
  '/usuarios?tab=usuarios',
  '/usuarios?tab=auditoria',
  '/unidades',
  '/anos?tab=materias',
  '/turmas',
  '/disciplinas',
  '/calendario?tab=schedules',
  '/config-matriculas',
  '/rematricula',
  '/status',
  '/conexao',
  '/manutencao'
];

for(const {profiles,paths,bottom,searchHint} of mobileNavigationCases){
  for(const code of profiles){
    test(`Fase 4 protege navegação e rotas desktop no mobile de ${code}`,async()=>{
      authProfiles=[{...teacherProfile,code}];
      authPermissions=['*'];
      await createPage(mobileGatingViewport);
      await open('inicio');
      const nav=page.getByRole('navigation',{name:'Navegação inferior'});
      assert.deepEqual(await nav.locator('a,button').allTextContents(),bottom);
      assert.deepEqual(await navPaths(),paths);
      assert.equal(await page.locator('#sidebar').isVisible(),false);

      const topbarSearch=page.locator('#mobile-topbar-search');
      const search=await topbarSearch.isVisible()?topbarSearch:nav.getByRole('button',{name:'Busca'});
      if(await search.isVisible()){
        await search.tap();
        const sheet=page.getByRole('dialog',{name:'Busca'});
        assert.equal(await sheet.getByRole('searchbox').getAttribute('placeholder'),searchHint,code);
        await sheet.getByRole('searchbox').fill('Configuração');
        await sheet.getByRole('listitem').filter({hasText:'Nenhum resultado encontrado.'}).waitFor();
        await sheet.getByRole('button',{name:'Fechar busca'}).tap();
        await sheet.waitFor({state:'hidden'});
      }

      const bottomPaths=await nav.locator('a').evaluateAll(links=>links.map(link=>link.pathname));
      await nav.getByRole('link',{name:'Perfil',exact:true}).tap();
      await page.getByRole('heading',{name:'Meu perfil'}).waitFor();
      const moreAreas=await page.locator('.mobile-profile-links a').evaluateAll(links=>links.map(link=>link.pathname).sort());
      assert.deepEqual(moreAreas,paths.filter(path=>!bottomPaths.includes(path)));

      for(const path of desktopOnlyPaths){
        await page.goto(new URL(path,base).href);
        await page.waitForURL('**/#inicio');
        await page.locator('#toast.show').filter({hasText:'Esta área está disponível apenas no desktop.'}).waitFor();
        await nav.getByRole('link',{name:'Início',exact:true}).waitFor();
        assert.equal(await nav.getByRole('link',{name:'Início',exact:true}).getAttribute('aria-current'),'page',path);
      }
      assert.deepEqual(errors,[]);
    });
  }
}

test('mobile com toque limita o menu do professor às rotas da matriz',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await open('inicio');
  assert.deepEqual(await navPaths(),['/aulas','/diario','/inicio','/registros']);
  const nav=page.getByRole('navigation',{name:'Navegação inferior'});
  assert.deepEqual(await nav.locator('a,button').allTextContents(),['Início','Aulas','Diário','Busca','Perfil']);
  assert.equal(await page.locator('#sidebar').isVisible(),false);
  assert.equal(await page.locator('#mobile-topbar-search').isVisible(),false);
  assert.equal(await page.locator('#unit-picker').isVisible(),false);
  await nav.getByRole('link',{name:'Diário',exact:true}).tap();
  await page.locator('#app h1').filter({hasText:'Diário de classe'}).waitFor({state:'attached'});
  await page.getByRole('link',{name:'Diário realizado',exact:true}).tap();
  await page.locator('#app h1').filter({hasText:'Diário realizado'}).waitFor();
  assert.deepEqual(await page.locator('#app .module-tabs a').allTextContents(),[
    'Planejamento de aulas','Diário de classe','Diário realizado'
  ]);
  await nav.getByRole('link',{name:'Perfil',exact:true}).tap();
  await page.getByRole('heading',{name:'Meu perfil'}).waitFor();
  assert.equal(await page.locator('#profile-unit-picker').isVisible(),true);
  assert.deepEqual(errors,[]);
});

test('mobile redireciona links diretos e abas bloqueadas com aviso',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await open('usuarios');
  const toast=page.locator('#toast.show');
  await toast.filter({hasText:'Esta área está disponível apenas no desktop.'}).waitFor();
  assert.equal(new URL(page.url()).hash,'#inicio');
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
  await go('aulas?tab=resultados');
  assert.equal(new URL(page.url()).hash,'#inicio');
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
});

test('mobile combina as rotas de professor e secretário e respeita permissões',async()=>{
  authProfiles=[teacherProfile,secretaryProfile];
  authPermissions=['lessons.read','grades.read','records.read','people.read','enrollment.read','documents.read'];
  await createPage(mobileGatingViewport);
  await open('inicio');
  assert.deepEqual(await navPaths(),[
    '/alunos','/aulas','/diario','/documentos-aluno','/historico-unidade','/inicio',
    '/matriculas','/pessoas','/prematriculas','/registros'
  ]);
  authPermissions=authPermissions.filter(permission=>permission!=='documents.read');
  await page.reload();
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
  assert.equal(await page.locator('#main-nav a[href="/documentos-aluno"]').count(),0);
});

test('Fase 4 exige permissão de documentos mesmo na superfície mobile da secretaria',async()=>{
  authProfiles=[secretaryProfile];
  authPermissions=['people.read','enrollment.read'];
  await createPage(mobileGatingViewport);
  await open('inicio');
  const nav=page.getByRole('navigation',{name:'Navegação inferior'});
  assert.deepEqual(await nav.locator('a,button').allTextContents(),['Início','Participantes','Matrículas','Perfil']);
  assert.equal((await navPaths()).includes('/documentos-aluno'),false);

  await page.locator('#mobile-topbar-search').tap();
  const sheet=page.getByRole('dialog',{name:'Busca'});
  const search=sheet.getByRole('searchbox');
  await search.fill('Matrículas');
  await sheet.locator('a[href="/matriculas"]').waitFor();
  await search.fill('Documentos');
  await sheet.getByRole('listitem').filter({hasText:'Nenhum resultado encontrado.'}).waitFor();
  assert.equal(await sheet.locator('a[href^="/documentos-aluno"]').count(),0);

  await page.goto(new URL('/documentos-aluno',base).href);
  await page.getByRole('heading',{name:'Acesso não autorizado'}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/documentos-aluno');
  assert.deepEqual(errors,[]);
});

test('mobile mantém a navegação por permissões para perfil fora da matriz',async()=>{
  authProfiles=[{...teacherProfile,code:'PERFIL_TESTE'}];
  authPermissions=['people.read','users.read'];
  await createPage(mobileGatingViewport);
  await open('usuarios');
  await page.locator('#app h1').filter({hasText:'Usuários'}).waitFor();
  assert.equal(await page.locator('#main-nav a[href="/usuarios?tab=usuarios"]').count(),1);
  assert.equal(await page.locator('#main-nav a[href="/alunos"]').count(),1);
  assert.equal(await page.locator('#main-nav a[href="/matriculas"]').count(),0);
});

test('professor mantém menu completo sem toque e ao sair da superfície mobile',async()=>{
  authProfiles=[teacherProfile];
  await createPage({viewport:{width:1280,height:800},hasTouch:false});
  await open('usuarios');
  await page.locator('#app h1').filter({hasText:'Usuários'}).waitFor();
  const desktopPaths=await navPaths();
  assert.ok(desktopPaths.includes('/usuarios'));
  assert.ok(desktopPaths.includes('/almoxarifado/estoque'));
  assert.ok(!desktopPaths.includes('/manutencao'));
  await page.setViewportSize(mobileGatingViewport.viewport);
  assert.deepEqual(await navPaths(),desktopPaths);

  await createPage({viewport:{width:1280,height:800},hasTouch:true});
  await open('usuarios');
  await page.setViewportSize(mobileGatingViewport.viewport);
  await page.waitForURL('**/#inicio');
  await page.locator('#app h1').filter({hasText:'Visão geral'}).waitFor();
  await page.setViewportSize({width:1280,height:800});
  await page.locator('#main-nav a[href="/usuarios?tab=usuarios"]').waitFor({state:'attached'});
  assert.deepEqual(await navPaths(),desktopPaths);
});

test('busca no mobile filtra páginas, ações e pessoas pela matriz',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await open('inicio');
  await page.getByRole('navigation',{name:'Navegação inferior'}).getByRole('button',{name:'Busca'}).tap();
  await page.getByRole('dialog',{name:'Busca'}).waitFor();
  const search=page.locator('#page-search-input');
  const results=page.locator('#page-search-results');
  await search.fill('diário');
  await results.locator('a[href="/diario"]').waitFor({state:'attached'});
  for(const term of ['usuários','cadastrar participante','Nome igual']){
    await search.fill(term);
    assert.equal(await results.locator('a').count(),0);
    assert.match(await results.textContent(),/Nenhum resultado encontrado/);
  }
});

test('home mobile do professor separa agenda, planos e diários atrasados',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  const today=new Date().toLocaleDateString('sv-SE');
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
    kind:'TEACHER',agenda:[{date:today,startsAt:'08:00',className:'Grupo A',subjectName:'Música'}],
    pendingPlans:[{title:'Plano 1'}],counts:{overdueDiaries:3}
  }}));
  await open('inicio');
  assert.equal(new URL(page.url()).pathname,'/inicio');
  assert.equal(new URL(page.url()).hash,'');
  const home=page.locator('.mobile-home');
  await home.getByText('Música',{exact:true}).waitFor();
  assert.match(await home.getByRole('link',{name:/Planejamentos pendentes/}).innerText(),/1/);
  assert.match(await home.getByRole('link',{name:/Diários atrasados/}).innerText(),/3/);
});

test('home mobile da coordenação e da direção abre relatórios e prioriza gravidade',async()=>{
  for(const code of ['PEDAGOGICAL','UNIT_DIRECTOR']){
    authProfiles=[{...teacherProfile,code}];
    await createPage(mobileGatingViewport);
    await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
      kind:'UNIT_DIRECTOR',counts:{pendingPlans:2,classes:4,activeEnrollments:30,teachers:5}
    }}));
    await page.route('**/api/v1/units/1/intelligence/insights',route=>route.fulfill({json:[
      {key:'photos',title:'Fotos pendentes',severity:'info',count:5},
      {key:'attendance',title:'Frequência em atenção',severity:'critical',count:2}
    ]}));
    await page.route('**/api/v1/units/1/intelligence/insights/attendance',route=>route.fulfill({json:{
      title:'Relatório de frequência',description:'Participantes com baixa frequência',headers:['Participante'],rows:[['Pessoa de Teste']]
    }}));
    await open('inicio');
    const cards=page.locator('.mobile-insight');
    assert.match(await cards.first().innerText(),/Crítico.*Frequência em atenção/s);
    await cards.first().tap();
    await page.locator('#app h1').filter({hasText:'Relatório de frequência'}).waitFor();
    await open('inicio?attention=attendance');
    await page.locator('.attention-report-page').getByText('Pessoa de Teste').waitFor();
  }
});

test('Fase 4 cobre aprovação de planejamento e consulta de resultados da direção',async()=>{
  authProfiles=[{...teacherProfile,code:'UNIT_DIRECTOR'}];
  authPermissions=['lessons.review','lessons.approve','grades.read'];
  await createPage(mobileGatingViewport);
  const plan={id:91,title:'Oficina em revisão',className:'Grupo A',status:'EM_ANALISE'};
  await page.route('**/api/v1/units/1/lesson-plans/queue',route=>route.fulfill({json:[plan]}));
  await page.route('**/api/v1/units/1/classes/20/results*',route=>route.fulfill({json:[
    {student_name:'Nome igual',subject:50,subject_name:'Matemática',mean:8,attendance:92,status:'Aprovado'}
  ]}));
  await open('inicio');
  const nav=page.getByRole('navigation',{name:'Navegação inferior'});
  await nav.getByRole('link',{name:'Revisão',exact:true}).tap();
  await page.getByRole('row').filter({hasText:plan.title}).getByRole('button',{name:'Aprovar',exact:true}).tap();
  const confirmation=page.getByRole('dialog',{name:'Aprovar planejamento'});
  await confirmation.getByRole('textbox',{name:'Comentário da aprovação'}).fill('Plano aprovado para a turma.');
  const approval=page.waitForRequest(request=>request.method()==='POST'&&request.url().endsWith('/lesson-plans/91/approve'));
  await confirmation.getByRole('button',{name:'Aprovar planejamento',exact:true}).tap();
  await page.locator('#toast.show').filter({hasText:'Planejamento atualizado.'}).waitFor();
  assert.deepEqual((await approval).postDataJSON(),{comment:'Plano aprovado para a turma.'});
  await page.locator('#app:not([aria-busy]) h1').filter({hasText:'Revisão pedagógica'}).waitFor();
  await nav.getByRole('link',{name:'Resultados',exact:true}).tap();
  await page.waitForURL('**/resultados');
  const results=page.locator('#app:not([aria-busy])');
  assert.match(await results.innerText(),/Nome igual.*92%/s);
  assert.deepEqual(await page.locator('#app .module-tabs a').allTextContents(),['Revisão pedagógica','Resultados']);
  assert.deepEqual(errors,[]);
});

test('fila de revisão abre o detalhe do planejamento no mobile da direção',async()=>{
  authProfiles=[{...teacherProfile,code:'UNIT_DIRECTOR'}];
  authPermissions=['lessons.review','lessons.approve','lessons.read'];
  await createPage(mobileGatingViewport);
  const plan={id:91,title:'Oficina em revisão',className:'Grupo A',subjectName:'Matemática',teacherName:'Educadora Ana',scheduledOn:'2026-03-10',level:'LESSON',status:'EM_ANALISE',currentVersion:2,objective:'Planejar a aula',bnccSkills:['EF01MA01'],methodology:['Roda de conversa'],activities:['Jogo de contagem'],notes:''};
  await page.route('**/api/v1/units/1/lesson-plans/queue',route=>route.fulfill({json:[plan]}));
  await page.route('**/api/v1/units/1/lesson-plans',route=>route.fulfill({json:[plan]}));
  await page.route('**/api/v1/units/1/lesson-plans/91/attachments',route=>route.fulfill({json:[{id:5,fileName:'plano.pdf',sizeBytes:2048}]}));
  await page.route('**/api/v1/units/1/lesson-plans/91/reviews',route=>route.fulfill({json:[{action:'ENVIADO',comment:'',createdAt:'2026-03-01T10:00:00Z'}]}));
  await open('inicio');
  const nav=page.getByRole('navigation',{name:'Navegação inferior'});
  await nav.getByRole('link',{name:'Revisão',exact:true}).tap();
  await page.locator('#app:not([aria-busy]) h1').filter({hasText:'Revisão pedagógica'}).waitFor();
  await page.getByRole('link',{name:'Oficina em revisão'}).tap();
  await page.waitForURL(/revisao\?plan=91/);
  const detail=page.locator('.lesson-review-detail');
  await detail.waitFor();
  const text=await detail.innerText();
  assert.match(text,/Objetivo/);
  assert.match(text,/EF01MA01/);
  assert.match(text,/plano\.pdf/);
  await detail.getByRole('link',{name:'Voltar à fila de revisão'}).tap();
  await page.locator('#app:not([aria-busy]) h1').filter({hasText:'Revisão pedagógica'}).waitFor();
  assert.deepEqual(errors,[]);
});

test('painel de notificações abre ao toque no celular',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/uniforms',route=>route.fulfill({json:[{id:1,status:'Solicitado'}]}));
  await open('inicio');
  const bell=page.locator('#notification-bell');
  await bell.waitFor();
  await bell.tap();
  const panel=page.locator('#notification-panel');
  await panel.waitFor();
  assert.equal(await panel.isVisible(),true);
  assert.match(await panel.innerText(),/solicitação\(ões\) de uniforme/);
  await bell.tap();
  await panel.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
});

test('home mobile de almoxarifado e administrador respeita os destinos de cada perfil',async()=>{
  authProfiles=[{...teacherProfile,code:'STOCK'}];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/stock/items',route=>route.fulfill({json:[{id:1,name:'Camiseta',balance:0}]}));
  await page.route('**/api/v1/units/1/uniforms',route=>route.fulfill({json:[{id:1,status:'Solicitado'}]}));
  await open('inicio');
  assert.match(await page.getByRole('link',{name:/Materiais sem saldo/}).innerText(),/Camiseta/);
  assert.match(await page.getByRole('link',{name:/Solicitações aguardando autorização/}).innerText(),/1/);
  authProfiles=authFixture.profiles;
  await createPage(mobileGatingViewport);
  await open('inicio');
  await page.getByText('Gestão completa disponível no desktop.').waitFor();
  assert.deepEqual(await page.locator('#mobile-bottom-nav a,#mobile-bottom-nav button').allTextContents(),['Início','Busca','Perfil']);
});

test('home mobile da secretaria mostra a fila e abre formulários em folha inferior',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
    kind:'SECRETARY',unit:{id:1,name:'Unidade A'},counts:{pendingDocuments:12,applications:18,activeEnrollments:7,students:42}
  }}));
  await open('inicio');
  const home=page.locator('.mobile-home');
  assert.match(await home.getByRole('link',{name:/Documentos pendentes/}).innerText(),/12/);
  assert.match(await home.getByRole('link',{name:/Pré-matrículas para revisão/}).innerText(),/18/);
  assert.equal(await page.locator('#mobile-topbar-search').isVisible(),true);
  assert.equal(await page.locator('#unit-picker').isVisible(),true);
  await home.getByRole('link',{name:'Novo participante'}).tap();
  await page.locator('#student-create-dialog[open]').waitFor();
  await page.locator('#student-create-dialog').evaluate(dialog=>dialog.close());
  await page.getByRole('navigation',{name:'Navegação inferior'}).getByRole('link',{name:'Matrículas'}).tap();
  await page.getByRole('button',{name:'Nova matrícula'}).tap();
  const sheet=page.locator('#enrollment-create-card[open]');
  const bounds=await sheet.boundingBox();
  assert.ok(bounds && Math.abs(bounds.width-375*.9)<1 && Math.abs(bounds.x-375*.05)<1);
  assert.ok(bounds.height<=667*.9+1 && Math.abs(bounds.y+bounds.height-667)<1);
});

for(const code of ['STUDENT','GUARDIAN']){
  test(`Fase 4 cobre consulta de notas, eventos e galeria no mobile de ${code}`,async()=>{
    authProfiles=[{...teacherProfile,code}];
    authPermissions=['events.read','gallery.read'];
    await createPage(mobileGatingViewport);
    await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
      kind:'STUDENT',subjects:[{id:50,name:'Música'}],
      marks:[{subjectId:50,subjectName:'Música',grade:8,date:'2026-12-10',attendance:'P'}]
    }}));
    const event={id:10,title:'Encontro de famílias',status:'PLANEJADO'};
    await page.route('**/api/v1/units/1/events',route=>route.fulfill({json:[event]}));
    await page.route('**/api/v1/units/1/gallery?eventId=10',route=>route.fulfill({json:[
      {id:1,mediaType:'IMAGE',url:'/now-icon-192.png',eventTitle:event.title,title:'Cartaz do encontro'}
    ]}));
    await open('inicio');
    const nav=page.getByRole('navigation',{name:'Navegação inferior'});
    await nav.getByRole('link',{name:'Notas'}).tap();
    await page.getByRole('heading',{name:'Notas e frequência'}).waitFor();
    assert.match(await page.locator('.mobile-home').innerText(),/100%/);
    await page.locator('#mobile-notes-subject').selectOption('50');
    await page.waitForURL('**/inicio?view=notas&materia=50');
    await nav.getByRole('link',{name:'Eventos'}).tap();
    await page.getByRole('link',{name:`Galeria do evento ${event.title}`}).tap();
    await page.getByRole('heading',{name:'Galeria',exact:true}).waitFor();
    await page.getByRole('img',{name:'Cartaz do encontro'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Adicionar mídia'}).count(),0);
    assert.deepEqual(errors,[]);
  });
}

test('Fase 3 filtra cartões de participantes e registra matrícula em três etapas no toque',async()=>{
  authProfiles=[secretaryProfile];
  await createPage({...mobileGatingViewport,viewport:{width:800,height:820}});
  await open('alunos');
  const search=page.getByRole('searchbox',{name:'Buscar participante'});
  await search.fill('ninguém');
  await page.getByRole('status').filter({hasText:'Nenhum participante encontrado.'}).waitFor();
  await search.fill('Nome igual');
  const card=page.locator('#app tbody tr:visible').first();
  assert.equal(await card.evaluate(row=>getComputedStyle(row).display),'grid');
  await page.locator('#mobile-topbar-search').tap();
  await page.locator('#page-search-input').fill('ninguém');
  assert.equal(await card.count(),0);
  await page.getByRole('button',{name:'Fechar busca'}).tap();
  await card.waitFor();
  assert.equal(await search.inputValue(),'Nome igual');
  await page.setViewportSize(mobileGatingViewport.viewport);
  await open('matriculas');
  await page.getByRole('button',{name:'Nova matrícula'}).tap();
  const dialog=page.locator('#enrollment-create-card[open]');
  const step=dialog.locator('.mobile-step-heading');
  const advance=dialog.getByRole('button',{name:'Avançar'});
  assert.match(await step.textContent(),/Etapa 1 de 3/);
  await advance.tap();
  assert.match(await step.textContent(),/Etapa 1 de 3/);
  await dialog.locator('[name="student"]').selectOption('2');
  await advance.tap();
  assert.equal(await dialog.getByRole('button',{name:'Cancelar',exact:true}).isVisible(),true);
  await dialog.locator('[name="schoolClass"]').selectOption('20');
  await advance.tap();
  assert.match(await step.textContent(),/Etapa 3 de 3/);
  assert.match(await dialog.locator('.mobile-step-review').innerText(),/Nome igual.*Grupo/s);
  await dialog.getByRole('button',{name:'Voltar'}).tap();
  assert.equal(await dialog.locator('[name="schoolClass"]').inputValue(),'20');
  await advance.tap();
  await dialog.getByRole('button',{name:'Registrar matrícula'}).tap();
  await page.getByText('Matrícula registrada.',{exact:true}).waitFor();
  const record=writes.find(item=>item.path.endsWith('/enrollments'));
  assert.deepEqual(JSON.parse(record.body),{student:2,schoolClass:20,origin:'Matrícula presencial'});
});

test('Fase 3 confirma o descarte de nova matrícula alterada no mobile',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await open('matriculas');
  const newEnrollment=page.getByRole('button',{name:'Nova matrícula'});
  const dialog=page.locator('#enrollment-create-card[open]');
  const cancel=dialog.getByRole('button',{name:'Cancelar',exact:true});
  const confirmation=page.getByRole('dialog',{name:'Descartar alterações?'});
  await newEnrollment.tap();
  await dialog.locator('[name="student"]').selectOption('2');
  await dialog.getByRole('button',{name:'Avançar'}).tap();
  await cancel.tap();
  await confirmation.getByRole('button',{name:'Continuar editando'}).tap();
  assert.match(await dialog.locator('.mobile-step-heading').textContent(),/Etapa 2 de 3/);
  assert.equal(await dialog.locator('[name="student"]').inputValue(),'2');
  await page.keyboard.press('Escape');
  await confirmation.getByRole('button',{name:'Descartar alterações'}).tap();
  await dialog.waitFor({state:'detached'});
  await page.waitForURL('**/matriculas');
  assert.equal(writes.some(write=>write.path.endsWith('/enrollments')),false);
  await newEnrollment.tap();
  await cancel.tap();
  await dialog.waitFor({state:'detached'});
  assert.equal(await confirmation.count(),0);
});

test('Fase 3 mantém os dados e o salvamento automático na ficha mobile',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/students/2',async route=>{
    if(route.request().method()!=='PUT')return route.fallback();
    await route.fulfill({json:applicationStudentDetail});
  });
  await open('alunos?student=2&edit=1');
  const form=page.locator('#student-form');
  const step=form.locator('.mobile-step-heading');
  const name=form.locator('[name="name"]');
  const street=form.locator('[name="street"]');
  assert.match(await step.textContent(),/Etapa 1 de \d+ · Identificação do aluno/);
  assert.equal(await street.isVisible(),false);
  const autosave=page.waitForResponse(response=>response.ok()&&response.request().method()==='PUT'&&response.url().endsWith('/students/2'));
  await name.fill('Participante editado no celular');
  await form.getByRole('button',{name:'Avançar'}).tap();
  assert.match(await step.textContent(),/Etapa 2 de \d+ · Endereço/);
  assert.equal(await name.isVisible(),false);
  assert.equal(await street.isVisible(),true);
  assert.equal((await autosave).request().postDataJSON().name,'Participante editado no celular');
  await form.getByRole('button',{name:'Voltar'}).tap();
  assert.equal(await name.inputValue(),'Participante editado no celular');
});

test('Fase 3 registra presença e valida nota no diário mobile',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{kind:'TEACHER',classes:[{id:20}],subjects:[{id:50}]}}));
  await page.route(/\/api\/v1\/units\/1\/classes\/20\/diary(?:\?.*)?$/,async route=>{
    if(route.request().method()==='PUT')writes.push({path:'/diary',body:route.request().postData()});
    await route.fulfill({json:{date:'2026-03-01',subject:50,hadClass:true,students:[{enrollment:30,studentName:'Nome igual',grade:null,attendance:null}]}});
  });
  await open('diario?class=20&subject=50&date=2026-03-01');
  await page.getByRole('button',{name:'Marcar todos como presentes'}).tap();
  await page.locator('[data-diary-counts]').filter({hasText:'1 presente · 0 faltas'}).waitFor();
  const grade=page.getByRole('spinbutton',{name:'Nota de Nome igual'});
  assert.equal(await grade.getAttribute('inputmode'),'decimal');
  await grade.fill('11');
  assert.equal(await grade.evaluate(input=>input.validity.rangeOverflow),true);
  await grade.fill('8');
  await page.locator('#diary-autosave:not([hidden])').waitFor({state:'attached'});
  assert.deepEqual(JSON.parse(writes.find(item=>item.path==='/diary').body).entries,[{enrollment:30,grade:8,attendance:'P'}]);
});

test('Fase 3 divide o planejamento mobile e preserva os dados ao voltar',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/people',route=>route.fulfill({json:[{id:70,name:'Educador Teste',category:'Professor'}]}));
  await open('aulas?new=1');
  const form=page.locator('#lesson-plan-form');
  const step=form.locator('.mobile-step-heading');
  const pedagogy=form.locator('[data-lesson-pedagogy]');
  const cancel=form.getByRole('button',{name:'Cancelar',exact:true});
  assert.match(await step.textContent(),/Etapa 1 de 4/);
  assert.equal(await pedagogy.isVisible(),false);
  await form.locator('[name="title"]').fill('Planejamento por etapas');
  await form.locator('[name="classId"]').selectOption('20');
  await form.locator('[name="subjectId"]').selectOption('50');
  await form.locator('[name="teacherId"]').selectOption('70');
  await form.locator('[name="scheduledOn"]').fill('2026-12-12');
  await form.getByRole('button',{name:'Avançar'}).tap();
  assert.match(await step.textContent(),/Etapa 2 de 4/);
  assert.equal(await cancel.isVisible(),true);
  assert.equal(await pedagogy.isVisible(),true);
  await form.locator('[name="objective"]').fill('Praticar leitura musical');
  const skills=form.locator('[data-tag-field="bnccSkills"] .tag-entry-input');
  await skills.fill('EF05MA01');
  await skills.press('Enter');
  await form.getByRole('button',{name:'Avançar'}).tap();
  assert.match(await step.textContent(),/Etapa 3 de 4/);
  await cancel.tap();
  const confirmation=page.getByRole('dialog',{name:'Descartar alterações?'});
  await confirmation.getByRole('button',{name:'Continuar editando'}).tap();
  assert.match(await step.textContent(),/Etapa 3 de 4/);
  for(const [key,value] of [['methodology','Prática guiada'],['activities','Leitura pela turma']]){
    const entry=form.locator(`[data-tag-field="${key}"] .tag-entry-input`);
    await entry.fill(value);
    await entry.press('Enter');
  }
  await form.locator('[name="notes"]').fill('Levar material impresso');
  await form.getByRole('button',{name:'Avançar'}).tap();
  assert.match(await step.textContent(),/Etapa 4 de 4/);
  assert.equal(await pedagogy.isVisible(),false);
  assert.match(await form.locator('.mobile-step-review').innerText(),/Planejamento por etapas/);
  await form.getByRole('button',{name:'Voltar'}).tap();
  assert.equal(await form.locator('.lesson-attachments').isVisible(),true);
});

test('Fase 3 mantém Cancelar quando o planejamento mobile abre sem etapas',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/app.js?*',async route=>{
    const response=await route.fetch();
    const content=await response.text();
    assert.ok(content.includes(' data-lesson-pedagogy>'));
    await route.fulfill({response,body:content.replace(' data-lesson-pedagogy>','>')});
  });
  await open('aulas?new=1');
  const form=page.locator('#lesson-plan-form');
  assert.equal(await form.locator('.mobile-step-heading').count(),0);
  assert.equal(await form.locator('[name="objective"]').isVisible(),true);
  await form.getByRole('button',{name:'Cancelar',exact:true}).tap();
  await page.locator('#lesson-plan-dialog[open]').waitFor({state:'detached'});
  await page.waitForURL('**/aulas');
});

test('Fase 3 mostra rótulos de estoque e uniformes no toque',async()=>{
  authProfiles=[{...teacherProfile,code:'STOCK'}];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/uniforms',route=>route.fulfill({json:[{
    id:1,studentName:'Nome igual',item:'Camiseta',size:'M',quantity:1,status:'Solicitado'
  }]}));
  await open('uniformes');
  const label=page.locator('[data-uniform-status] .mobile-action-caption');
  await label.waitFor();
  assert.equal(await label.textContent(),'Entregar');
  assert.ok((await label.locator('..').boundingBox()).height>=44);
  await open('almoxarifado?tab=materiais');
  const material=page.locator('[data-delete-item] .mobile-action-caption');
  await material.waitFor();
  assert.equal(await material.textContent(),'Excluir');
});

test('Fase 3 anexa foto da câmera ou arquivo do aparelho em documentos',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await open('documentos-aluno?student=2');
  await page.getByRole('button',{name:'Anexar novo documento',exact:true}).tap();
  const form=page.locator('#document-form');
  const file=form.locator('[name="file"]');
  const photo=form.locator('[name="cameraFile"]');
  assert.equal(await photo.getAttribute('capture'),'environment');
  await file.setInputFiles({name:'rascunho.pdf',mimeType:'application/pdf',buffer:Buffer.from('documento')});
  await photo.setInputFiles({name:'foto-doc.jpg',mimeType:'image/jpeg',buffer:Buffer.from('foto')});
  assert.equal(await file.evaluate(input=>input.files.length),0);
  await form.locator('[name="documentType"]').fill('Identificação');
  await form.locator('[name="displayName"]').fill('Documento fotografado');
  await form.getByRole('button',{name:'Salvar arquivo',exact:true}).tap();
  await page.getByText('Documento salvo.',{exact:true}).waitFor();
  const record=writes.find(item=>item.path.endsWith('/students/2/documents'));
  assert.match(record.body,/filename="foto-doc.jpg"/);
  assert.doesNotMatch(record.body,/rascunho.pdf/);
});

function pwaResponse(req,url) {
  if(url.pathname==='/api/v1/auth/me')return {body:{...authFixture,profiles:[secretaryProfile]}};
  if(url.pathname==='/api/v1/units')return {body:authFixture.units};
  if(url.pathname.endsWith('/portal'))return {body:{kind:'SECRETARY',counts:{students:2}}};
  if(url.pathname.endsWith('/students')&&req.method==='GET')return {body:people};
  return {body:[]};
}

async function openPwa(route='inicio',api=pwaResponse) {
  pwaApi=api;
  await createPage({...mobileGatingViewport,serviceWorkers:'allow'});
  await open(route);
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
}

async function waitForPwaData(pathname,text) {
  await page.waitForFunction(async ({pathname,text})=>{
    const session=JSON.parse(localStorage.getItem('now-offline-session'));
    if(!session)return false;
    const cache=await caches.open('now-api-'+session.key);
    const key=(await cache.keys()).find(request=>new URL(request.url).pathname===pathname);
    const response=key&&await cache.match(key);
    return Boolean(response?.headers.get('X-Now-Cache')&&(await response.text()).includes(text));
  },{pathname,text});
}

test('PWA disponibiliza os ícones de instalação e da barra mobile mesmo offline',async()=>{
  await openPwa();
  await page.context().setOffline(true);
  const icons=await page.evaluate(async()=>{
    const manifest=await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
    const apple=document.querySelector('link[rel=apple-touch-icon]');
    const brand=document.querySelector('.mobile-shell-brand img');
    const result=[];
    for(const icon of [...manifest.icons,{src:apple.href,sizes:apple.sizes.value,purpose:'apple'}]){
      const image=new Image();
      image.src=icon.src;
      await image.decode();
      if(icon.sizes==='any') {
        if(image.src!==brand.src)throw new Error('A marca mobile difere do ícone vetorial.');
        continue;
      }
      result.push([icon.purpose||'any',icon.sizes,image.naturalWidth,image.naturalHeight]);
    }
    return result;
  });
  assert.deepEqual(icons,[
    ['any','192x192',192,192],['any','512x512',512,512],
    ['maskable','512x512',512,512],['apple','180x180',180,180]
  ]);
});

test('PWA reabre o shell e navega entre telas visitadas sem conexão',async()=>{
  await openPwa('alunos');
  await waitForPwaData('/api/v1/units/1/students','Nome igual');
  const nav=page.getByRole('navigation',{name:'Navegação inferior'});
  await nav.getByRole('link',{name:'Início',exact:true}).tap();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  await waitForPwaData('/api/v1/units/1/portal','SECRETARY');
  const urls=await page.evaluate(async()=>{
    const key=(await caches.keys()).find(name=>name.startsWith('now-shell-'));
    return (await (await caches.open(key)).keys()).map(request=>new URL(request.url).pathname);
  });
  assert.ok(urls.includes('/index.html')&&urls.includes('/now-icon-512.png')&&urls.includes('/now-icon-maskable-512.png')&&urls.includes('/app.js'));
  assert.equal(urls.some(url=>url.startsWith('/api/')),false);
  await page.context().setOffline(true);
  const response=await page.reload();
  assert.equal(response.fromServiceWorker(),true);
  await page.getByRole('heading',{name:'Sem conexão agora'}).waitFor();
  assert.equal(await nav.isVisible(),false);
  assert.equal(await page.getByText('Nome igual',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Continuar offline'}).tap();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  await nav.getByRole('link',{name:'Participantes'}).tap();
  await page.getByRole('row').filter({hasText:'Nome igual'}).first().waitFor();
  await page.clock.setFixedTime(Date.now()+24*60*60*1000+1_000);
  await page.reload();
  await page.getByRole('heading',{name:'Sem conexão agora'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Continuar offline'}).count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('now-offline-session')),null);
  assert.deepEqual(errors,[]);
});

test('PWA sinaliza apenas dados antigos e revalida as leituras ao reconectar',async()=>{
  await openPwa('alunos');
  const pathname='/api/v1/units/1/students';
  await waitForPwaData(pathname,'Nome igual');
  await page.context().setOffline(true);
  await page.reload();
  await page.getByRole('button',{name:'Continuar offline'}).tap();
  const notice=page.locator('#offline-shell-notice');
  await page.getByRole('row').filter({hasText:'Nome igual'}).first().waitFor();
  assert.doesNotMatch(await notice.textContent(),/Exibindo dados salvos/);

  await page.clock.setFixedTime(Date.now()+61_000);
  await page.reload();
  await page.getByRole('button',{name:'Continuar offline'}).tap();
  await page.getByRole('row').filter({hasText:'Nome igual'}).first().waitFor();
  await notice.filter({hasText:'Exibindo dados salvos'}).waitFor();

  pwaApi=(req,url)=>url.pathname===pathname
    ? {body:[{...people[0],name:'Participante atualizado'}]}
    : pwaResponse(req,url);
  await page.context().setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.getByRole('row').filter({hasText:'Participante atualizado'}).waitFor();
  await waitForPwaData(pathname,'Participante atualizado');
  await notice.waitFor({state:'hidden'});

  pwaApi=(req,url)=>url.pathname===pathname
    ? {body:[{...people[0],name:'Participante revalidado'}]}
    : pwaResponse(req,url);
  const saved=await page.evaluate(async pathname=>{
    const session=JSON.parse(localStorage.getItem('now-offline-session'));
    const response=await fetch(pathname,{headers:{'X-Now-Offline-Session':session.key,'X-ASU-Unit':'1'}});
    return {savedAt:Number(response.headers.get('X-Now-Cache')),body:await response.json()};
  },pathname);
  assert.ok(saved.savedAt>0);
  assert.equal(saved.body[0].name,'Participante atualizado');
  await waitForPwaData(pathname,'Participante revalidado');
  assert.deepEqual(errors,[]);
});

test('PWA mostra uma tela de nova tentativa quando a rede falha sem cache',async()=>{
  authProfiles=[secretaryProfile];
  const unavailable=route=>route.abort('internetdisconnected');
  await page.route('**/api/v1/auth/me',unavailable);
  await open('inicio');
  await page.getByRole('heading',{name:'Sem conexão agora'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Continuar offline'}).count(),0);
  assert.equal(await page.evaluate(()=>navigator.onLine),true);
  await page.unroute('**/api/v1/auth/me',unavailable);
  await page.getByRole('button',{name:'Tentar novamente'}).click();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  assert.deepEqual(errors,[]);
});

test('PWA mantém uma mutação offline sem gravar e distingue uma tela ainda não visitada',async()=>{
  await openPwa('alunos');
  await waitForPwaData('/api/v1/units/1/students','Nome igual');
  await page.context().setOffline(true);
  await page.getByRole('button',{name:'Novo participante'}).tap();
  const form=page.locator('#student-create-form');
  await form.locator('[name="name"]').fill('Novo cadastro offline');
  await form.getByRole('button',{name:'Cadastrar participante'}).tap();
  await page.locator('#toast').filter({hasText:'Nada foi gravado'}).waitFor({state:'attached'});
  assert.equal(pwaRequests.some(request=>request.method==='POST'),false);
  await form.getByRole('button',{name:'Cancelar'}).tap();
  await page.getByRole('navigation',{name:'Navegação inferior'}).getByRole('link',{name:'Matrículas',exact:true}).tap();
  await page.getByRole('heading',{name:'Sem conexão agora'}).waitFor();
  await page.getByRole('button',{name:'Tentar novamente'}).waitFor();
  assert.deepEqual(errors,[]);
});

test('PWA sinaliza carregamento parcial e atualiza a tela quando a conexão volta',async()=>{
  let eventResponse={status:503,body:{message:'Eventos indisponíveis'}};
  await openPwa('inicio',(req,url)=>{
    if(url.pathname==='/api/v1/auth/me')return {body:{...authFixture,profiles:[{...teacherProfile,code:'STUDENT'}]}};
    if(url.pathname.endsWith('/portal'))return {body:{kind:'STUDENT',subjects:[{id:1,name:'Teatro'}]}};
    if(url.pathname.endsWith('/events'))return eventResponse;
    return pwaResponse(req,url);
  });
  await waitForPwaData('/api/v1/units/1/portal','Teatro');
  eventResponse=null;
  await page.context().setOffline(true);
  await page.reload();
  await page.getByRole('button',{name:'Continuar offline'}).tap();
  await page.getByText('Teatro',{exact:true}).waitFor();
  const notice=page.locator('#offline-shell-notice');
  await notice.filter({hasText:'Alguns dados desta tela estão indisponíveis.'}).waitFor();
  eventResponse={body:[{id:1,title:'Mostra de teatro',startsAt:'2099-06-01T12:00:00Z'}]};
  await page.context().setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.getByText('Mostra de teatro',{exact:true}).waitFor();
  await notice.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
});

test('PWA guarda apenas respostas JSON válidas e isola dados por unidade',async()=>{
  await openPwa('alunos');
  await waitForPwaData('/api/v1/units/1/students','Nome igual');
  pwaApi=(req,url)=>{
    if(url.pathname.endsWith('/erro'))return {status:500,body:{message:'Erro'}};
    if(url.pathname.endsWith('/html'))return {type:'text/html',raw:'<p>Indisponível</p>'};
    if(url.pathname.endsWith('/json-invalido'))return {raw:'{incompleto'};
    return pwaResponse(req,url);
  };
  const status=await page.evaluate(async()=>{
    const session=JSON.parse(localStorage.getItem('now-offline-session'));
    const headers={'X-Now-Offline-Session':session.key,'X-ASU-Unit':'1'};
    return Promise.all(['erro','html','json-invalido'].map(async endpoint=>(await fetch('/api/v1/'+endpoint,{headers})).status));
  });
  assert.deepEqual(status,[500,200,200]);
  await page.context().setOffline(true);
  const cached=await page.evaluate(async()=>{
    const session=JSON.parse(localStorage.getItem('now-offline-session'));
    const read=(path,unit)=>fetch(path,{headers:{'X-Now-Offline-Session':session.key,'X-ASU-Unit':unit}})
      .then(response=>response.headers.has('X-Now-Cache'),()=>false);
    return Promise.all([
      read('/api/v1/erro','1'),read('/api/v1/html','1'),read('/api/v1/json-invalido','1'),
      read('/api/v1/units/1/students','1'),read('/api/v1/units/1/students','2')
    ]);
  });
  assert.deepEqual(cached,[false,false,false,true,false]);
});

test('PWA descarta o cache privado ao sair da conta',async()=>{
  await openPwa('alunos');
  await waitForPwaData('/api/v1/units/1/students','Nome igual');
  const key=await page.evaluate(()=>'now-api-'+JSON.parse(localStorage.getItem('now-offline-session')).key);
  await page.getByRole('navigation',{name:'Navegação inferior'}).getByRole('link',{name:'Perfil'}).tap();
  await page.getByRole('button',{name:'Sair da conta'}).tap();
  await page.locator('#login-form').waitFor();
  await page.waitForFunction(async key=>!(await caches.keys()).includes(key),key);
  assert.equal(await page.evaluate(()=>localStorage.getItem('now-offline-session')),null);
});

test('PWA instala a nova versão do shell e remove a anterior',async()=>{
  await openPwa();
  const oldCache=await page.evaluate(async()=>(await caches.keys()).find(key=>key.startsWith('now-shell-')));
  pwaVersion='teste-atualizacao';
  await page.reload();
  await page.waitForFunction(version=>navigator.serviceWorker.controller?.scriptURL.includes(version),pwaVersion);
  await page.waitForFunction(async old=>!(await caches.keys()).includes(old),oldCache);
  assert.ok(pwaRequests.some(request=>request.url==='/app.js?v=teste-atualizacao'));
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  await page.context().setOffline(true);
  await page.reload();
  assert.match(await page.locator('script[src^="/app.js"]').getAttribute('src'),/teste-atualizacao/);
  await page.getByRole('button',{name:'Continuar offline'}).tap();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
});

async function simulateInstallPrompt(outcome='accepted') {
  return page.evaluate(outcome=>{
    window.installPromptCalls=0;
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{window.installPromptCalls++;};
    event.userChoice=Promise.resolve({outcome});
    return !window.dispatchEvent(event);
  },outcome);
}

test('PWA oferece instalação da segunda visita em diante e preserva o caminho manual no Perfil',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await open('inicio');
  const banner=page.getByRole('complementary',{name:'Instalar o Now no celular'});
  assert.equal(await simulateInstallPrompt(),true);
  assert.equal(await banner.isVisible(),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('now-visit-count')),'1');
  await page.reload();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  assert.equal(await simulateInstallPrompt(),true);
  await banner.waitFor();
  assert.ok((await banner.getByRole('button',{name:'Instalar',exact:true}).boundingBox()).height>=44);
  const bannerBounds=await banner.boundingBox();
  const navBounds=await page.getByRole('navigation',{name:'Navegação inferior'}).boundingBox();
  assert.ok(bannerBounds.y+bannerBounds.height<=navBounds.y+1);
  await banner.getByRole('button',{name:'Agora não'}).tap();
  assert.equal(await page.evaluate(()=>localStorage.getItem('now-install-dismissed')),'1');
  await page.reload();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  await simulateInstallPrompt();
  assert.equal(await banner.isVisible(),false);
  await page.getByRole('navigation',{name:'Navegação inferior'}).getByRole('link',{name:'Perfil'}).tap();
  await page.getByRole('button',{name:'Instalar o app'}).tap();
  assert.equal(await page.evaluate(()=>window.installPromptCalls),1);
  await page.locator('#toast').filter({hasText:'Now instalado.'}).waitFor({state:'attached'});
});

test('PWA oferece instrução manual no iOS e omite o convite em standalone',async()=>{
  authProfiles=[secretaryProfile];
  await createPage({...mobileGatingViewport,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
  await open('inicio');
  const banner=page.getByRole('complementary',{name:'Instalar o Now no celular'});
  assert.equal(await banner.isVisible(),false);
  await page.reload();
  await banner.getByText(/Toque em Compartilhar/).waitFor();
  assert.equal(await banner.getByRole('button',{name:'Instalar',exact:true}).count(),0);
  await page.addInitScript(()=>{
    const original=window.matchMedia.bind(window);
    window.matchMedia=query=>query==='(display-mode: standalone)'
      ? {matches:true,addEventListener(){}}
      : original(query);
  });
  await page.reload();
  await page.getByRole('heading',{name:'Visão geral'}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true})));
  await simulateInstallPrompt();
  assert.equal(await banner.isVisible(),false);
});

test('perfis de acesso mostram apenas os cinco tipos de usuário',async()=>{
  await open('perfis');
  const rows=page.locator('#app tbody tr');
  assert.equal(await rows.count(),5);
  const text=await page.locator('#app').innerText();
  for(const name of ['Administrador do sistema','Diretor','Secretário','Professor','Aluno'])assert.match(text,new RegExp(name));
  for(const old of ['Coordenação pedagógica','Secretaria escolar','Responsável','Voluntário','Fornecedor'])assert.doesNotMatch(text,new RegExp(old));
  await go('usuarios');
  const options=await page.locator('#invite-form [name="profileId"] option').allTextContents();
  assert.equal(options.length,6);
  assert.ok(options.some(option=>option.includes('Administrador do sistema')));
  assert.ok(options.some(option=>option.includes('Diretor')));
  assert.ok(options.some(option=>option.includes('Secretário')));
  assert.ok(options.some(option=>option.includes('Professor')));
  assert.ok(options.some(option=>option.includes('Aluno')));
});

test('gestão de acessos lista usuários e convites',async()=>{
  await open('usuarios');
  assert.match(await page.locator('#app h1').innerText(),/Usuários/);
 await go('usuarios?tab=convites');
 assert.equal(await page.locator('.module-tabs a[href="#usuarios?tab=convites"]').getAttribute('aria-current'),'page');
 await page.locator('#app table').waitFor();
  assert.deepEqual(errors,[]);
});
test('cancelar convite exige confirmação antes de enviar a alteração',async()=>{
  let status='SENT';
  await page.route(/\/api\/v1\/access\/invitations(?:\?.*)?$/,route=>route.fulfill({json:[{
    id:12,personName:'Pessoa de teste',email:'pessoa@example.test',profileId:1,unitName:'Unidade A',status
  }]}));
  await page.route('**/api/v1/access/invitations/12/cancel',route=>{
    writes.push({path:'/api/v1/access/invitations/12/cancel'});
    status='CANCELLED';
    return route.fulfill({json:{status}});
  });
  await open('usuarios?tab=convites');
  const cancel=page.locator('[data-cancel-invitation="12"]');
  const dialog=page.getByRole('dialog',{name:'Cancelar convite'});
  await cancel.click();
  await dialog.getByRole('button',{name:'Manter convite'}).click();
  assert.equal(writes.length,0);
  await cancel.click();
  await dialog.getByRole('button',{name:'Cancelar convite'}).click();
  await cancel.waitFor({state:'detached'});
  assert.equal(writes.length,1);
  assert.deepEqual(errors,[]);
});
test('aprovar solicitação mostra código quando o convite não é enviado',async()=>{
  const requestItem={id:90,fullName:'Participante',cpf:'',email:'p@asu.local',unitId:1,unitName:'Unidade A',requestedProfileId:1,requestedProfileName:'Administrador do sistema',status:'PENDING',createdAt:'2026-11-28T10:00:00Z'};
  accessRequestsFixture=[requestItem];
  accessApprovalFixture={request:{...requestItem,status:'APPROVED'},invitation:{code:'ABC123',inviteLink:null}};
  await open('solicitacoes');
  await page.locator('[data-approve-request]').click();
  await page.locator('dialog [name="profileId"]').selectOption('1');
  await page.locator('dialog form button').first().click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('ABC123'));
  assert.deepEqual(errors,[]);
});
test('ficha oferece pré-matrícula para o ano seguinte',async()=>{
  await open('alunos?student=2');
  const button=page.locator('a[href="#prematriculas?student=2"]');
  assert.equal(await button.count(),1);
  await button.click();
  await page.waitForFunction(()=>location.pathname==='/prematriculas'&&location.search.includes('student=2'));
});
test('histórico lança participantes e o encerramento pertence a Anos letivos',async()=>{
  await open('historico-unidade');
  assert.match(await page.locator('#app h1').innerText(),/Histórico/);
  assert.equal(await page.locator('.history-overview, [data-close-year]').count(),0);
  assert.equal(await page.locator('.page-heading-actions #history-filter [name="year"]').count(),1);
  await page.locator('[data-open-history-bulk]').click();
  const bulkDialog=page.locator('#history-bulk-dialog[open]');
  await bulkDialog.locator('[name="schoolClass"]').selectOption('20');
  await bulkDialog.locator('[name="students"][value="1"]').check();
  await bulkDialog.locator('button[type="submit"]').click();
  await bulkDialog.waitFor({state:'hidden'});
  const bulk=writes.find(item=>item.path.endsWith('/enrollments/history'));
  assert.deepEqual(JSON.parse(bulk.body),{year:10,schoolClass:20,students:[1]});
  await go('anos');
  await page.getByRole('button',{name:'Encerrar ano letivo 2026'}).click();
  await page.getByRole('dialog',{name:'Encerrar ano letivo 2026?'}).getByRole('button',{name:'Encerrar ano'}).click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('concluída'));
  const close=writes.find(item=>item.path.endsWith('/enrollments/close-year'));
  assert.deepEqual(JSON.parse(close.body),{year:10});
});
test('sidebar desktop permanece recolhida e abre o menu flutuante pelo teclado',async()=>{
 await open('inicio');
 const project=page.getByRole('button',{name:'Início',exact:true});const stock=page.getByRole('button',{name:'Almoxarifado',exact:true});
 assert.equal(await project.getAttribute('aria-expanded'),'false');
 assert.equal(await stock.getAttribute('aria-expanded'),'false');
 assert.equal(await page.locator('#nav-panel-0').getAttribute('inert'),'');
 assert.equal(await page.locator('#nav-panel-0').evaluate(panel=>panel.classList.contains('is-open')),false);
 await stock.focus();await page.locator('#nav-flyout').waitFor({state:'visible'});
 assert.deepEqual(await page.locator('#nav-flyout a').allTextContents(),['Materiais','Movimentos','Solicitações','Estoque']);
 assert.equal(await page.locator('#nav-flyout .nav-flyout-head').innerText(),'ALMOXARIFADO');
 await page.keyboard.press('Enter');
 assert.equal(await page.locator('#nav-flyout a').first().evaluate(link=>document.activeElement===link),true);
 await page.keyboard.press('Enter');await page.locator('#app h1').filter({hasText:'Materiais'}).waitFor();
 assert.equal(await page.locator('#main-nav a[aria-current="page"]').getAttribute('href'),'/almoxarifado/materiais');
 assert.equal(await page.locator('#nav-flyout').isHidden(),true);
 await page.reload();await page.locator('#app h1').filter({hasText:'Materiais'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Almoxarifado',exact:true}).getAttribute('aria-expanded'),'false');
   assert.equal(writes.length,0);
});
test('sidebar fixa sem logo abre menu flutuante ao passar o mouse nos ícones',async()=>{
  await open('inicio');
  assert.equal(await page.locator('#sidebar-collapse').count(),0);
  assert.equal(await page.locator('#sidebar .brand-emblem').count(),0);
  assert.equal(await page.locator('#sidebar .brand-product').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.sidebar),undefined);
  const sidebar=await page.locator('#sidebar').boundingBox();
  const firstToggle=await page.locator('#main-nav .nav-toggle').first().boundingBox();
 assert.equal(Math.round(sidebar.width),72);
  assert.ok(firstToggle.y>=sidebar.y&&firstToggle.y<sidebar.y+100,'as sanfonas devem começar no alto da sidebar');
  assert.equal(await page.locator('#sidebar-footer #theme-toggle').count(),1);
  assert.equal(await page.locator('#sidebar-footer #account-button').count(),1);
  const themeBox=await page.locator('#theme-toggle').boundingBox();
  const accountBox=await page.locator('#account-button').boundingBox();
  assert.ok(themeBox.y<accountBox.y,'tema e perfil devem ficar um acima do outro');
 const project=page.getByRole('button',{name:'Início',exact:true});
  await project.hover();
  await page.locator('#nav-flyout').waitFor({state:'visible'});
 assert.match(await page.locator('#nav-flyout .nav-flyout-head').innerText(),/início/i);
 assert.deepEqual(await page.locator('#nav-flyout a').allTextContents(),['Visão geral','Resumo da unidade']);
  const flyoutBox=await page.locator('#nav-flyout').boundingBox();
  assert.ok(flyoutBox.x>=sidebar.x+sidebar.width,'o menu flutuante deve abrir ao lado da sidebar');
  await page.mouse.move(1000,700);
  await page.waitForTimeout(220);
  assert.equal(await page.locator('#nav-flyout').isHidden(),true);
  await project.hover();
  await page.locator('#nav-flyout a[href="/unidades"]').click();
  await page.locator('#app h1').filter({hasText:'Unidades'}).waitFor();
  assert.equal(await page.locator('#nav-flyout').isHidden(),true);
  assert.equal(await page.locator('#sidebar').getAttribute('inert'),null);
  assert.deepEqual(errors,[]);
});

test('tema alterna e persiste a preferência',async()=>{
  await open('inicio');
  const before=await page.evaluate(()=>localStorage.getItem('asu-theme')||'system');
  await page.locator('#theme-toggle').click();
  const after=await page.evaluate(()=>({preference:localStorage.getItem('asu-theme'),theme:document.documentElement.dataset.theme}));
  assert.notEqual(after.preference,before);
  assert.ok(['light','dark'].includes(after.theme));
});

test('menu móvel abre, fecha pelo fundo e mantém a navegação inacessível quando fechado',async()=>{
  await page.setViewportSize({width:390,height:844});
  await open('inicio');
  assert.equal(await page.locator('#sidebar').getAttribute('inert'),'');
  await page.locator('#mobile-menu-button').click();
  assert.equal(await page.locator('body').evaluate(element=>element.classList.contains('nav-open')),true);
  assert.equal(await page.locator('#sidebar').getAttribute('inert'),null);
  await page.locator('#sidebar-backdrop').click({ position: { x: 370, y: 400 } });
  assert.equal(await page.locator('body').evaluate(element=>element.classList.contains('nav-open')),false);
  assert.equal(await page.locator('#sidebar').getAttribute('inert'),'');
  await page.setViewportSize({width:1280,height:720});
});

test('menu da conta abre e fecha com Escape',async()=>{
  await open('inicio');
  await page.locator('#account-button').click();
  assert.equal(await page.locator('#account-menu').isVisible(),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#account-menu').isVisible(),false);
});

test('edição da ficha salva automaticamente e permanece na rota',async()=>{
  await page.route('**/api/v1/units/1/students/2',async route=>{
    if(route.request().method()==='PUT'){writes.push({path:new URL(route.request().url()).pathname,body:route.request().postData()});return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(applicationStudentDetail)});}
    return route.fallback();
  });
  await open('alunos?student=2&edit=1');
  await page.evaluate(()=>{document.documentElement.style.minHeight='3000px';document.documentElement.style.scrollBehavior='auto';window.scrollTo(0,420);});
  await page.waitForTimeout(80);
  const before=await page.evaluate(()=>window.scrollY);
  assert.ok(before>0);
  const savedRequest=page.waitForRequest(request=>request.method()==='PUT'&&new URL(request.url()).pathname.endsWith('/students/2'));
  await page.locator('#student-form [name="name"]').fill('Novo participante');
  await page.waitForFunction(()=>document.querySelector('#student-autosave-status')?.textContent.includes('Salvo automaticamente')&&document.querySelector('#student-form [name="name"]')?.value==='Novo participante');
  await savedRequest;
  assert.ok(writes.some(write=>write.path.endsWith('/students/2')&&JSON.parse(write.body).name==='Novo participante'));
  assert.equal(await page.evaluate(()=>location.pathname+location.search),'/alunos?student=2&edit=1');
  const after=await page.evaluate(()=>window.scrollY);
  assert.ok(Math.abs(after-before)<=50,`scroll esperado ${before}, obtido ${after}`);
});

test('turma reúne várias matérias e permite excluir turma e ano',async()=>{
  await open('turmas?class=20');
  assert.match(await page.locator('#app').innerText(),/Matérias e educadores/);
  await page.locator('#class-subject-form [name="name"]').fill('Língua Portuguesa');
  await page.locator('#class-subject-form [name="evaluationModes"]').fill('Notas, Descritivo');
  await page.locator('#class-subject-form button:not([type="button"])').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Matéria adicionada.'));
  const subjectWrite=writes.find(item=>item.path.endsWith('/academic/subjects'));
  assert.equal(JSON.parse(subjectWrite.body).schoolClass,20);
  assert.deepEqual(JSON.parse(subjectWrite.body).evaluationModes,['Notas','Descritivo']);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-delete-class="20"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Turma excluída.');
  assert.ok(writes.some(item=>item.path.endsWith('/academic/classes/20')));
  await go('anos');
  await page.locator('[data-delete-year="10"]').click();
  await page.locator('dialog.confirm-year-dialog button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Ano letivo excluído.');
  assert.ok(writes.some(item=>item.path.endsWith('/academic/years/10')));
});

test('worker usa a própria origem e ignora URL de API antiga salva',async()=>{
  await page.addInitScript(()=>localStorage.setItem('asu-api-url','https://asu-hub.onrender.com'));
  const requested=[];
  page.on('request',request=>{if(request.url().includes('/api/v1/'))requested.push(request.url());});
  await open('inicio');
  assert.ok(requested.length>0);
  assert.ok(requested.every(url=>new URL(url).origin===base),requested.join('\n'));
});

test('diário remove ocorrências do formulário e amplia ações no mobile',async()=>{
  const day={date:'2026-03-01',subject:50,subjectName:'Matemática',hadClass:false,students:[{enrollment:1,studentName:'Ana Beatriz',grade:null,attendance:null,notes:''},{enrollment:2,studentName:'Carlos Eduardo',grade:null,attendance:null,notes:''}]};
  await page.route('**/classes/20/diary*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(day)}));
  await open('diario?class=20&subject=50&date=2026-03-01');
  assert.equal(await page.locator('#diary-record-form [name="occurrences"]').count(),0);
  assert.doesNotMatch(await page.locator('#diary-record-form').innerText(),/Ocorrências/);
  await page.setViewportSize({width:390,height:844});
  const actions=page.locator('#marks-form tbody tr').first().locator('td.row-actions');
  await actions.waitFor();
  assert.equal(await actions.evaluate(element=>getComputedStyle(element).display),'flex');
  const edit=actions.locator('[data-edit-diary-entry]');
  const trash=actions.locator('[data-remove-diary-entry]');
  const editBox=await edit.boundingBox(),trashBox=await trash.boundingBox(),actionsBox=await actions.boundingBox();
  assert.ok(editBox&&trashBox&&actionsBox);
  assert.ok(editBox.width>trashBox.width,'editar deve crescer mais que excluir');
  assert.ok(Math.abs(editBox.width+trashBox.width+8-actionsBox.width)<3,'ações devem ocupar a largura do card');
  await go('registros');
  assert.equal(await page.locator('#lesson-record-form [name="occurrences"]').count(),0);
});

test('matérias abre cadastro em modal, busca acompanhamento e corrige edição',async()=>{
  await page.route('**/api/v1/units/1/academic/subjects',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:50,schoolClass:20,name:'Matemática',teacherName:'Educador',evaluationMode:'Notas',evaluationModes:['Notas','Frequência']}
  ])}));
  await open('disciplinas');
  assert.equal(await page.locator('#subject-form').isHidden(),true);
  await page.locator('[data-open-subject-dialog]').click();
  const dialog=page.locator('#subject-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),true);
  const combo=dialog.locator('[name="evaluationModes"]');
  await combo.fill('Desc');
  assert.equal(await dialog.locator('[data-combo-value]:visible').count(),1);
  await combo.press('Enter');
  assert.equal(await combo.inputValue(),'Descritivo');
  await combo.fill('Notas, Freq');
  assert.equal(await dialog.locator('[data-combo-value]:visible').count(),1);
  await combo.press('ArrowDown');
  await combo.press('Enter');
  assert.equal(await combo.inputValue(),'Notas, Frequência');
  await dialog.locator('.modal-cancel').click();
  await page.locator('[data-edit-academic="50"]').click();
  assert.equal(new URL(page.url()).searchParams.get('modal'),'editar-academico-50');
  const editDialog=page.locator('dialog[open]').last();
  await editDialog.waitFor();
  assert.equal(await editDialog.locator('[name="name"]').inputValue(),'Matemática');
  assert.equal(await editDialog.locator('[name="evaluationModes"]').inputValue(),'Notas, Frequência');
  await editDialog.locator('.modal-cancel').click();
  await page.waitForFunction(()=>!new URL(location.href).searchParams.has('modal'));
  await open('disciplinas?modal=editar-academico-50');
  await page.locator('dialog.academic-edit-dialog[open]').waitFor();
  await page.locator('dialog.academic-edit-dialog[open] .modal-cancel').click();
  await page.locator('[data-delete-subject="50"]').click();
  await page.locator('dialog.confirm-action-dialog button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Matéria excluída.');
  assert.ok(writes.some(item=>item.path.endsWith('/academic/subjects/50')));
});

test('calendário exibe apenas as ações autorizadas de cada registro',async()=>{
  authPermissions=['calendar.read','calendar.update.own','calendar.delete.own'];
  await page.route('**/units/1/academic/calendars',route=>route.fulfill({json:[
    {id:71,year:10,name:'Meu calendário',events:[],canEdit:true,canDelete:false},
    {id:72,year:10,name:'Calendário da direção',events:[],canEdit:false,canDelete:false}
  ]}));
  await open('calendario');
  assert.equal(await page.locator('[data-open-calendar]').count(),0);
  assert.equal(await page.locator('[data-delete-calendar]').count(),0);
  assert.equal(await page.locator('[data-edit-calendar="72"]').count(),0);
  await page.locator('[data-edit-calendar="71"]').click();
  await page.locator('#calendar-dialog[open]').waitFor();
  assert.match(page.url(),/modal=editar-calendario-71/);
});

test('calendário cria eventos por Enter, edita e separa horários em aba',async()=>{
  const calendars=[{id:70,unit:1,year:10,name:'Calendário A',startsOn:'2026-01-01',endsOn:'2026-12-31',events:[]}];
  const schedules=[{id:80,unit:1,classId:20,className:'Grupo A',subjectId:50,subjectName:'Matemática',weekday:2,startsAt:'08:00',endsAt:'09:00',room:'Sala 1',active:true}];
  await page.route(/\/api\/v1\/units\/1\/academic\/calendars(?:\/.*)?$/,route=>{
    const req=route.request(),method=req.method(),pathname=new URL(req.url()).pathname;
    if(method!=='GET')writes.push({path:pathname,body:req.postData()});
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(method==='GET'?calendars:{id:70})});
  });
  await page.route(/\/api\/v1\/units\/1\/academic\/schedules(?:\/.*)?$/,route=>{
    const req=route.request(),method=req.method(),pathname=new URL(req.url()).pathname;
    if(method!=='GET')writes.push({path:pathname,body:req.postData()});
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(method==='GET'?schedules:{id:80})});
  });
  await open('calendario');
  assert.doesNotMatch(await page.locator('#app').innerText(),/Organize calendário escolar, horários e aulas programadas/);
  assert.deepEqual(await page.locator('.academic-tabs .diary-tab').allTextContents(),['Calendário','Horários','Eventos','Galeria']);
  await page.locator('[data-open-calendar]').click();
  const dialog=page.locator('#calendar-dialog');
  assert.equal(await dialog.evaluate(element=>element.open),true);
  const dateInput=dialog.locator('[name="eventDate"]');
  assert.match(await dateInput.inputValue(),/^\d{4}-\d{2}-\d{2}$/);
  await dialog.locator('[name="name"]').fill('Calendário Novo');
  await dialog.locator('[name="eventTitle"]').fill('Feriado municipal');
  await dialog.locator('[name="eventType"]').selectOption('FERIADO');
  await dialog.locator('[name="eventTitle"]').press('Enter');
  const eventRows=dialog.locator('#calendar-event-rows tr');
  assert.equal(await eventRows.count(),1);
  assert.match(await eventRows.first().innerText(),/Feriado municipal/);
  assert.match(await eventRows.first().innerText(),/Feriado/);
  assert.equal(await eventRows.first().locator('td').first().innerText(),await dateInput.inputValue());
  await dialog.locator('[data-edit-calendar-event="0"]').click();
  assert.equal(await dialog.locator('[name="eventTitle"]').inputValue(),'Feriado municipal');
  await dialog.locator('[name="eventTitle"]').fill('Feriado editado');
  await dialog.locator('[name="eventTitle"]').press('Enter');
  assert.match(await dialog.locator('#calendar-event-rows').innerText(),/Feriado editado/);
  await dialog.locator('[data-delete-calendar-event="0"]').click();
  assert.match(await dialog.locator('#calendar-event-rows').innerText(),/Nenhum evento adicionado/);
  await dialog.locator('[name="eventTitle"]').fill('Evento teste');
  await dialog.locator('[name="eventTitle"]').press('Enter');
  await dialog.locator('#calendar-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Calendário salvo.');
  const calendarWrite=writes.find(item=>item.path.endsWith('/academic/calendars'));
  assert.ok(calendarWrite);
  assert.deepEqual(JSON.parse(calendarWrite.body).events,[{date:await dateInput.inputValue(),title:'Evento teste',type:'EVENTO'}]);
  await page.locator('.academic-tabs a[href="#calendario?tab=schedules"]').click();
  await page.waitForFunction(()=>location.search.includes('tab=schedules'));
  await page.locator('[data-open-schedule]').waitFor();
  await page.locator('[data-open-schedule]').click();
  const scheduleDialog=page.locator('#schedule-dialog');
  await scheduleDialog.locator('[name="classId"]').selectOption('20');
  await scheduleDialog.locator('[name="subjectId"]').selectOption('50');
  await scheduleDialog.locator('[name="weekday"]').selectOption('3');
  await scheduleDialog.locator('[name="startsAt"]').fill('10:00');
  await scheduleDialog.locator('[name="endsAt"]').fill('11:00');
  await scheduleDialog.locator('[name="room"]').fill('Sala 2');
  await scheduleDialog.locator('#schedule-form button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Horário salvo.');
  const scheduleWrite=writes.find(item=>item.path.endsWith('/academic/schedules'));
  assert.ok(scheduleWrite);
  assert.deepEqual(JSON.parse(scheduleWrite.body),{classId:20,subjectId:50,weekday:3,startsAt:'10:00',endsAt:'11:00',room:'Sala 2'});
  await page.locator('[data-edit-schedule="80"]').click();
  assert.equal(await scheduleDialog.locator('[name="classId"]').inputValue(),'20');
  assert.equal(await scheduleDialog.locator('[name="subjectId"]').inputValue(),'50');
  await scheduleDialog.locator('[name="room"]').fill('Sala 3');
  await Promise.all([
    page.waitForResponse(response=>response.request().method()==='PUT' &&
      new URL(response.url()).pathname.endsWith('/academic/schedules/80')),
    scheduleDialog.locator('#schedule-form button[type="submit"]').click()
  ]);
  await scheduleDialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Horário salvo.');
  assert.ok(writes.some(item=>item.path.endsWith('/academic/schedules/80')&&item.body.includes('Sala 3')));
  await page.locator('[data-delete-schedule="80"]').click();
  await page.locator('dialog.confirm-action-dialog button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Horário excluído.');
  assert.ok(writes.some(item=>item.path.endsWith('/academic/schedules/80')));
});

test('planejamento usa modal, filtra por data, imprime e reutiliza por linha',async()=>{
  const plans=[
    {id:1,unit:1,classId:20,className:'Grupo A',section:'A',subjectId:50,subjectName:'Matemática',teacherId:1,teacherName:'Educador',level:'LESSON',title:'Plano A',scheduledOn:'2026-03-01',referenceStart:'2026-03-01',referenceEnd:'2026-03-31',status:'RASCUNHO',objective:'Objetivo A',bnccSkills:['EF05MA03'],methodology:'Metodologia',activities:'Atividades',notes:'Observações',currentVersion:1},
    {id:2,unit:1,classId:20,className:'Grupo A',section:'A',subjectId:50,subjectName:'Matemática',teacherId:1,teacherName:'Educador',level:'LESSON',title:'Plano B',scheduledOn:'2026-03-02',referenceStart:'2026-03-02',referenceEnd:'2026-03-31',status:'RASCUNHO',objective:'Objetivo B',bnccSkills:[],methodology:'Metodologia',activities:'Atividades',notes:'Observações',currentVersion:1}
  ];
  await page.route(/\/api\/v1\/units\/1\/lesson-plans(?:\/.*)?$/,route=>{
    const req=route.request(),pathname=new URL(req.url()).pathname,method=req.method();
    const reply=value=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
    if(method==='GET'&&pathname.endsWith('/lesson-plans'))return reply(plans);
    if(method==='GET'&&(pathname.endsWith('/attachments')||pathname.endsWith('/versions')||pathname.endsWith('/reviews')))return reply([]);
    if(method!=='GET')writes.push({path:pathname,body:req.postData()});
    return reply({id:3});
  });
  await open('aulas');
  assert.equal(await page.locator('#lesson-plan-dialog').count(),0);
  await page.locator('[data-open-lesson-plan]').click();
  assert.equal(await page.locator('#lesson-plan-dialog').evaluate(element=>element.open),true);
  const headers=await page.locator('#app table').first().locator('thead th').allTextContents();
  assert.ok(headers.includes('Matéria'));
  assert.ok(headers.includes('Objetivo'));
  assert.equal(await page.locator('[data-print-plan]').count(),2);
  assert.equal(await page.locator('[data-edit-plan]').count(),2);
  assert.equal(await page.locator('[data-reuse-plan]').count(),2);
  await page.locator('[data-close-lesson-plan]').click();
  await page.locator('#lesson-plan-date-filter [name="date"]').fill('2026-03-01');
  await page.waitForFunction(()=>location.search.includes('date=2026-03-01'));
  assert.equal(await page.locator('#app table tbody tr').count(),1);
  assert.match(await page.locator('#app table tbody').innerText(),/Plano A/);
  await page.evaluate(()=>{window.__printed=0;window.__planPrint='';window.print=()=>{window.__printed+=1;window.__planPrint=document.querySelector('.plan-print')?.innerText||'';};});
  await page.locator('[data-print-plan="1"]').click();
  await confirmPrint();
  assert.equal(await page.evaluate(()=>window.__printed),1);
  assert.match(await page.evaluate(()=>window.__planPrint),/Plano A/);
  await page.locator('[data-edit-plan="1"]').click();
  await page.waitForFunction(()=>document.querySelector('#lesson-plan-dialog')?.open===true);
  assert.equal(await page.locator('#lesson-plan-form').getAttribute('data-plan'),'1');
  await page.locator('[data-close-lesson-plan]').click();
  await page.locator('[data-reuse-plan="1"]').click();
  const reuse=page.locator('dialog[open]').last();
  await reuse.locator('[name="scheduledOn"]').fill('2026-04-01');
  await reuse.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Planejamento reutilizado.');
  const copy=writes.find(item=>item.path.endsWith('/lesson-plans/1/copy'));
  assert.ok(copy);
  assert.deepEqual(JSON.parse(copy.body),{title:'Plano A',scheduledOn:'2026-04-01'});
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-delete-plan="1"]').click();
  await page.locator('dialog.confirm-action-dialog button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Planejamento excluído.');
  assert.ok(writes.some(item=>item.path.endsWith('/lesson-plans/1')));
});

test('anos letivos reúne vagas, matérias e educadores em abas',async()=>{
  await open('anos');
  assert.deepEqual(await page.locator('.module-tabs .diary-tab').allTextContents(),['Anos letivos','Turmas','Vagas','Matérias','Educadores']);
  await page.locator('.module-tabs a[href="#anos?tab=vagas"]').click();
  await page.locator('#app h1').filter({hasText:'Vagas'}).waitFor();
  assert.deepEqual(await page.locator('#app table thead th').allTextContents(),['Turma','Classe','Ano','Turno','Capacidade','Ocupação','Disponíveis','Ações']);
  await page.locator('.module-tabs a[href="#anos?tab=materias"]').click();
  await page.locator('#app h1').filter({hasText:'Matérias'}).waitFor();
  assert.equal(await page.locator('#subject-filter').count(),1);
  await page.locator('.module-tabs a[href="#anos?tab=educadores"]').click();
  await page.locator('#app h1').filter({hasText:'Educadores'}).waitFor();
  assert.equal(await page.locator('#app table thead th').filter({hasText:'Educador'}).count(),1);
});

test('planejamento reúne revisão, diário e resultados em abas',async()=>{
  await page.route('**/api/v1/units/1/lesson-plans/queue',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([
    {id:91,title:'Plano A',teacherName:'Ana',className:'Grupo A',level:'LESSON',scheduledOn:'2026-03-01',status:'ENVIADO',currentVersion:1},
    {id:92,title:'Plano B',teacherName:'Bruno',className:'Grupo A',level:'WEEKLY',scheduledOn:'2026-03-02',status:'EM_ANALISE',currentVersion:2}
  ])}));
  await open('aulas');
  assert.deepEqual(await page.locator('.module-tabs .diary-tab').allTextContents(),['Planejamento de aulas','Revisão pedagógica','Diário de classe','Resultados']);
  await page.locator('.module-tabs a[href="#aulas?tab=revisao"]').click();
  await page.locator('#app h1').filter({hasText:'Revisão pedagógica'}).waitFor();
  assert.doesNotMatch(await page.locator('#app').innerText(),/Fila de planejamentos/);
  assert.equal(await page.locator('#lesson-plan-date-filter').count(),0);
  assert.equal(await page.locator('#app table tbody tr').count(),2);
  const reviewActions=await page.locator('.page-heading-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')));
  assert.deepEqual(reviewActions,['Imprimir revisão pedagógica']);
  assert.equal(await page.locator('[data-open-lesson-plan]').count(),0);
  await page.locator('.module-tabs').getByRole('link',{name:'Diário de classe'}).click();
  await page.locator('#app h1').filter({hasText:'Diário de classe'}).waitFor({state:'attached'});
  assert.equal(await page.locator('.diary-tabs:not(.module-tabs)').count(),1);
  await page.locator('.module-tabs').getByRole('link',{name:'Resultados'}).click();
  await page.locator('#app h1').filter({hasText:'Resultados'}).waitFor();
  assert.equal(await page.locator('#results-filter').count(),1);
});

test('calendário reúne eventos e galeria em abas e usa o título curto',async()=>{
  await open('calendario');
  assert.match((await page.locator('#app h1').innerText()).trim(),/^Calendário$/);
  assert.deepEqual(await page.locator('.module-tabs .diary-tab').allTextContents(),['Calendário','Horários','Eventos','Galeria']);
  await page.locator('.module-tabs a[href="#calendario?tab=events"]').click();
  await page.locator('#app h1').filter({hasText:'Eventos'}).waitFor();
  assert.equal(await page.locator('#event-form').count(),1);
  await page.locator('.module-tabs a[href="#calendario?tab=gallery"]').click();
  await page.locator('#app h1').filter({hasText:'Galeria'}).waitFor();
  assert.equal(await page.locator('#gallery-form').count(),1);
});

test('sidebar mantém apenas os módulos que ainda têm página própria',async()=>{
  await open('inicio');
  const nav=await page.locator('#main-nav').innerText();
  for(const label of ['Matérias e educadores','Revisão pedagógica','Eventos','Galeria','Diário de classe','Resultados'])assert.doesNotMatch(nav,new RegExp(label));
  assert.doesNotMatch(nav,/Turmas/);
  assert.match(nav,/Calendário/);
  assert.match(nav,/Planejamento de Aulas/);
});

test('status da conexão consulta Worker, banco e estrutura em tempo real',async()=>{
  await page.route('**/health',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'ok'})}));
  await page.route('**/health/ready',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'ok',database:'connected'})}));
  await page.route('**/health/schema',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,tables:{diary_days:true,lesson_records:true}})}));
  await open('conexao');
  assert.match(await page.locator('.status-overview').innerText(),/Todos os sistemas operacionais/);
  assert.match(await page.locator('#historico-disponibilidade').innerText(),/API do painel[\s\S]*Banco de dados[\s\S]*Estrutura do banco/);
  assert.equal(await page.locator('.status-details li').count(),2);
  await page.locator('[data-status-incidents]').click();
  assert.match(await page.locator('dialog.confirm-action-dialog').innerText(),/Não há incidentes registrados nos últimos 90 dias/);
  await page.locator('dialog.confirm-action-dialog button[type="submit"]').click();
});

test('RESETE exige perfil de rede, frase exata, aceite e confirmação final',async()=>{
  await open('manutencao');
  assert.equal(await page.locator('#app h1').innerText(),'Resete');
  const form=page.locator('#reset-form');
  const submit=form.locator('button');
  assert.equal(await submit.isDisabled(),true);
  await form.locator('[name="confirmation"]').fill('resetar');
  await form.locator('[name="acknowledge"]').check();
  assert.equal(await submit.isDisabled(),true);
  await form.locator('[name="confirmation"]').fill('RESETAR');
  assert.equal(await submit.isDisabled(),false);
  assert.equal(writes.some(write=>write.path.endsWith('/maintenance/reset')),false);
});

test('RESETE fica indisponível para perfis que não são administradores da rede',async()=>{
  authProfiles=[{id:1,code:'UNIT_DIRECTOR',name:'Diretor',scope:'UNIDADE',rank:60,description:''}];
  await open('manutencao');
  await page.getByRole('button',{name:'Sistema e API',exact:true}).hover();
  await page.locator('#nav-flyout').waitFor({state:'visible'});
  assert.doesNotMatch(await page.locator('#nav-flyout').innerText(),/RESETE/);
  assert.match(await page.locator('#app').innerText(),/Acesso não autorizado/);
});

// Regressões da auditoria mobile.
test('início mobile da secretaria abre filas com o mesmo escopo dos contadores',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
    kind:'SECRETARY',unit:{id:1,name:'Unidade A'},counts:{pendingDocuments:1,applications:3,activeEnrollments:10}
  }}));
  await open('inicio');
  const home=page.locator('.mobile-home');
  assert.equal(await home.getByRole('link',{name:/Ver fila/}).getAttribute('href'),'/documentos-aluno?fila=pendentes');
  const group=home.locator('.mobile-home-group');
  assert.equal(await group.getByRole('link',{name:/Matrículas ativas/}).getAttribute('href'),'/matriculas?status=Ativa');
  assert.equal(await group.getByRole('link',{name:/Revisar/}).getAttribute('href'),'/prematriculas?fila=pendentes');
  assert.match(await group.innerText(),/10[\s\S]*3/);
  assert.ok(await home.evaluate(el=>el.scrollWidth<=el.clientWidth));
});

test('início mobile da direção limita alertas, liga o plano à revisão e resume a unidade',async()=>{
  authProfiles=[{...teacherProfile,code:'UNIT_DIRECTOR'}];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
    kind:'UNIT_DIRECTOR',counts:{pendingPlans:1,classes:2,students:18,activeEnrollments:15},
    pendingPlans:[{id:91,title:'Oficina em revisão'}]
  }}));
  await page.route('**/api/v1/units/1/intelligence/insights',route=>route.fulfill({json:[
    {key:'photos',title:'Fotos',severity:'info',count:4},
    {key:'documents',title:'Documentos',severity:'warning',count:2},
    {key:'attendance',title:'Frequência',severity:'critical',count:1}
  ]}));
  await open('inicio');
  const home=page.locator('.mobile-home');
  assert.deepEqual(await home.locator('h2').allTextContents(),['Pontos de atenção','Revisão pedagógica','Resumo da unidade']);
  assert.deepEqual(await home.locator('.mobile-insight span').allTextContents(),['Frequência','Documentos']);
  assert.equal(await home.getByRole('link',{name:'Oficina em revisão'}).getAttribute('href'),'/revisao?plan=91');
  assert.deepEqual(await home.locator('.mobile-home-indicators strong').allTextContents(),['18','2','15']);
});

test('notas mobile explicam o filtro sem matérias vinculadas sem liberar rotas restritas',async()=>{
  authProfiles=[{...teacherProfile,code:'STUDENT'}];
  authPermissions=[];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{kind:'STUDENT',subjects:[],marks:[]}}));
  await open('inicio?view=notas');
  const subject=page.locator('#mobile-notes-subject');
  assert.equal(await subject.isDisabled(),true);
  assert.equal(await subject.locator('option').innerText(),'Nenhuma matéria vinculada');
  assert.deepEqual(await page.locator('#mobile-bottom-nav a').allTextContents(),['Início','Notas','Perfil']);
});

test('agenda mobile abre o diário da aula e mantém a aba atual dentro da faixa',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{
    kind:'TEACHER',classes:[classes[0]],subjects:[{id:50,schoolClass:20,name:'Matemática'}],
    agenda:[{date:'2026-03-01',startsAt:'08:00',className:'Grupo A',classId:20,subjectName:'Matemática',subjectId:50,planStatus:'APROVADO'}]
  }}));
  await open('aulas?date=2026-03-01');
  const card=page.locator('.mobile-lesson-card');
  assert.match(await card.innerText(),/08:00[\s\S]*Aprovado/);
  await card.getByRole('link',{name:'Abrir diário'}).tap();
  await page.locator('#diary-workspace[data-date="2026-03-01"][data-subject="50"][data-class="20"]').waitFor({state:'attached'});
  await page.getByRole('link',{name:'Trocar turma ou matéria'}).tap();
  await page.locator('#diary-context-date').fill('2026-03-02');
  await page.locator('.mobile-lesson-card[href*="2026-03-02"]').tap();
  await page.locator('#diary-workspace[data-date="2026-03-02"]').waitFor({state:'attached'});
  const recordTab=page.getByRole('link',{name:'Registro (aula)'});
  await recordTab.tap();
  await page.getByRole('heading',{name:'Registros da aula'}).waitFor();
  assert.ok(await recordTab.evaluate(tab=>{
    const bounds=tab.getBoundingClientRect(),frame=tab.parentElement.getBoundingClientRect();
    return bounds.left>=frame.left && bounds.right<=frame.right;
  }));
  assert.deepEqual(errors,[]);
});

test('consulta mobile combina matéria e data sem sair de Diário realizado',async()=>{
  authProfiles=[teacherProfile];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/lesson-records',route=>route.fulfill({json:[
    {id:7,subjectId:50,subjectName:'Matemática',className:'Grupo A',date:'2026-03-01',content:'Frações'},
    {id:8,subjectId:51,subjectName:'Música',className:'Grupo A',date:'2026-03-01',content:'Ritmo'},
    {id:9,subjectId:50,subjectName:'Matemática',className:'Grupo A',date:'2026-03-02',content:'Porcentagens'}
  ]}));
  await open('registros?date=2026-03-01');
  await page.locator('#lesson-record-date-filter select').selectOption('50');
  await page.waitForURL('**/registros?date=2026-03-01&subject=50');
  await page.getByText('Ritmo',{exact:true}).waitFor({state:'detached'});
  assert.equal(await page.getByText('Frações',{exact:true}).count(),1);
  assert.equal(await page.getByText('Porcentagens',{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
});

test('resultados e evento no celular mostram média válida e detalhe sem habilitar galeria da direção',async()=>{
  authProfiles=[{...teacherProfile,code:'UNIT_DIRECTOR'}];
  await createPage(mobileGatingViewport);
  await page.route('**/api/v1/units/1/classes/20/results',route=>route.fulfill({json:[
    {subject:50,mean:'8.50'},{subject:50,mean:0},{subject:50,mean:null},{subject:51,mean:10}
  ]}));
  await open('resultados');
  assert.match(await page.locator('.mobile-class-mean').textContent(),/4,25/);
  await page.route('**/api/v1/units/1/events',route=>route.fulfill({json:[
    {id:5,title:'Encontro cultural',status:'CONCLUIDO',description:'Apresentação de teatro'}
  ]}));
  await open('eventos');
  await page.locator('.mobile-event-details summary').tap();
  await page.getByText('Apresentação de teatro').waitFor();
  assert.match(await page.locator('#app').innerText(),/Realizado/);
  assert.equal(await page.getByRole('link',{name:/Galeria do evento/}).count(),0);
  assert.deepEqual(errors,[]);
});

test('impressão móvel de resultados permite conferir registros e configurar a saída antes de imprimir',async()=>{
  authProfiles=[{...teacherProfile,code:'UNIT_DIRECTOR'}];
  authPermissions=['grades.read'];
  await createPage({...mobileGatingViewport,isMobile:true});
  await page.route('**/api/v1/units/1/classes/20/results*',route=>route.fulfill({json:[
    {student_name:'Pessoa A',subject:50,subject_name:'Matemática',mean:8,attendance:92,status:'Aprovado'},
    {student_name:'Pessoa B',subject:50,subject_name:'Matemática',mean:9,attendance:98,status:'Aprovado'}
  ]}));
  await open('resultados');
  await page.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed++}});
  const trigger=page.getByRole('button',{name:'Imprimir resultados',exact:true});
  const print=page.locator('dialog.print-dialog[open]');
  await trigger.tap();
  await print.waitFor();
  assert.match(await print.locator('.print-preview').innerText(),/Pessoa A.*92%/s);
  assert.match(await print.innerText(),/Salvar como PDF/);
  assert.equal(await print.locator('[name="title"]').evaluate(el=>document.activeElement===el),false);
  const footer=print.locator('.print-config-actions');
  for(const width of [320,375,412]){
    await page.setViewportSize({width,height:667});
    const box=await print.boundingBox(),actions=await footer.boundingBox();
    assert.ok(Math.abs(box.width-width*.9)<1&&Math.abs(box.x-width*.05)<1);
    assert.ok(actions.y+actions.height<=667.5 && actions.y>box.y);
    assert.ok(await print.evaluate(el=>[el,el.querySelector('.print-mobile-content'),el.querySelector('.print-sheet')].every(item=>item.scrollWidth<=item.clientWidth+1 && item.clientHeight>0)));
    assert.ok((await print.getByRole('button',{name:'Imprimir',exact:true}).boundingBox()).height>=44);
  }
  await print.locator('[name=orientation]').selectOption('landscape');
  assert.equal(await print.locator('.print-sheet').getAttribute('data-orientation'),'landscape');
  const fixedY=(await footer.boundingBox()).y;
  await print.getByRole('button',{name:'Próximo'}).tap();
  assert.match(await print.locator('.print-preview').innerText(),/Pessoa B.*98%/s);
  await print.locator('summary').tap();
  await print.locator('[name=title]').fill('Relatório da turma');
  await print.locator('[name=columns]').first().uncheck();
  assert.doesNotMatch(await print.locator('.print-preview').innerText(),/Pessoa B/);
  assert.equal((await footer.boundingBox()).y,fixedY);
  assert.equal(await page.evaluate(()=>window.__printed),0);
  await print.getByRole('button',{name:'Imprimir',exact:true}).tap();
  await print.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.__printed),1);
  assert.match(await page.locator('#print-style').textContent(),/landscape/);
  assert.match(await page.locator('#print-meta').textContent(),/Relatório da turma/);
  await trigger.tap();
  await print.getByRole('button',{name:'Cancelar'}).tap();
  await print.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.__printed),1);
  assert.deepEqual(errors,[]);
});

test('compartilhamento móvel gera PDF apenas com as colunas escolhidas e o formato da prévia',async()=>{
  authProfiles=[{...teacherProfile,code:'UNIT_DIRECTOR'}];
  authPermissions=['grades.read'];
  await createPage({...mobileGatingViewport,isMobile:true});
  await page.addInitScript(()=>{
    window.sharedFiles=[];
    navigator.canShare=({files})=>files?.[0]?.type==='application/pdf';
    navigator.share=async({files})=>window.sharedFiles.push(new TextDecoder('windows-1252').decode(await files[0].arrayBuffer()));
  });
  await page.route('**/api/v1/units/1/classes/20/results*',route=>route.fulfill({json:[
    {student_name:'João Exemplo',subject:50,subject_name:'Matemática',mean:8,attendance:92,status:'Aprovado'},
    {student_name:'Maria Exemplo',subject:50,subject_name:'Matemática',mean:9,attendance:98,status:'Aprovado'}
  ]}));
  await open('resultados');
  await page.getByRole('button',{name:'Imprimir resultados'}).tap();
  const print=page.locator('dialog.print-dialog[open]');
  const share=print.getByRole('button',{name:'Compartilhar PDF'});
  await share.waitFor();
  await print.locator('[name=orientation]').selectOption('landscape');
  await print.locator('summary').tap();
  await print.locator('[name=columns][value="1"]').uncheck();
  assert.deepEqual(await page.evaluate(()=>window.sharedFiles),[]);
  await share.tap();
  await page.waitForFunction(()=>window.sharedFiles.length===1);
  const file=await page.evaluate(()=>window.sharedFiles[0]);
  assert.match(file,/^%PDF-1\.4/);
  assert.match(file,/MediaBox \[0 0 842 595\]/);
  assert.match(file,/João Exemplo/);
  assert.match(file,/Maria Exemplo/);
  assert.doesNotMatch(file,/Matemática/);
  assert.deepEqual(writes,[]);
});

const phoneViewport = {
  ...require('playwright').devices['Pixel 5'],
  viewport:{width:375,height:667},screen:{width:375,height:667},deviceScaleFactor:1,locale:'pt-BR'
};

async function checkMobileLayout(route) {
  const issues = await page.evaluate(() => {
    const outside = [];
    if (document.documentElement.scrollWidth > innerWidth) outside.push('rolagem lateral');
    const heading = document.querySelector('#app .page-heading h1')?.getBoundingClientRect();
    for (const el of document.querySelectorAll('#app .page-heading input, #app .page-heading select, #app .page-heading button, #app .page-heading a, #mobile-bottom-nav > *')) {
      const box = el.getBoundingClientRect();
      if (!box.width) continue;
      if (box.left < -1 || box.right > innerWidth+1 ||
          (el.closest('#mobile-bottom-nav') && (box.bottom > innerHeight+1 || box.top < 0))) outside.push(el.name||el.textContent);
      if (heading && box.left < heading.right && box.right > heading.left && box.top < heading.bottom && box.bottom > heading.top) outside.push('título sobreposto a '+el.name);
    }
    return outside;
  });
  assert.deepEqual(issues, [], route);
}

async function checkMobileSheet(dialog) {
  await dialog.waitFor();
  const {width,height} = page.viewportSize();
  const box=await dialog.boundingBox();
  assert.ok(Math.abs(box.width-width*.9)<1 && Math.abs(box.x-width*.05)<1,JSON.stringify(box));
  assert.ok(box.height<=height*.9+1 && Math.abs(box.y+box.height-height)<1);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  for(const button of await dialog.locator('.actions button:visible').all()){
    const bounds=await button.boundingBox();
    assert.ok(bounds.x>=box.x-1 && bounds.x+bounds.width<=box.x+box.width+1 && bounds.y>=box.y && bounds.y+bounds.height<=height+1,await button.innerText());
  }
}

test('auditoria mobile mantém os filtros, o título e a barra inferior no quadro',async()=>{
  for(const [profile,paths] of [[secretaryProfile,['matriculas','historico-unidade','alunos','prematriculas','documentos-aluno']],
    [teacherProfile,['diario','aulas','registros']],[{...teacherProfile,code:'UNIT_DIRECTOR'},['resultados']]]){
    authProfiles=[profile];
    await createPage(phoneViewport);
    for(const path of paths){
      await open(path);
      for(const width of [320,375,412,800]){
        await page.setViewportSize({width,height:667});
        await checkMobileLayout(path+' '+width);
      }
      await page.setViewportSize(phoneViewport.viewport);
    }
  }
});

test('auditoria mobile abre a matrícula pela lista, por vínculo e pela busca, sem perder o recorte',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(phoneViewport);
  await open('matriculas');
  const sheet=page.locator('#enrollment-create-card[open]');
  const cancel=sheet.getByRole('button',{name:'Cancelar',exact:true});
  const trigger=page.getByRole('button',{name:'Nova matrícula'});
  for(const width of [320,375,412,800]){
    await page.setViewportSize({width,height:667});
    await trigger.tap();
    await checkMobileSheet(sheet);
    assert.match(await sheet.locator('.mobile-step-heading').innerText(),/Etapa 1 de 3/);
    assert.ok(await sheet.locator('.mobile-step-heading').evaluate(el=>parseFloat(getComputedStyle(el,'::after').height)>0));
    await cancel.tap();
    await sheet.waitFor({state:'detached'});
  }
  await page.setViewportSize(phoneViewport.viewport);
  const filter=page.locator('#enrollment-history-filter');
  await filter.locator('[name=year]').selectOption('2026');
  await filter.locator('[name=link]').selectOption('sem');
  await page.getByRole('heading',{name:/Cadastros sem matrícula ativa/}).waitFor();
  await trigger.tap();
  await checkMobileSheet(sheet);
  await cancel.tap();
  await sheet.waitFor({state:'detached'});
  assert.equal(await filter.locator('[name=link]').inputValue(),'sem');
  await open('inicio');
  await page.locator('#mobile-topbar-search').tap();
  await checkMobileSheet(page.locator('#mobile-search-sheet[open]'));
  await page.locator('#page-search-input').fill('matr');
  await page.locator('#page-search-results a').filter({hasText:'Cadastrar matrícula'}).tap();
  await checkMobileSheet(sheet);
  await sheet.getByRole('searchbox').fill('ninguém');
  await sheet.getByText('Nenhum participante encontrado.').waitFor();
  await sheet.getByRole('searchbox').fill('Nome');
  await sheet.locator('[name=student]').selectOption('2');
  await sheet.getByRole('button',{name:'Avançar'}).tap();
  await checkMobileSheet(sheet);
  await sheet.locator('[name=schoolClass]').selectOption('20');
  await sheet.getByRole('button',{name:'Avançar'}).tap();
  await checkMobileSheet(sheet);
  await cancel.tap();
  await page.getByRole('button',{name:'Descartar alterações'}).tap();
  assert.ok(!writes.some(record=>record.path.endsWith('/enrollments')));
});

test('auditoria mobile aplica mudanças rápidas, limpa filtros e mantém operações acessíveis',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(phoneViewport);
  await page.route('**/api/v1/units/1/academic/classes',route=>route.fulfill({json:[...classes,{...classes[0],id:21,section:'B',name:'Grupo B'}]}));
  await open('matriculas');
  const filter=page.locator('#enrollment-history-filter');
  await filter.evaluate(form=>{
    for(const [key,value] of [['status','Cancelada'],['status','Ativa'],['section','B'],['section','A']]){
      form.elements[key].value=value;
      form.elements[key].dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  assert.equal(new URL(page.url()).searchParams.get('status'),'Ativa');
  assert.equal(new URL(page.url()).searchParams.get('section'),'A');
  await page.reload();
  await page.locator('.enrollments-list .enrollment-status.is-success').waitFor();
  const row=page.locator('.enrollments-list tbody tr').first();
  for(const btn of await row.getByRole('button').all()){
    const box=await btn.boundingBox();
    assert.ok(box.height>=44 && box.width>150);
  }
  await row.getByRole('button',{name:'Operações desta inscrição'}).tap();
  const sheet=page.locator('dialog.enrollment-action-card[open]');
  await checkMobileSheet(sheet);
  assert.equal(await sheet.locator('[data-save-enrollment]').evaluate(el=>getComputedStyle(el,'::after').content),'"Salvar alteração"');
  assert.equal(await sheet.locator('[data-enrollment-operation]').count(),4);
  await sheet.getByRole('button',{name:'Fechar'}).tap();
  await filter.locator('[name=status]').selectOption('Cancelada');
  await page.getByRole('button',{name:'Limpar filtros'}).tap();
  assert.equal(await filter.locator('[name=status]').inputValue(),'');
  await row.getByRole('button',{name:'Operações desta inscrição'}).waitFor();
  assert.deepEqual(writes,[]);
});

test('auditoria mobile mantém histórico no celular e explica o limite quando não há turma',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(phoneViewport);
  await open('historico-unidade');
  const trigger=page.locator('[data-open-history-bulk]');
  await trigger.tap();
  const sheet=page.locator('#history-bulk-dialog[open]');
  await checkMobileSheet(sheet);
  await sheet.getByRole('button',{name:'Cancelar'}).tap();
  await open('historico-unidade?year=11');
  await trigger.tap();
  await checkMobileSheet(sheet);
  assert.match(await sheet.innerText(),/apenas no desktop/);
  assert.equal(await sheet.locator('a[href*="turmas"]').count(),0);
  await sheet.getByRole('button',{name:'Fechar'}).tap();
  assert.deepEqual(writes,[]);
});

test('auditoria mobile diferencia dispensa, documento entregue e falta na lista e na ficha',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(phoneViewport);
  await page.route('**/api/v1/units/1/required-documents',route=>route.fulfill({json:[
    {id:1,name:'Identificação',active:true,required:true,appliesTo:'Aluno'},
    {id:2,name:'Certidão',active:true,required:true,appliesTo:'Aluno'},
    {id:3,name:'Declaração',active:true,required:false,appliesTo:'Aluno'}
  ]}));
  await page.route('**/api/v1/units/1/document-expectations',route=>route.fulfill({json:[{student:2,requirement:2,status:'Dispensado'}]}));
  await page.route('**/api/v1/units/1/students/2/document-expectations',route=>route.fulfill({json:[{requirement:2,status:'Dispensado'}]}));
  await open('documentos-aluno?fila=pendentes');
  const states=page.locator('#app .table-wrap').first().locator('.enrollment-status');
  assert.deepEqual(await states.allTextContents(),['Entregue','Dispensado','Não entregue']);
  await page.getByRole('link',{name:/Abrir documentos/}).tap();
  const change=page.getByRole('link',{name:'Trocar aluno'});
  await change.waitFor();
  assert.deepEqual(await states.allTextContents(),['Entregue','Dispensado','Não entregue']);
  await page.locator('[data-open-document]').tap();
  await checkMobileSheet(page.locator('#document-dialog[open]'));
  await page.locator('#document-dialog .modal-cancel').tap();
  await change.tap();
  await page.getByText(/Matrículas ativas com documentação/).waitFor();
  assert.deepEqual(writes,[]);
});

test('auditoria mobile combina origem e situação na fila de pré-matrículas',async()=>{
  authProfiles=[secretaryProfile];
  preEnrollmentsFixture=['Recebida','Em análise','Convertida'].map((status,index)=>({
    id:index+1,status,origin:index?'Portal':'Presencial',studentName:'Participante '+index,kind:'Nova matrícula',yearName:'2026'
  }));
  await createPage(phoneViewport);
  await open('prematriculas?fila=pendentes');
  const rows=page.locator('#app tbody tr');
  assert.equal(await rows.count(),2);
  assert.match(await page.locator('.application-totals').innerText(),/Recebida\s*1/);
  await page.locator('#application-filter [name=origin]').selectOption('Portal');
  await page.waitForURL(/origin=Portal/);
  await page.getByText('Participante 0',{exact:true}).waitFor({state:'detached'});
  assert.equal(await rows.count(),1);
  assert.match(await rows.innerText(),/Em análise/);
  await page.getByRole('button',{name:'Nova inscrição'}).tap();
  await checkMobileSheet(page.locator('#application-dialog[open]'));
  assert.deepEqual(writes,[]);
});

test('auditoria mobile preserva a idade incerta, os filtros, o total e a busca durante a rolagem',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(phoneViewport);
  await page.route('**/api/v1/units/1/students',route=>route.fulfill({json:[
    {...people[0],name:'Registro legado',birth:'0001-01-02',age:2025},
    {...people[1],name:'Pessoa adulta',birth:'1989-04-30',phone:'11911111111',hasPhoto:true}
  ]}));
  await open('alunos');
  const first=page.locator('tr[data-category]').first();
  assert.match(await first.innerText(),/Revisar nascimento/);
  const count=page.locator('.page-heading-count');
  const filter=page.locator('#student-filter');
  await filter.locator('[name=age]').selectOption('18-');
  assert.equal(await first.isVisible(),false);
  assert.equal(await count.innerText(),'1 de 2');
  await filter.getByText('Sem foto').tap();
  assert.equal(await count.innerText(),'0 de 2');
  await filter.getByText('Sem foto').tap();
  await filter.getByText('Com contato').tap();
  const row=page.locator('tr[data-category]:visible');
  assert.match(await row.innerText(),/Grupo A · Ativa/);
  await row.scrollIntoViewIfNeeded();
  const search=page.getByRole('searchbox',{name:'Buscar participante'});
  const box=await search.boundingBox();
  assert.ok(box.y>0 && box.y+box.height<667);
  await search.fill('inexistente');
  assert.equal(await count.innerText(),'0 de 2');
  await open('alunos?student=2');
  assert.match(await page.locator('.student-profile-header').innerText(),/Grupo A · Ativa/);
  await page.getByRole('link',{name:'Editar ficha'}).tap();
  const save=page.locator('[data-save-participant]');
  await save.waitFor();
  const birth=page.locator('#student-form [name=birth]');
  assert.equal(await birth.inputValue(),'2011-03-04');
  assert.equal(await page.locator('#student-form [name=birth] + time').innerText(),'4 de março de 2011');
  assert.ok(await save.isDisabled());
  assert.ok((await save.boundingBox()).y+44<=612);
  await page.locator('#student-form > details > summary').filter({hasText:'Endereço'}).tap();
  await page.locator('#student-form [name=street]').waitFor();
  await page.locator('#student-form [name=name]').waitFor({state:'hidden'});
  assert.match(await page.locator('#student-form .mobile-step-heading').innerText(),/Etapa 2 de/);
  assert.deepEqual(writes,[]);
});

test('auditoria mobile usa o educador vinculado à matéria sem acesso ao cadastro de pessoas',async()=>{
  authProfiles=[teacherProfile];
  authPermissions=['academic.read','lessons.read','lessons.manage','grades.read'];
  await createPage(phoneViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{kind:'TEACHER',subjects:[{id:50,schoolClass:20}]}}));
  let requests=0;
  await page.route('**/api/v1/units/1/people',route=>{requests++;return route.fulfill({status:403,json:{}});});
  await page.route('**/api/v1/units/1/academic/subjects',route=>route.fulfill({json:[
    {id:50,schoolClass:20,className:'Grupo A',name:'Matemática',teacher:70,teacherName:'Pessoa docente'},
    {id:51,schoolClass:20,className:'Grupo A',name:'Outra matéria',teacher:71,teacherName:'Outra pessoa'}
  ]}));
  await open('aulas?new=1');
  const dialog=page.locator('#lesson-plan-dialog[open]');
  await checkMobileSheet(dialog);
  assert.doesNotMatch(await dialog.innerText(),/Não há opções disponíveis em Educador/);
  const form=dialog.locator('#lesson-plan-form');
  await form.locator('[name=classId]').selectOption('20');
  await form.locator('[name=subjectId]').selectOption('50');
  assert.equal(await form.locator('[name=teacherId]').inputValue(),'70');
  assert.equal(await form.locator('[name=subjectId] option[value="51"]').count(),0);
  await form.locator('[name=scheduledOn]').fill('2026-12-14');
  await dialog.evaluate(el=>el.scrollTop=el.scrollHeight);
  const bottom=await form.locator('[name=referenceEnd]').boundingBox();
  assert.ok(bottom.y+bottom.height<=(await form.locator('.actions').boundingBox()).y);
  await checkMobileSheet(dialog);
  assert.equal(await form.locator('time[datetime="2026-12-14"]').textContent(),'14 de dezembro de 2026');
  await form.getByRole('button',{name:'Avançar'}).tap();
  assert.match(await form.locator('.mobile-step-heading').textContent(),/Etapa 2 de 4/);
  assert.equal(requests,0);
  assert.deepEqual(writes,[]);
});

test('auditoria mobile permite antecipar a gravação das notas válidas uma única vez',async()=>{
  authProfiles=[teacherProfile];
  await createPage(phoneViewport);
  await page.route('**/api/v1/units/1/portal',route=>route.fulfill({json:{kind:'TEACHER',classes:[classes[0]],subjects:[{id:50}]}}));
  const saved=[];
  await page.route('**/api/v1/units/1/classes/20/diary*',route=>{
    if(route.request().method()==='PUT')saved.push(route.request().postDataJSON());
    return route.fulfill({json:{date:'2026-03-01',subject:50,hadClass:true,students:[{enrollment:30,studentName:'Pessoa',grade:null,attendance:null}]}});
  });
  await open('diario?class=20&subject=50&date=2026-03-01');
  await page.locator('[data-diary-all-present]').tap();
  const grade=page.locator('[data-diary-grade]');
  await grade.fill('12');
  const save=page.locator('[data-save-marks]');
  assert.ok(await save.isDisabled());
  assert.ok(await page.locator('.mobile-grade-error').isVisible());
  await grade.fill('8.5');
  await save.tap();
  await page.locator('.mobile-diary-save').getByText('Salvo',{exact:true}).waitFor();
  await page.waitForTimeout(800);
  assert.equal(saved.length,1);
  assert.deepEqual(saved[0].entries,[{enrollment:30,grade:8.5,attendance:'P'}]);
});

test('auditoria mobile exibe o código em seis posições e mantém a colagem de códigos maiores',async()=>{
  requireLogin=true;
  await createPage(phoneViewport);
  await open('entrar');
  assert.equal(await page.locator('.auth-shortcuts').isVisible(),false);
  await page.locator('#login-form [name=email]').fill('teste@asu.local');
  await page.locator('#login-form [name=password]').fill('senha');
  await page.getByRole('button',{name:'Entrar',exact:true}).tap();
  const input=page.locator('#verify-form [name=code]');
  await input.fill('123456');
  assert.equal(await page.locator('.auth-code-cells > span:visible').count(),6);
  assert.equal(await input.inputValue(),'123456');
  assert.ok(await page.getByRole('button',{name:'Reenviar código'}).isVisible());
  await input.fill('12345678');
  assert.equal(await page.locator('.auth-code-cells').isVisible(),false);
  assert.equal(await input.inputValue(),'12345678');
});

test('auditoria mobile recupera Notas após recarga offline sem expor a sessão antes de continuar',async()=>{
  await openPwa('inicio?view=notas',(req,url)=>{
    if(url.pathname==='/api/v1/auth/me')return {body:{...authFixture,profiles:[{...teacherProfile,code:'STUDENT'}]}};
    if(url.pathname.endsWith('/portal'))return {body:{kind:'STUDENT',subjects:[{id:50,name:'Música'}],marks:[{subjectId:50,subjectName:'Música',grade:8,attendance:'P'}]}};
    return pwaResponse(req,url);
  });
  await waitForPwaData('/api/v1/units/1/portal','Música');
  await page.context().setOffline(true);
  assert.ok((await page.reload()).fromServiceWorker());
  await page.getByRole('heading',{name:'Sem conexão agora'}).waitFor();
  assert.doesNotMatch(await page.locator('#app').innerText(),/Música/);
  await page.getByRole('button',{name:'Continuar offline'}).tap();
  await page.getByRole('heading',{name:'Notas e frequência'}).waitFor();
  assert.match(await page.locator('.mobile-home').innerText(),/Nota 8/);
  assert.deepEqual(errors,[]);
});

test('auditoria mobile permite tentar novamente ao falhar o carregamento da lista',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(phoneViewport);
  await page.route('**/api/v1/units/1/enrollments',route=>route.fulfill({status:500,json:{message:'Erro de teste'}}));
  await open('matriculas');
  await page.unroute('**/api/v1/units/1/enrollments');
  await page.getByRole('button',{name:'Tentar novamente'}).tap();
  await page.locator('#enrollment-history-filter').waitFor();
  assert.deepEqual(writes,[]);
});

test('auditoria mobile exibe o formulário de documentos da inscrição em uma coluna',async()=>{
  authProfiles=[secretaryProfile];
  preEnrollmentsFixture=[{id:51,year:10,status:'Recebida',studentName:'Exemplo',origin:'Portal',kind:'Nova matrícula'}];
  await createPage(phoneViewport);
  await open('prematriculas');
  await page.locator('[data-application-documents]').tap();
  const sheet=page.locator('.application-document-dialog[open]');
  await checkMobileSheet(sheet);
  assert.equal(await sheet.locator('.application-document-hints').isVisible(),false);
  const fields=await sheet.locator('.application-document-fields > label').evaluateAll(labels=>labels.map(item=>item.getBoundingClientRect().x));
  assert.ok(fields.length>=4 && new Set(fields).size===1);
  await sheet.locator('[data-cancel]').tap();
  assert.deepEqual(writes,[]);
});

test('auditoria mobile mostra a versão do aplicativo no perfil',async()=>{
  authProfiles=[{...teacherProfile,code:'STUDENT'}];
  await createPage(phoneViewport);
  await open('perfil');
  const version=await page.locator('script[src*="app.js?v="]').evaluate(el=>new URL(el.src).searchParams.get('v'));
  assert.equal(await page.locator('.mobile-profile-version').innerText(),'Versão '+version);
});

const mobileWireframe = {...require('playwright').devices['Pixel 5'], ...mobileGatingViewport,
  screen:mobileGatingViewport.viewport, deviceScaleFactor:1, locale:'pt-BR'};

for(const code of ['STUDENT','GUARDIAN']){
  test(`B22/B24 · ${code} vê turma e abre galeria por evento com deslize`,async()=>{
    authProfiles=[{...teacherProfile,code}];
    authPermissions=['events.read','gallery.read'];
    await createPage(mobileWireframe);
    await page.route('**/portal',route=>route.fulfill({json:{kind:'STUDENT',
      subjects:[{id:50,name:'Música',teacherName:'Educadora',className:'Grupo A'}]}}));
    await page.route('**/gallery*',route=>route.fulfill({json:[
      {id:80,eventId:7,eventTitle:'Mostra',title:'Foto',mediaType:'IMAGE',url:'/now-icon-512.png'},
      {id:81,eventId:7,eventTitle:'Mostra',title:'Filme',mediaType:'VIDEO',url:'https://example.org/video'}
    ]}));
    await open('inicio');
    assert.match(await page.locator('#app').innerText(),/Educadora · Grupo A/);
    await open('galeria');
    const cards=page.locator('.media-thumb');
    assert.equal((await cards.first().boundingBox()).y,(await cards.last().boundingBox()).y);
    await cards.first().tap();
    const viewer=page.locator('#media-viewer');
    assert.equal((await viewer.boundingBox()).width,375);
    const touch=await page.context().newCDPSession(page);
    for(const [type,x] of [['touchStart',290],['touchMove',100],['touchEnd',0]]){
      await touch.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:300}]:[]});
    }
    await viewer.getByText('2 de 2 · Filme').waitFor({timeout:3500});
    await viewer.getByText('Anterior').tap();
    await viewer.getByText('1 de 2 · Foto').waitFor({timeout:3500});
    await viewer.getByText('Fechar').tap();
    await viewer.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
  });
}

test('B2/B21 · painel da Secretaria cabe e o formulário de substituição cancela sem escrita',async()=>{
  authProfiles=[secretaryProfile];
  await createPage(mobileWireframe);
  await page.route('**/uniforms',route=>route.fulfill({json:[{id:1,status:'Solicitado'}]}));
  await open('inicio');
  await page.locator('#notification-bell').tap();
  const panel=page.locator('#notification-panel');
  await panel.waitFor();
  const box=await panel.boundingBox();
  assert.ok(box.x>=0 && box.x+box.width<=375,JSON.stringify(box));
  assert.ok(await panel.getByText('Marcar todas como lidas').isVisible());
  await open('documentos-aluno?student=2');
  await page.locator('[data-replace-document]').tap();
  const form=page.locator('#document-swap-form');
  await form.waitFor();
  assert.equal(await form.locator('[name=displayName]').inputValue(),'Documento');
  assert.ok(await form.locator('[name=replacement]').evaluate(field=>field.required));
  await form.getByText('Cancelar').tap();
  await page.locator('#document-swap-dialog').waitFor({state:'hidden'});
  assert.deepEqual(writes,[]);
});

test('B16–B18 · estoque, solicitação e confirmação do movimento em 375 px',async()=>{
  authProfiles=[{...teacherProfile,code:'STOCK'}];
  await createPage(mobileWireframe);
  await page.route('**/stock/items',route=>route.fulfill({json:[
    {id:60,name:'Camiseta',measure:'un',code:'CAM',balance:2,variations:['P','M'],minimum:3}
  ]}));
  await open('almoxarifado?tab=estoque');
  assert.match(await page.locator('.stock-summary').innerText(),/Estoque baixo/);
  await page.locator('#stock-heading-filter [name=from]').fill('2026-12-15');
  assert.match(await page.locator('.stock-data-table').innerText(),/Nenhuma movimentação/);
  await open('almoxarifado?tab=solicitacoes');
  await page.locator('[data-open-uniform]').tap();
  assert.ok(await page.locator('#uniform-form textarea[name=notes]').isVisible());
  assert.match(await page.locator('#uniform-dialog').innerText(),/descontada automaticamente/);
  assert.ok((await page.locator('#uniform-form [name=quantity]').boundingBox()).height>=44);
  await open('almoxarifado?tab=movimentos');
  await page.locator('[data-open-stock-movement]').tap();
  const movement=page.locator('#movement-form');
  await movement.locator('[data-search-material]').fill('CAM');
  await movement.locator('[name=item]').selectOption('60');
  await movement.locator('[data-variation]').selectOption('P');
  await movement.locator('[name=quantity]').fill('1');
  await movement.locator('[type=submit]').tap();
  const confirm=page.locator('.confirm-action-dialog');
  await confirm.waitFor();
  assert.match(await confirm.innerText(),/Camiseta.* · P · Entrada/);
  await confirm.locator('[data-cancel]').tap();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
});

test('B11/B20 · análise com dados declarados e busca de documentos por participante',async()=>{
  authProfiles=[secretaryProfile];
  preEnrollmentsFixture=[{id:1,studentName:'Candidata',status:'Recebida',guardianName:'Pessoa de teste',
    guardianPhone:'0000',origin:'Portal',yearName:'2026',kind:'Nova matrícula'}];
  await createPage(mobileWireframe);
  await open('prematriculas');
  await page.locator('[data-open-application-review]').first().tap();
  const review=page.locator('#application-review-form');
  await review.waitFor();
  assert.match(await review.innerText(),/Pessoa de teste/);
  assert.equal(await review.locator('.application-review-hints').isVisible(),false);
  assert.ok((await review.locator('.application-review-status label').first().boundingBox()).height>=44);
  await review.locator('[data-cancel-application-review]').tap();
  await open('documentos-aluno');
  const search=page.locator('#document-student-search');
  await search.fill('inexistente');
  assert.equal(await page.locator('.document-participants tbody tr:visible').count(),0);
  await search.fill('Nome');
  assert.ok(await page.locator('.document-participants tbody tr:visible').count()>0);
  assert.deepEqual(writes,[]);
});
