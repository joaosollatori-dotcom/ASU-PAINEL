"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value = "") => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const githubPages = location.hostname.endsWith("github.io");
const configuredApi = document.querySelector('meta[name="asu-api-url"]')?.content || "";
let apiBase = (configuredApi || localStorage.getItem("asu-api-url") || (githubPages ? "" : location.origin)).replace(/\/$/, "");
const previewMode = githubPages && !apiBase;
const previewApi = previewMode ? window.createPreviewApi() : null;
let units = [];
let currentUnit = Number(localStorage.getItem("asu-unit") || 1);

const navGroups = {
  "Rede e pessoas": [["inicio","Visão geral"],["unidades","Unidades"],["pessoas","Pessoas"]],
  "Acadêmico": [["anos","Anos letivos"],["turmas","Turmas e vagas"],["disciplinas","Disciplinas"],["matriculas","Matrículas"],["diario","Diário de classe"],["resultados","Resultados"]],
  "Operações": [["acervo","Obras"],["exemplares","Exemplares"],["emprestimos","Empréstimos"],["materiais","Materiais"],["almoxarifado","Almoxarifado"]],
  "Configuração": [["conexao","Conexão do servidor"]]
};

async function request(path, options = {}) {
  if (previewApi) return previewApi.request(path, options);
  if (!apiBase) throw new Error("Configure a URL do servidor Java para usar o painel.");
  const response = await fetch(apiBase + path, {
    ...options,
    headers: {"Content-Type":"application/json", ...(options.headers || {})}
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || `Falha HTTP ${response.status}.`);
  return body;
}

const pageTitle = text => `<div class="page-heading"><div><span class="eyebrow">${esc(units.find(unit => unit.id === currentUnit)?.name || "Rede ASU")}</span><h1>${esc(text)}</h1></div><span class="mode-badge">${previewMode ? "Visualização gratuita" : "Dados do servidor"}</span></div>`;
const options = (items, selected, placeholder = "Selecione") => `<option value="">${placeholder}</option>${items.map(item => `<option value="${item.id}" ${Number(selected)===item.id?"selected":""}>${esc(item.name)}</option>`).join("")}`;
const table = (headers, rows) => `<div class="table-wrap"><table><thead><tr>${headers.map(header=>`<th>${esc(header)}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty-state">Nenhum registro encontrado.</td></tr>`}</tbody></table></div>`;
const input = (name,label,type="text",required=true,extra="") => `<label>${esc(label)}<input name="${name}" type="${type}" ${required?"required":""} ${extra}></label>`;
const toast = message => { const element=$("#toast"); element.textContent=message; element.classList.add("show"); clearTimeout(toast.timer); toast.timer=setTimeout(()=>element.classList.remove("show"),3000); };

function renderNav(route) {
  $("#main-nav").innerHTML = Object.entries(navGroups).map(([group,links]) => `<section class="nav-group"><h2>${group}</h2>${links.map(([key,label])=>`<a href="#${key}" ${route===key?'aria-current="page"':""}>${label}</a>`).join("")}</section>`).join("");
}

async function loadUnits() {
  units = await request("/api/v1/units");
  if (!units.some(unit => unit.id === currentUnit)) currentUnit = units[0]?.id;
  $("#unit-picker").innerHTML = units.map(unit=>`<option value="${unit.id}" ${unit.id===currentUnit?"selected":""}>${esc(unit.name)}</option>`).join("");
  $("#current-school").textContent = units.find(unit=>unit.id===currentUnit)?.name || "Rede ASU";
}

async function dashboard() {
  const data = await request("/api/v1/dashboard");
  const cards = [["Alunos cadastrados",data.totals.students,"pessoas"],["Turmas",data.totals.classes,"turmas"],["Matrículas ativas",data.totals.activeEnrollments,"matriculas"],["Disciplinas sem professor",data.totals.subjectsWithoutTeacher,"disciplinas"]]
    .map(([label,value,route])=>`<article class="metric"><span>${label}</span><strong>${value}</strong><a href="#${route}">Consultar</a></article>`).join("");
  const rows=data.units.map(unit=>`<tr><td>${esc(unit.name)}</td><td>${unit.students}</td><td>${unit.classes}</td><td>${unit.active_enrollments}</td><td>${unit.subjects_without_teacher}</td></tr>`).join("");
  return pageTitle("Visão geral")+`${previewMode?'<p class="notice preview-notice"><strong>Modo de visualização:</strong> os dados são demonstrativos e reiniciam ao atualizar a página.</p>':""}<section class="overview">${cards}</section><section class="dashboard-block"><h2>Resumo por unidade</h2>${table(["Unidade","Alunos","Turmas","Matrículas ativas","Sem professor"],rows)}</section>`;
}

async function unitsPage() {
  const rows=units.map(unit=>`<tr><td>${unit.id}</td><td>${esc(unit.name)}</td><td>${esc(unit.address)}</td><td>${unit.logo?`<a href="${esc(unit.logo)}" target="_blank" rel="noopener">Abrir</a>`:"—"}</td></tr>`).join("");
  return pageTitle("Unidades")+`<form class="panel" id="unit-form">${input("name","Nome")}${input("address","Endereço","text",false)}${input("logo","URL da logomarca","url",false)}<button>Cadastrar unidade</button></form>${table(["ID","Nome","Endereço","Logomarca"],rows)}`;
}

async function peoplePage() {
  const people=await request(`/api/v1/units/${currentUnit}/people`);
  const rows=people.map(person=>`<tr><td>${esc(person.category)}</td><td>${esc(person.name)}</td><td>${esc(person.email||"—")}</td><td>${esc(person.phone||"—")}</td><td>${esc(person.birth||"—")}</td></tr>`).join("");
  return pageTitle("Pessoas")+`<form class="panel" id="person-form"><label>Categoria<select name="category" required>${["Aluno","Responsável","Professor","Funcionário","Fornecedor"].map(value=>`<option>${value}</option>`).join("")}</select></label>${input("name","Nome")}${input("email","E-mail","email",false)}${input("phone","Celular","text",false)}${input("birth","Nascimento","date",false)}${input("education","Formação","text",false)}${input("contract","Regime de contratação","text",false)}<button>Cadastrar</button></form>${table(["Categoria","Nome","E-mail","Celular","Nascimento"],rows)}`;
}

async function yearsPage() {
  const years=await request(`/api/v1/units/${currentUnit}/academic/years`);
  const rows=years.map(year=>`<tr><td>${esc(year.name)}</td><td>${year.periods}</td><td>${year.minGrade.toFixed(1)}</td><td>${year.minAttendance.toFixed(1)}%</td></tr>`).join("");
  return pageTitle("Anos letivos")+`<form class="panel" id="year-form">${input("name","Ano letivo")}${input("periods","Etapas","number",true,'min="1" max="12"')}${input("minGrade","Média mínima","number",true,'min="0" max="10" step="0.1"')}${input("minAttendance","Frequência mínima (%)","number",true,'min="0" max="100" step="0.1"')}<button>Cadastrar</button></form>${table(["Ano","Etapas","Média mínima","Frequência mínima"],rows)}`;
}

async function classesPage() {
  const [classes,years]=await Promise.all([request(`/api/v1/units/${currentUnit}/academic/classes`),request(`/api/v1/units/${currentUnit}/academic/years`)]);
  const rows=classes.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.yearName)}</td><td>${esc(item.course)}</td><td>${esc(item.grade)}</td><td>${esc(item.shift)}</td><td>${item.occupied}/${item.capacity}</td><td>${item.available}</td></tr>`).join("");
  return pageTitle("Turmas e vagas")+`<form class="panel" id="class-form"><label>Ano letivo<select name="year" required>${options(years)}</select></label>${input("name","Turma")}${input("course","Curso")}${input("stage","Etapa de ensino")}${input("grade","Série")}${input("shift","Turno")}${input("capacity","Capacidade","number",true,'min="1"')}<button>Cadastrar</button></form>${table(["Turma","Ano","Curso","Série","Turno","Ocupação","Vagas"],rows)}`;
}

async function subjectsPage() {
  const [subjects,classes,teachers]=await Promise.all([request(`/api/v1/units/${currentUnit}/academic/subjects`),request(`/api/v1/units/${currentUnit}/academic/classes`),request(`/api/v1/units/${currentUnit}/people?category=Professor`)]);
  const rows=subjects.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.className)}</td><td>${esc(item.teacherName||"Sem professor")}</td></tr>`).join("");
  return pageTitle("Disciplinas")+`<form class="panel" id="subject-form">${input("name","Disciplina")}<label>Turma<select name="schoolClass" required>${options(classes)}</select></label><label>Professor<select name="teacher">${options(teachers)}</select></label><button>Cadastrar</button></form>${table(["Disciplina","Turma","Professor"],rows)}`;
}

async function enrollmentsPage() {
  const [enrollments,students,classes]=await Promise.all([request(`/api/v1/units/${currentUnit}/enrollments`),request(`/api/v1/units/${currentUnit}/people?category=Aluno`),request(`/api/v1/units/${currentUnit}/academic/classes`)]);
  const rows=enrollments.map(item=>`<tr><td>${esc(item.studentName)}</td><td>${esc(item.yearName)}</td><td>${esc(item.className)}</td><td>${esc(item.origin)}</td><td><span class="status status-${item.status.toLowerCase()}">${esc(item.status)}</span></td></tr>`).join("");
  return pageTitle("Matrículas")+`<form class="panel" id="enrollment-form"><label>Aluno<select name="student" required>${options(students)}</select></label><label>Turma<select name="schoolClass" required>${options(classes.map(item=>({...item,name:`${item.name} — ${item.available} vagas`})) )}</select></label>${input("origin","Origem da matrícula")}<button>Registrar matrícula</button></form>${table(["Aluno","Ano","Turma","Origem","Situação"],rows)}`;
}

async function diaryPage() {
  const classes=await request(`/api/v1/units/${currentUnit}/academic/classes`);
  const params=new URLSearchParams(location.hash.split("?")[1]||""); const classId=Number(params.get("class")||classes[0]?.id||0);
  const subjects=classId?await request(`/api/v1/units/${currentUnit}/academic/subjects?classId=${classId}`):[];
  const subjectId=Number(params.get("subject")||subjects[0]?.id||0); const period=Number(params.get("period")||1);
  let marks=[]; if(classId&&subjectId) marks=await request(`/api/v1/units/${currentUnit}/classes/${classId}/diary?subject=${subjectId}&period=${period}`);
  const rows=marks.map(mark=>`<tr><td>${esc(mark.studentName)}</td><td><input form="marks-form" name="grade_${mark.enrollment}" type="number" min="0" max="10" step="0.1" value="${mark.grade??""}" required></td><td><input form="marks-form" name="lessons_${mark.enrollment}" type="number" min="1" value="${mark.lessons??""}" required></td><td><input form="marks-form" name="absences_${mark.enrollment}" type="number" min="0" value="${mark.absences??0}" required></td></tr>`).join("");
  return pageTitle("Diário de classe")+`<form class="panel filter-panel" id="diary-filter"><label>Turma<select name="class">${options(classes,classId)}</select></label><label>Disciplina<select name="subject">${options(subjects,subjectId)}</select></label>${input("period","Etapa","number",true,'min="1" max="12" value="'+period+'"')}<button>Abrir</button></form>${marks.length?`<form id="marks-form" data-class="${classId}" data-subject="${subjectId}" data-period="${period}">${table(["Aluno","Nota","Aulas","Faltas"],rows)}<div class="actions"><button>Salvar diário</button></div></form>`:`<p class="notice">Selecione uma turma e uma disciplina com matrículas ativas.</p>`}`;
}

async function resultsPage() {
  const classes=await request(`/api/v1/units/${currentUnit}/academic/classes`); const params=new URLSearchParams(location.hash.split("?")[1]||""); const classId=Number(params.get("class")||classes[0]?.id||0);
  const results=classId?await request(`/api/v1/units/${currentUnit}/classes/${classId}/results`):[];
  const rows=results.map(item=>`<tr><td>${esc(item.student_name)}</td><td>${esc(item.subject_name)}</td><td>${item.mean??"—"}</td><td>${item.attendance==null?"—":item.attendance+"%"}</td><td><span class="status">${esc(item.status)}</span></td></tr>`).join("");
  return pageTitle("Resultados")+`<form class="panel filter-panel" id="results-filter"><label>Turma<select name="class">${options(classes,classId)}</select></label><button>Consultar</button><button type="button" class="button-light" onclick="print()">Imprimir</button></form>${table(["Aluno","Disciplina","Média","Frequência","Resultado"],rows)}`;
}

async function booksPage() {
  const books=await request(`/api/v1/units/${currentUnit}/library/books`);
  const rows=books.map(book=>`<tr><td>${esc(book.name)}</td><td>${esc(book.author)}</td><td>${esc(book.publisher||"—")}</td><td>${esc(book.media||"—")}</td><td>${esc(book.subject||"—")}</td></tr>`).join("");
  return pageTitle("Obras")+`<form class="panel" id="book-form">${input("name","Título")}${input("author","Autor")}${input("publisher","Editora","text",false)}${input("media","Tipo de mídia","text",false)}${input("language","Idioma","text",false)}${input("collection","Coleção","text",false)}${input("subject","Assunto ou gênero","text",false)}${input("digitalUrl","Link digital","url",false)}${input("videoUrl","Link de vídeo","url",false)}<button>Cadastrar obra</button></form>${table(["Título","Autor","Editora","Mídia","Assunto"],rows)}`;
}

async function copiesPage() {
  const [copies,books]=await Promise.all([request(`/api/v1/units/${currentUnit}/library/copies`),request(`/api/v1/units/${currentUnit}/library/books`)]);
  const rows=copies.map(copy=>`<tr><td>${esc(copy.name)}</td><td>${esc(copy.bookName)}</td><td><span class="status ${copy.available?'status-ativa':'status-cancelada'}">${copy.available?'Disponível':'Emprestado'}</span></td></tr>`).join("");
  return pageTitle("Exemplares")+`<form class="panel" id="copy-form">${input("name","Número de tombo")}<label>Obra<select name="book" required>${options(books)}</select></label><button>Cadastrar exemplar</button></form>${table(["Tombo","Obra","Situação"],rows)}`;
}

async function loansPage() {
  const [loans,copies,students]=await Promise.all([request(`/api/v1/units/${currentUnit}/library/loans`),request(`/api/v1/units/${currentUnit}/library/copies`),request(`/api/v1/units/${currentUnit}/people?category=Aluno`)]);
  const available=copies.filter(copy=>copy.available).map(copy=>({...copy,name:`${copy.name} — ${copy.bookName}`}));
  const due=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  const rows=loans.map(loan=>`<tr><td>${esc(loan.copyName)}</td><td>${esc(loan.bookName)}</td><td>${esc(loan.studentName)}</td><td>${esc(loan.dueOn)}</td><td>${loan.returnedAt?'Devolvido':loan.overdue?'<span class="status status-cancelada">Em atraso</span>':'Emprestado'}</td><td>${loan.returnedAt?'—':`<button type="button" class="link-button" data-return-loan="${loan.id}">Registrar devolução</button>`}</td></tr>`).join("");
  return pageTitle("Empréstimos")+`<form class="panel" id="loan-form"><label>Exemplar<select name="copy" required>${options(available)}</select></label><label>Aluno<select name="student" required>${options(students)}</select></label>${input("dueOn","Prazo","date",true,`value="${due}"`)}<button>Registrar empréstimo</button></form>${table(["Tombo","Obra","Aluno","Prazo","Situação","Ações"],rows)}`;
}

async function materialsPage() {
  const items=await request(`/api/v1/units/${currentUnit}/stock/items`);
  const rows=items.map(item=>`<tr><td>${esc(item.code)}</td><td>${esc(item.name)}</td><td>${esc(item.measure)}</td><td>${item.balance}</td></tr>`).join("");
  return pageTitle("Materiais")+`<form class="panel" id="item-form">${input("code","Código")}${input("name","Material")}${input("measure","Unidade de medida")}<button>Cadastrar material</button></form>${table(["Código","Material","Unidade","Saldo"],rows)}`;
}

async function stockPage() {
  const [items,movements]=await Promise.all([request(`/api/v1/units/${currentUnit}/stock/items`),request(`/api/v1/units/${currentUnit}/stock/movements`)]);
  const cards=items.map(item=>`<article class="metric"><span>${esc(item.name)}</span><strong>${item.balance}</strong><small>${esc(item.measure)}</small></article>`).join("");
  const rows=movements.map(move=>`<tr><td>${new Date(move.createdAt).toLocaleString("pt-BR")}</td><td>${esc(move.itemName)}</td><td>${move.delta>0?'Entrada':'Saída'}</td><td>${Math.abs(move.delta)}</td><td>${esc(move.note||"—")}</td></tr>`).join("");
  return pageTitle("Almoxarifado")+`<section class="overview stock-summary">${cards}</section><form class="panel" id="movement-form"><label>Material<select name="item" required>${options(items)}</select></label><label>Movimento<select name="direction"><option>Entrada</option><option>Saída</option></select></label>${input("quantity","Quantidade","number",true,'min="1"')}${input("note","Observação","text",false)}<button>Registrar movimento</button></form>${table(["Data","Material","Movimento","Quantidade","Observação"],rows)}`;
}

function connectionPage() {
  return pageTitle("Conexão do servidor")+`<section class="dashboard-block">${previewMode?'<p class="notice preview-notice">Você está visualizando gratuitamente pelo GitHub Pages. Esta conexão só será necessária quando o servidor Java for colocado em operação.</p>':""}<p>Para operar com dados persistentes do Supabase, informe a URL pública do servidor Java.</p><form class="panel" id="connection-form">${input("url","URL da API","url",true,`value="${esc(apiBase)}" placeholder="https://api.exemplo.com"`)}<button>Salvar e conectar</button></form></section>`;
}

async function bind(route) {
  const submitJson=(selector,path,transform=value=>value)=>{const form=$(selector);if(!form)return;form.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(form));await request(path,{method:"POST",body:JSON.stringify(transform(raw))});toast("Registro salvo com sucesso.");await render();}catch(error){toast(error.message);}};};
  submitJson("#unit-form","/api/v1/units");
  submitJson("#person-form",`/api/v1/units/${currentUnit}/people`,value=>({...value,birth:value.birth||null}));
  submitJson("#year-form",`/api/v1/units/${currentUnit}/academic/years`,value=>({...value,periods:Number(value.periods),minGrade:Number(value.minGrade),minAttendance:Number(value.minAttendance)}));
  submitJson("#class-form",`/api/v1/units/${currentUnit}/academic/classes`,value=>({...value,year:Number(value.year),capacity:Number(value.capacity)}));
  submitJson("#subject-form",`/api/v1/units/${currentUnit}/academic/subjects`,value=>({...value,schoolClass:Number(value.schoolClass),teacher:value.teacher?Number(value.teacher):null}));
  submitJson("#enrollment-form",`/api/v1/units/${currentUnit}/enrollments`,value=>({...value,student:Number(value.student),schoolClass:Number(value.schoolClass)}));
  submitJson("#book-form",`/api/v1/units/${currentUnit}/library/books`);
  submitJson("#copy-form",`/api/v1/units/${currentUnit}/library/copies`,value=>({...value,book:Number(value.book)}));
  submitJson("#loan-form",`/api/v1/units/${currentUnit}/library/loans`,value=>({...value,copy:Number(value.copy),student:Number(value.student)}));
  submitJson("#item-form",`/api/v1/units/${currentUnit}/stock/items`);
  submitJson("#movement-form",`/api/v1/units/${currentUnit}/stock/movements`,value=>({...value,item:Number(value.item),quantity:Number(value.quantity)}));
  const routeForm=(selector,target)=>{const form=$(selector);if(form)form.onsubmit=event=>{event.preventDefault();location.hash=target(new FormData(form));};};
  routeForm("#diary-filter",form=>`diario?class=${form.get("class")}&subject=${form.get("subject")}&period=${form.get("period")}`);
  routeForm("#results-filter",form=>`resultados?class=${form.get("class")}`);
  const marksForm=$("#marks-form"); if(marksForm)marksForm.onsubmit=async event=>{event.preventDefault();const form=new FormData(marksForm);const marks=[...marksForm.querySelectorAll('[name^="grade_"]')].map(input=>{const id=input.name.split("_")[1];return{enrollment:Number(id),grade:Number(form.get(`grade_${id}`)),lessons:Number(form.get(`lessons_${id}`)),absences:Number(form.get(`absences_${id}`))};});try{await request(`/api/v1/units/${currentUnit}/classes/${marksForm.dataset.class}/diary`,{method:"PUT",body:JSON.stringify({subject:Number(marksForm.dataset.subject),period:Number(marksForm.dataset.period),marks})});toast("Diário salvo.");await render();}catch(error){toast(error.message);}};
  const connection=$("#connection-form"); if(connection)connection.onsubmit=event=>{event.preventDefault();apiBase=new FormData(connection).get("url").replace(/\/$/,"");localStorage.setItem("asu-api-url",apiBase);location.hash="inicio";render();};
  document.querySelectorAll("[data-return-loan]").forEach(button=>button.onclick=async()=>{try{await request(`/api/v1/units/${currentUnit}/library/loans/${button.dataset.returnLoan}/return`,{method:"POST"});toast("Devolução registrada.");await render();}catch(error){toast(error.message);}});
}

async function render() {
  const route=(location.hash.slice(1)||"inicio").split("?")[0]; renderNav(route);
  const renderers={inicio:dashboard,unidades:unitsPage,pessoas:peoplePage,anos:yearsPage,turmas:classesPage,disciplinas:subjectsPage,matriculas:enrollmentsPage,diario:diaryPage,resultados:resultsPage,acervo:booksPage,exemplares:copiesPage,emprestimos:loansPage,materiais:materialsPage,almoxarifado:stockPage,conexao:connectionPage};
  try {
    if(route!=="conexao"){await loadUnits();}
    $("#app").innerHTML=await (renderers[route]||dashboard)(); await bind(route);
  } catch(error) {
    $("#app").innerHTML=pageTitle("Servidor indisponível")+`<p class="notice">${esc(error.message)}</p><p><a class="button-secondary" href="#conexao">Configurar conexão</a></p>`;
  }
}

$("#unit-picker").onchange=event=>{currentUnit=Number(event.target.value);localStorage.setItem("asu-unit",currentUnit);render();};
window.addEventListener("hashchange",render);
render();
