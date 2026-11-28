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
  "Plataforma completa": [["funcoes","Central das 264 funções"],["indicadores","Indicadores e riscos"]],
  "Matrículas": [["alunos","Ficha dos alunos"],["prematriculas","Pré-matrículas"],["matriculas","Matrículas"],["documentos-aluno","Documentos"],["uniformes","Uniformes"],["config-matriculas","Configuração"]],
  "Acadêmico": [["anos","Anos letivos"],["turmas","Turmas e vagas"],["disciplinas","Disciplinas"],["diario","Diário de classe"],["resultados","Resultados"]],
  "Operações": [["acervo","Obras"],["exemplares","Exemplares"],["emprestimos","Empréstimos"],["materiais","Materiais"],["almoxarifado","Almoxarifado"]],
  "Configuração": [["conexao","Conexão do servidor"]]
};

async function request(path, options = {}) {
  if (previewApi) return previewApi.request(path, options);
  if (!apiBase) throw new Error("Configure a URL do servidor Java para usar o painel.");
  const isFormData = options.body instanceof FormData;
  const response = await fetch(apiBase + path, {
    ...options,
    headers: isFormData ? (options.headers || {}) : {"Content-Type":"application/json", ...(options.headers || {})}
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || `Falha HTTP ${response.status}.`);
  return body;
}

const pageTitle = text => `<div class="page-heading"><div><span class="eyebrow">${esc(units.find(unit => unit.id === currentUnit)?.name || "Rede ASU")}</span><h1>${esc(text)}</h1></div><span class="mode-badge">${previewMode ? "Visualização gratuita" : "Dados do servidor"}</span></div>`;
const options = (items, selected, placeholder = "Selecione") => `<option value="">${placeholder}</option>${items.map(item => `<option value="${item.id}" ${Number(selected)===item.id?"selected":""}>${esc(item.name)}</option>`).join("")}`;
const table = (headers, rows) => `<div class="table-wrap"><table><thead><tr>${headers.map(header=>`<th>${esc(header)}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty-state">Nenhum registro encontrado.</td></tr>`}</tbody></table></div>`;
const input = (name,label,type="text",required=true,extra="") => `<label>${esc(label)}<input name="${name}" type="${type}" ${required?"required":""} ${extra}></label>`;
const textarea = (name,label,value="",required=false) => `<label>${esc(label)}<textarea name="${name}" ${required?"required":""}>${esc(value)}</textarea></label>`;
const checked = value => value ? "checked" : "";
const value = data => `value="${esc(data ?? "")}"`;
const toast = message => { const element=$("#toast"); element.textContent=message; element.classList.add("show"); clearTimeout(toast.timer); toast.timer=setTimeout(()=>element.classList.remove("show"),3000); };

function renderNav(route) {
  $("#main-nav").innerHTML = Object.entries(navGroups).map(([group,links]) => `<section class="nav-group"><h2>${group}</h2>${links.map(([key,label])=>`<a href="#${key}" ${route===key?'aria-current="page"':""}>${label}</a>`).join("")}</section>`).join("");
}

async function loadUnits() {
  units = await request("/api/v1/units");
  if (!units.some(unit => unit.id === currentUnit)) currentUnit = units[0]?.id;
  $("#unit-picker").innerHTML = units.map(unit=>`<option value="${unit.id}" ${unit.id===currentUnit?"selected":""}>${esc(unit.name)}</option>`).join("");
  $("#current-school").textContent = units.find(unit=>unit.id===currentUnit)?.name || "Rede ASU";
  if($("#status-school"))$("#status-school").textContent=units.find(unit=>unit.id===currentUnit)?.name||"Rede ASU";
}

async function dashboard() {
  const data = await request("/api/v1/dashboard");
  const cards = [["Alunos cadastrados",data.totals.students,"pessoas"],["Turmas",data.totals.classes,"turmas"],["Matrículas ativas",data.totals.activeEnrollments,"matriculas"],["Disciplinas sem professor",data.totals.subjectsWithoutTeacher,"disciplinas"]]
    .map(([label,value,route])=>`<article class="metric"><span>${label}</span><strong>${value}</strong><a href="#${route}">Consultar</a></article>`).join("");
  const rows=data.units.map(unit=>`<tr><td>${esc(unit.name)}</td><td>${unit.students}</td><td>${unit.classes}</td><td>${unit.active_enrollments}</td><td>${unit.subjects_without_teacher}</td></tr>`).join("");
  return pageTitle("Visão geral")+`${previewMode?'<p class="notice preview-notice"><strong>Modo de visualização:</strong> os dados são demonstrativos e reiniciam ao atualizar a página.</p>':""}<section class="overview">${cards}</section><section class="dashboard-block"><h2>Resumo por unidade</h2>${table(["Unidade","Alunos","Turmas","Matrículas ativas","Sem professor"],rows)}</section>`;
}

const featureFieldSets = {
  "Estrutura acadêmica": [["descricao","Descrição"],["disciplina","Disciplina"],["professor","Professor"],["periodo","Período"]],
  "Docência e aulas": [["descricao","Descrição"],["conteudo","Conteúdo"],["dataAula","Data da aula","date"],["material","Material ou link"]],
  "Avaliações e aprendizagem": [["descricao","Descrição"],["tipoAvaliacao","Tipo de avaliação"],["peso","Peso","number"],["dataAplicacao","Data de aplicação","date"]],
  "Notas, frequência e resultados": [["descricao","Descrição"],["etapa","Etapa avaliativa"],["criterio","Critério ou fórmula"],["resultado","Resultado"]],
  "Documentos e secretaria": [["tipoDocumento","Tipo de documento"],["solicitante","Solicitante"],["finalidade","Finalidade"],["assinatura","Assinatura necessária"]],
  "Contratos, bolsas e preços": [["contrato","Contrato ou serviço"],["beneficiario","Beneficiário"],["percentual","Percentual","number"],["competencia","Competência"]],
  "Financeiro e pagamentos": [["documento","Documento financeiro"],["pagador","Pagador/fornecedor"],["competencia","Competência"],["formaPagamento","Forma de pagamento"]],
  "Fiscal, contabilidade e orçamento": [["conta","Conta contábil"],["centroCusto","Centro de custo"],["competencia","Competência"],["documento","Documento fiscal"]],
  "Captação e processo seletivo": [["candidato","Candidato"],["origem","Origem"],["processo","Processo seletivo"],["contato","Contato"]],
  "Comunicação e calendário": [["destinatarios","Destinatários"],["canal","Canal"],["mensagem","Mensagem"],["dataEvento","Data do evento","datetime-local"]],
  "Ocorrências e atendimento": [["tipo","Tipo"],["classificacao","Classificação"],["relato","Relato"],["providencia","Providência"]],
  "Pessoas, cargos e RH": [["cargo","Cargo/função"],["setor","Setor"],["regime","Regime"],["formacao","Formação"]],
  "Biblioteca e acervo": [["obra","Obra/item"],["autor","Autor"],["tombo","Tombo"],["detalhes","Detalhes"]],
  "Estoque, patrimônio e compras": [["item","Item ou bem"],["codigo","Código/patrimônio"],["quantidade","Quantidade","number"],["fornecedor","Fornecedor"]],
  "Transporte e alimentação": [["fornecedor","Fornecedor"],["rotaCardapio","Rota/cardápio"],["beneficiarios","Beneficiários"],["vigencia","Vigência"]],
  "Acesso físico à escola": [["movimento","Entrada/saída"],["horario","Horário","datetime-local"],["responsavel","Responsável"],["observacao","Observação"]],
  "Indicadores e relatórios": [["periodo","Período"],["filtros","Filtros"],["agrupamento","Agrupamento"],["formato","Formato"]],
  "Permissões e administração": [["usuario","Usuário"],["perfil","Perfil"],["escopo","Escopo"],["restricao","Restrição"]],
  "Portais e integrações": [["integracao","Integração"],["conta","Conta"],["escopo","Escopo"],["configuracao","Configuração"]],
  "Automação e IA": [["agente","Agente"],["processo","Processo"],["gatilho","Gatilho"],["instrucoes","Instruções"]]
};

async function featuresPage() {
  const features=await request("/api/v1/features");
  const params=new URLSearchParams(location.hash.split("?")[1]||"");
  const area=params.get("area")||""; const query=(params.get("q")||"").toLowerCase();
  const areas=[...new Set(features.map(item=>item.area))];
  const filtered=features.filter(item=>(!area||item.area===area)&&(!query||`${item.code} ${item.name}`.toLowerCase().includes(query)));
  const rows=filtered.map(item=>`<tr><td><strong>${esc(item.code)}</strong></td><td>${esc(item.area)}</td><td>${esc(item.name)}</td><td>${esc(item.capability)}</td><td><a href="#operacao?code=${item.code}">Abrir função</a></td></tr>`).join("");
  return pageTitle("Central das 264 funções")+`<section class="dashboard-block"><p>Catálogo executável organizado por contexto de negócio. Cada função mantém registros próprios da unidade e histórico de alterações.</p><form class="panel filter-panel" id="feature-filter-form"><label>Área<select name="area"><option value="">Todas as áreas</option>${areas.map(item=>`<option ${item===area?"selected":""}>${esc(item)}</option>`).join("")}</select></label>${input("q","Buscar por código ou nome","search",false,value(params.get("q")||""))}<button>Filtrar</button></form><p><strong>${filtered.length}</strong> funções encontradas.</p>${table(["Código","Área","Função","Capacidade","Operação"],rows)}</section>`;
}

function operationDynamicFields(feature) {
  const fields=featureFieldSets[feature.area]||[["descricao","Descrição"],["referencia","Referência"],["responsavel","Responsável"],["observacao","Observação"]];
  return fields.map(([name,label,type="text"])=>input(`field_${name}`,label,type,false,type==="number"?'step="0.01"':"")).join("");
}

async function featureOperationPage() {
  const code=new URLSearchParams(location.hash.split("?")[1]||"").get("code")||"";
  if(!code)return pageTitle("Função ASU")+'<p class="notice">Selecione uma função no catálogo.</p>';
  const [feature,records,people,classes,enrollments]=await Promise.all([
    request(`/api/v1/features/${encodeURIComponent(code)}`),request(`/api/v1/units/${currentUnit}/features/${encodeURIComponent(code)}/records`),request(`/api/v1/units/${currentUnit}/people`),request(`/api/v1/units/${currentUnit}/academic/classes`),request(`/api/v1/units/${currentUnit}/enrollments`)
  ]);
  const rows=records.map(item=>`<tr><td>${item.id}</td><td>${esc(item.title)}</td><td><span class="status">${esc(item.status)}</span></td><td>${esc(item.priority)}</td><td>${Number(item.amount||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td><td>${esc(item.dueOn||"—")}</td><td>${new Date(item.updatedAt).toLocaleString("pt-BR")}</td><td class="row-actions"><button type="button" class="link-button" data-operation-attachment="${item.id}">Anexar arquivo</button>${item.status!=="CONCLUIDO"&&item.status!=="CANCELADO"?`<button type="button" class="link-button" data-operation-transition="${item.id}" data-status="${item.status==="ABERTO"?"EM_ANALISE":"CONCLUIDO"}">${item.status==="ABERTO"?"Iniciar análise":"Concluir"}</button><button type="button" class="link-button danger" data-operation-transition="${item.id}" data-status="CANCELADO">Cancelar</button>`:"Encerrado"}</td></tr>`).join("");
  return pageTitle(`${feature.code} — ${feature.name}`)+`<div class="actions"><a class="button-secondary" href="#funcoes">Voltar ao catálogo</a><a class="button-secondary" href="${apiBase}/api/v1/units/${currentUnit}/features/${feature.code}/report.csv">Exportar CSV</a></div><section class="dashboard-block"><p><strong>Área:</strong> ${esc(feature.area)} · <strong>Contexto:</strong> ${esc(feature.boundedContext)} · <strong>Stakeholders:</strong> ${feature.stakeholders.map(esc).join(", ")}</p><form class="stacked-form" id="feature-operation-form" data-code="${feature.code}"><fieldset><legend>Identificação e vínculos</legend><div class="form-grid">${input("title","Título do registro")}<label>Prioridade<select name="priority"><option>NORMAL</option><option>BAIXA</option><option>ALTA</option><option>URGENTE</option></select></label><label>Pessoa<select name="person">${options(people)}</select></label><label>Turma<select name="schoolClass">${options(classes)}</select></label><label>Matrícula<select name="enrollment">${options(enrollments.map(item=>({...item,name:`${item.studentName} — ${item.yearName}/${item.className}`})))}</select></label>${input("amount","Valor (quando aplicável)","number",false,'min="0" step="0.01" value="0"')}${input("dueOn","Prazo","date",false)}</div></fieldset><fieldset><legend>Dados da função</legend><div class="form-grid">${operationDynamicFields(feature)}</div></fieldset><button>Salvar registro</button></form></section><section class="dashboard-block"><h2>Registros da função</h2>${table(["ID","Título","Situação","Prioridade","Valor","Prazo","Atualização","Ações"],rows)}</section>`;
}

async function indicatorsPage() {
  const [summary,risk]=await Promise.all([request(`/api/v1/units/${currentUnit}/indicators`),request(`/api/v1/units/${currentUnit}/indicators/risk`)]);
  const cards=[["Alunos",summary.students],["Matrículas ativas",summary.activeEnrollments],["Evasão",`${summary.dropoutRate}%`],["Turmas",summary.classes],["Disciplinas sem professor",summary.subjectsWithoutTeacher],["Operações abertas",summary.openOperations],["Operações vencidas",summary.overdueOperations]].map(([label,total])=>`<article class="metric"><span>${esc(label)}</span><strong>${esc(total)}</strong></article>`).join("");
  const riskRows=risk.map(item=>`<tr><td>${esc(item.studentName)}</td><td>${Number(item.average).toFixed(2)}</td><td>${Number(item.attendance).toFixed(2)}%</td></tr>`).join("");
  const grouped=(items)=>items.map(item=>`<tr><td>${esc(item.name)}</td><td>${item.total}</td></tr>`).join("");
  return pageTitle("Indicadores e risco escolar")+`<section class="overview">${cards}</section><div class="two-columns"><section class="dashboard-block"><h2>Matrículas por curso</h2>${table(["Curso","Total"],grouped(summary.enrollmentsByCourse))}</section><section class="dashboard-block"><h2>Matrículas por etapa</h2>${table(["Etapa","Total"],grouped(summary.enrollmentsByStage))}</section></div><section class="dashboard-block"><h2>Alunos com risco acadêmico</h2>${table(["Aluno","Média","Frequência"],riskRows)}</section>`;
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

function guardianFields(prefix, label, guardian = {}) {
  return `<fieldset><legend>${esc(label)}</legend><div class="form-grid">
    ${input(`${prefix}Name`,"Nome completo","text",false,value(guardian.name))}
    ${input(`${prefix}Cpf`,"CPF","text",false,value(guardian.cpf))}
    ${input(`${prefix}RgNumber`,"RG","text",false,value(guardian.rgNumber))}
    ${input(`${prefix}Phone`,"Telefone","tel",false,value(guardian.phone))}
    ${input(`${prefix}Email`,"E-mail","email",false,value(guardian.email))}
    ${input(`${prefix}Occupation`,"Profissão","text",false,value(guardian.occupation))}
    ${input(`${prefix}Workplace`,"Local de trabalho","text",false,value(guardian.workplace))}
    <label class="check-field"><input name="${prefix}Legal" type="checkbox" ${checked(guardian.legalResponsible)}> Responsável legal</label>
    <label class="check-field"><input name="${prefix}Financial" type="checkbox" ${checked(guardian.financialResponsible)}> Responsável financeiro</label>
    <label class="check-field"><input name="${prefix}Pickup" type="checkbox" ${guardian.authorizedPickup===false?"": "checked"}> Autorizado a buscar</label>
    <label class="check-field"><input name="${prefix}Lives" type="checkbox" ${checked(guardian.livesWithStudent)}> Mora com o aluno</label>
  </div></fieldset>`;
}

function studentFields(detail = null) {
  const student=detail?.student||{};
  const mother=detail?.guardians?.find(item=>item.relationship==="Mãe")||{};
  const father=detail?.guardians?.find(item=>item.relationship==="Pai")||{};
  return `<fieldset><legend>Identificação do aluno</legend><div class="form-grid">
    ${input("name","Nome completo","text",true,value(student.name))}
    ${input("birth","Data de nascimento","date",true,value(student.birth))}
    ${input("cpf","CPF","text",false,value(student.cpf))}
    ${input("rgNumber","Número do RG","text",false,value(student.rgNumber))}
    ${input("rgIssuer","Órgão emissor do RG","text",false,value(student.rgIssuer))}
    ${input("rgState","UF do RG","text",false,`${value(student.rgState)} maxlength="2"`)}
    ${input("rgIssuedOn","Emissão do RG","date",false,value(student.rgIssuedOn))}
    ${input("nationality","Nacionalidade","text",false,value(student.nationality||"Brasileira"))}
    ${input("birthPlace","Naturalidade","text",false,value(student.birthPlace))}
    ${input("gender","Gênero","text",false,value(student.gender))}
    ${input("raceColor","Raça/cor","text",false,value(student.raceColor))}
    ${input("phone","Telefone do aluno","tel",false,value(student.phone))}
    ${input("email","E-mail do aluno","email",false,value(student.email))}
    ${input("currentSchool","Escola onde estuda","text",false,value(student.currentSchool))}
    ${input("previousSchool","Escola anterior","text",false,value(student.previousSchool))}
  </div></fieldset>
  <fieldset><legend>Endereço</legend><div class="form-grid">
    ${input("postalCode","CEP","text",false,value(student.postalCode))}
    ${input("street","Rua ou logradouro","text",false,value(student.street))}
    ${input("houseNumber","Número da casa","text",false,value(student.houseNumber))}
    ${input("complement","Complemento","text",false,value(student.complement))}
    ${input("district","Bairro","text",false,value(student.district))}
    ${input("city","Cidade","text",false,value(student.city))}
    ${input("state","UF","text",false,`${value(student.state)} maxlength="2"`)}
  </div></fieldset>
  <fieldset><legend>Saúde e emergência</legend><div class="form-grid">
    ${input("emergencyContactName","Contato de emergência","text",false,value(student.emergencyContactName))}
    ${input("emergencyContactPhone","Telefone de emergência","tel",false,value(student.emergencyContactPhone))}
    ${input("bloodType","Tipo sanguíneo","text",false,value(student.bloodType))}
    ${input("allergies","Alergias","text",false,value(student.allergies))}
    ${input("medications","Medicamentos","text",false,value(student.medications))}
    ${input("disabilities","Deficiências","text",false,value(student.disabilities))}
    ${input("specialNeeds","Necessidades e adaptações","text",false,value(student.specialNeeds))}
    <label class="check-field"><input name="transportRequired" type="checkbox" ${checked(student.transportRequired)}> Necessita transporte escolar</label>
  </div>${textarea("notes","Observações importantes",student.notes||"")}</fieldset>
  ${guardianFields("mother","Mãe",mother)}${guardianFields("father","Pai",father)}`;
}

function buildGuardian(raw,prefix) {
  return {name:raw[`${prefix}Name`]||"",cpf:raw[`${prefix}Cpf`]||"",rgNumber:raw[`${prefix}RgNumber`]||"",
    phone:raw[`${prefix}Phone`]||"",email:raw[`${prefix}Email`]||"",occupation:raw[`${prefix}Occupation`]||"",
    workplace:raw[`${prefix}Workplace`]||"",legalResponsible:raw[`${prefix}Legal`]==="on",
    financialResponsible:raw[`${prefix}Financial`]==="on",authorizedPickup:raw[`${prefix}Pickup`]==="on",
    livesWithStudent:raw[`${prefix}Lives`]==="on",priority:prefix==="mother"?1:2,notes:""};
}

function buildStudentPayload(raw) {
  return {name:raw.name,email:raw.email||"",phone:raw.phone||"",birth:raw.birth||null,cpf:raw.cpf||"",
    rgNumber:raw.rgNumber||"",rgIssuer:raw.rgIssuer||"",rgState:raw.rgState||"",rgIssuedOn:raw.rgIssuedOn||null,
    nationality:raw.nationality||"Brasileira",birthPlace:raw.birthPlace||"",gender:raw.gender||"",raceColor:raw.raceColor||"",
    currentSchool:raw.currentSchool||"",previousSchool:raw.previousSchool||"",postalCode:raw.postalCode||"",
    street:raw.street||"",houseNumber:raw.houseNumber||"",complement:raw.complement||"",district:raw.district||"",
    city:raw.city||"",state:raw.state||"",emergencyContactName:raw.emergencyContactName||"",
    emergencyContactPhone:raw.emergencyContactPhone||"",bloodType:raw.bloodType||"",allergies:raw.allergies||"",
    medications:raw.medications||"",disabilities:raw.disabilities||"",specialNeeds:raw.specialNeeds||"",
    transportRequired:raw.transportRequired==="on",notes:raw.notes||"",mother:buildGuardian(raw,"mother"),father:buildGuardian(raw,"father")};
}

async function studentsPage() {
  const params=new URLSearchParams(location.hash.split("?")[1]||"");
  const studentId=Number(params.get("student")||0);
  const [students,detail]=await Promise.all([request(`/api/v1/units/${currentUnit}/students`),studentId?request(`/api/v1/units/${currentUnit}/students/${studentId}`):null]);
  const rows=students.map(item=>`<tr><td>${esc(item.name)}</td><td>${item.age??"—"}</td><td>${esc(item.cpf||"—")}</td><td>${esc(item.rgNumber||"—")}</td><td>${esc(item.currentSchool||"—")}</td><td>${esc(item.motherName||item.fatherName||"—")}</td><td><a href="#alunos?student=${item.id}">Editar ficha</a></td></tr>`).join("");
  return pageTitle("Ficha dos alunos")+`${table(["Aluno","Idade","CPF","RG","Escola atual","Responsável","Ações"],rows)}
    <section class="dashboard-block"><h2>${studentId?"Editar ficha completa":"Cadastrar aluno"}</h2>
    <form class="stacked-form" id="student-form" data-student="${studentId||""}">${studentFields(detail)}
    <div class="actions"><button>${studentId?"Salvar alterações":"Cadastrar aluno"}</button>${studentId?'<a class="button-secondary" href="#alunos">Cancelar edição</a>':""}</div></form></section>`;
}

async function applicationsPage() {
  const [applications,years,classes]=await Promise.all([request(`/api/v1/units/${currentUnit}/enrollment-applications`),request(`/api/v1/units/${currentUnit}/academic/years`),request(`/api/v1/units/${currentUnit}/academic/classes`)]);
  const rows=applications.map(item=>`<tr><td>${esc(item.studentName)}</td><td>${esc(item.kind)}</td><td>${esc(item.yearName)}</td><td>${esc(item.guardianName)}</td><td>${esc(item.guardianPhone)}</td><td><span class="status">${esc(item.status)}</span></td><td class="row-actions">${!item.createdEnrollment?`<button type="button" class="link-button" data-application-status="${item.id}" data-status="Deferida">Deferir</button><button type="button" class="link-button danger" data-application-status="${item.id}" data-status="Indeferida">Indeferir</button>${item.status==="Deferida"?`<button type="button" class="link-button" data-convert-application="${item.id}">Matricular</button>`:""}`:"Convertida"}</td></tr>`).join("");
  return pageTitle("Pré-matrículas online")+`${table(["Aluno","Tipo","Ano","Responsável","Telefone","Situação","Ações"],rows)}
    <section class="dashboard-block"><h2>Nova inscrição</h2><form class="stacked-form" id="application-form">
      <fieldset><legend>Processo solicitado</legend><div class="form-grid"><label>Ano letivo<select name="year" required>${options(years)}</select></label><label>Turma pretendida<select name="desiredClass">${options(classes)}</select></label><label>Tipo<select name="kind"><option>Nova matrícula</option><option>Rematrícula</option></select></label>${input("origin","Origem","text",true,'value="Portal de pré-matrícula"')}</div></fieldset>
      ${studentFields()}<div class="actions"><button>Enviar inscrição</button></div></form></section>`;
}

async function studentDocumentsPage() {
  const params=new URLSearchParams(location.hash.split("?")[1]||"");
  const [students,required]=await Promise.all([request(`/api/v1/units/${currentUnit}/students`),request(`/api/v1/units/${currentUnit}/required-documents`)]);
  const studentId=Number(params.get("student")||students[0]?.id||0);
  const documents=studentId?await request(`/api/v1/units/${currentUnit}/students/${studentId}/documents`):[];
  const rows=documents.map(doc=>`<tr><td>${esc(doc.documentType)}</td><td>${esc(doc.displayName)}</td><td>${esc(doc.fileName)}</td><td>v${doc.version}</td><td>${Math.ceil(doc.sizeBytes/1024)} KB</td><td><span class="status">${esc(doc.status)}</span></td><td class="row-actions"><a href="${apiBase}/api/v1/units/${currentUnit}/students/${studentId}/documents/${doc.id}/download">Baixar</a><button type="button" class="link-button" data-edit-document="${doc.id}" data-name="${esc(doc.displayName)}" data-type="${esc(doc.documentType)}" data-status="${esc(doc.status)}">Alterar</button><button type="button" class="link-button" data-replace-document="${doc.id}">Substituir arquivo</button></td></tr>`).join("");
  return pageTitle("Documentos do aluno")+`<form class="panel filter-panel" id="student-document-filter"><label>Aluno<select name="student">${options(students,studentId)}</select></label><button>Consultar</button></form>
    ${table(["Tipo","Nome","Arquivo","Versão","Tamanho","Situação","Ações"],rows)}
    <form class="panel" id="document-form" data-student="${studentId}"><label>Tipo<select name="documentType" required>${required.filter(item=>item.active).map(item=>`<option>${esc(item.name)}</option>`).join("")}<option>Outro</option></select></label>${input("displayName","Nome do documento")}${input("file","Arquivo","file",true,'accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"')}<label>Situação<select name="status"><option>Entregue</option><option>Validado</option><option>Pendente</option><option>Devolvido</option><option>Rejeitado</option></select></label>${input("notes","Observações","text",false)}<button>Salvar arquivo</button></form>`;
}

async function uniformsPage() {
  const [students,requests]=await Promise.all([request(`/api/v1/units/${currentUnit}/students`),request(`/api/v1/units/${currentUnit}/uniforms`)]);
  const rows=requests.map(item=>`<tr><td>${esc(item.studentName)}</td><td>${esc(item.item)}</td><td>${esc(item.size)}</td><td>${item.quantity}</td><td>${esc(item.requestedOn)}</td><td>${esc(item.deliveredOn||"—")}</td><td>${esc(item.returnedOn||"—")}</td><td><span class="status">${esc(item.status)}</span></td><td class="row-actions">${item.status!=="Entregue"&&item.status!=="Devolvido"?`<button type="button" class="link-button" data-uniform-status="${item.id}" data-status="Entregue">Entregar</button>`:""}${item.status==="Entregue"?`<button type="button" class="link-button" data-uniform-status="${item.id}" data-status="Devolvido">Devolver</button>`:""}</td></tr>`).join("");
  return pageTitle("Uniformes")+`<form class="panel" id="uniform-form"><label>Aluno<select name="student" required>${options(students)}</select></label><label>Item<select name="item"><option>Camiseta</option><option>Calça</option><option>Short</option><option>Agasalho</option><option>Kit completo</option></select></label>${input("size","Tamanho")}${input("quantity","Quantidade","number",true,'min="1" max="20" value="1"')}${input("notes","Observações","text",false)}<button>Registrar solicitação</button></form>${table(["Aluno","Item","Tamanho","Qtd.","Solicitado","Entregue","Devolvido","Situação","Ações"],rows)}`;
}

async function enrollmentSettingsPage() {
  const years=await request(`/api/v1/units/${currentUnit}/academic/years`);
  const params=new URLSearchParams(location.hash.split("?")[1]||""); const yearId=Number(params.get("year")||years[0]?.id||0);
  if(!yearId)return pageTitle("Configuração de matrículas")+'<p class="notice">Cadastre um ano letivo primeiro.</p>';
  const [settings,phases,required]=await Promise.all([request(`/api/v1/units/${currentUnit}/enrollment-settings/${yearId}`),request(`/api/v1/units/${currentUnit}/enrollment-settings/${yearId}/phases`),request(`/api/v1/units/${currentUnit}/required-documents`)]);
  const phaseRows=phases.map(item=>`<tr><td>${item.position}</td><td>${esc(item.name)}</td><td>${esc(item.phaseType)}</td><td>${item.required?"Sim":"Não"}</td><td>${item.active?"Ativa":"Inativa"}</td><td><button type="button" class="link-button danger" data-delete-phase="${item.id}">Excluir</button></td></tr>`).join("");
  const documentRows=required.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.appliesTo)}</td><td>${item.required?"Obrigatório":"Opcional"}</td><td>${item.active?"Ativo":"Inativo"}</td></tr>`).join("");
  return pageTitle("Configuração de matrículas")+`<form class="panel filter-panel" id="settings-year-filter"><label>Ano letivo<select name="year">${options(years,yearId)}</select></label><button>Abrir</button></form>
    <form class="stacked-form dashboard-block" id="enrollment-settings-form" data-year="${yearId}"><h2>Portal e processo</h2><div class="form-grid"><label class="check-field"><input name="portalEnabled" type="checkbox" ${checked(settings.portalEnabled)}> Portal de pré-matrícula aberto</label><label class="check-field"><input name="reenrollmentEnabled" type="checkbox" ${checked(settings.reenrollmentEnabled)}> Rematrícula online aberta</label><label class="check-field"><input name="financialStageRequired" type="checkbox" ${checked(settings.financialStageRequired)}> Exigir etapa financeira</label><label class="check-field"><input name="documentsRequiredBeforeApproval" type="checkbox" ${checked(settings.documentsRequiredBeforeApproval)}> Exigir documentos antes do deferimento</label></div>${textarea("instructions","Instruções",settings.instructions||"")}${textarea("terms","Termos",settings.terms||"")}<button>Salvar configurações</button></form>
    <section class="dashboard-block"><h2>Fases do processo</h2><form class="panel" id="phase-form" data-year="${yearId}">${input("name","Nome da fase")}<label>Tipo<select name="phaseType"><option>Cadastro</option><option>Documentos</option><option>Análise</option><option>Financeiro</option><option>Enturmação</option><option>Conclusão</option></select></label>${input("position","Ordem","number",true,'min="1" max="99"')}<label class="check-field"><input name="required" type="checkbox" checked> Obrigatória</label><input type="hidden" name="active" value="true"><button>Adicionar fase</button></form>${table(["Ordem","Fase","Tipo","Obrigatória","Situação","Ações"],phaseRows)}</section>
    <section class="dashboard-block"><h2>Documentos exigidos</h2><form class="panel" id="required-document-form">${input("name","Documento")}<label>Aplica-se a<select name="appliesTo"><option>Aluno</option><option>Responsável</option><option>Matrícula</option></select></label><label class="check-field"><input name="required" type="checkbox" checked> Obrigatório</label><input type="hidden" name="active" value="true">${input("notes","Observações","text",false)}<button>Adicionar documento</button></form>${table(["Documento","Aplicação","Exigência","Situação"],documentRows)}</section>`;
}

async function reenrollmentPortalPage() {
  const token=new URLSearchParams(location.hash.split("?")[1]||"").get("token");
  if(!token)return pageTitle("Rematrícula online")+'<p class="notice">Link de rematrícula inválido.</p>';
  const invitation=await request(`/api/v1/reenrollment/${encodeURIComponent(token)}`);
  const classes=await request(`/api/v1/units/${invitation.unit}/academic/classes`);
  const selected=invitation.destinationClass||"";
  return pageTitle("Rematrícula online")+`<section class="dashboard-block"><h2>${esc(invitation.studentName)}</h2><p>Responsável: ${esc(invitation.guardianName||"não informado")}</p><p>Validade: ${new Date(invitation.expiresAt).toLocaleString("pt-BR")}</p><form class="panel" id="reenrollment-accept-form" data-token="${esc(token)}"><label>Turma de destino<select name="destinationClass" required ${invitation.destinationClass?"disabled":""}>${options(classes,selected)}</select></label>${invitation.destinationClass?`<input type="hidden" name="destinationClass" value="${invitation.destinationClass}">`:""}<button>Confirmar rematrícula</button></form></section>`;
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
  const [enrollments,students,classes,unitClasses]=await Promise.all([
    request(`/api/v1/units/${currentUnit}/enrollments`),request(`/api/v1/units/${currentUnit}/students`),
    request(`/api/v1/units/${currentUnit}/academic/classes`),Promise.all(units.map(async unit=>({unit,classes:await request(`/api/v1/units/${unit.id}/academic/classes`)})))
  ]);
  const active=enrollments.filter(item=>item.status==="Ativa");
  const enrollmentOptions=options(active.map(item=>({...item,name:`${item.studentName} — ${item.yearName} / ${item.className}`})));
  const allDestinationClasses=unitClasses.flatMap(group=>group.classes.map(item=>({...item,name:`${group.unit.name} — ${item.yearName} / ${item.name}`,unit:group.unit.id})));
  const rows=enrollments.map(item=>`<tr><td>${esc(item.studentName)}</td><td>${esc(item.yearName)}</td><td>${esc(item.className)}</td><td>${esc(item.origin)}</td><td>${esc(item.financialStatus)}</td><td>${esc(item.documentStatus)}</td><td><span class="status status-${item.status.toLowerCase()}">${esc(item.status)}</span></td><td class="row-actions"><button type="button" class="link-button" data-edit-enrollment="${item.id}" data-class="${item.schoolClass}" data-origin="${esc(item.origin)}" data-status="${esc(item.status)}" data-financial="${esc(item.financialStatus)}" data-documents="${esc(item.documentStatus)}">Editar</button>${item.status==="Ativa"?`<button type="button" class="link-button danger" data-enrollment-status="${item.id}" data-status="Cancelada">Cancelar</button>`:""}${item.previous?`<button type="button" class="link-button danger" data-undo-reenrollment="${item.id}">Desfazer rematrícula</button>`:""}</td></tr>`).join("");
  return pageTitle("Matrículas")+`<div class="actions"><a class="button-secondary" href="${apiBase}/api/v1/units/${currentUnit}/enrollments/report.csv">Baixar relatório CSV</a></div>
    <form class="panel" id="enrollment-form"><label>Aluno<select name="student" required>${options(students)}</select></label><label>Turma<select name="schoolClass" required>${options(classes.map(item=>({...item,name:`${item.name} — ${item.available} vagas`})) )}</select></label>${input("origin","Origem da matrícula", "text", true, 'value="Matrícula presencial"')}<button>Registrar matrícula</button></form>
    ${table(["Aluno","Ano","Turma","Origem","Financeiro","Documentos","Situação","Ações"],rows)}
    <section class="dashboard-block"><h2>Operações de matrícula</h2>
      <form class="panel" id="class-transfer-form"><label>Matrícula ativa<select name="enrollment" required>${enrollmentOptions}</select></label><label>Nova turma<select name="destinationClass" required>${options(classes)}</select></label><button>Transferir turma</button></form>
      <form class="panel" id="reenrollment-form"><label>Matrícula atual<select name="enrollment" required>${enrollmentOptions}</select></label><label>Turma do novo ano<select name="destinationClass" required>${options(classes)}</select></label><button>Realizar rematrícula</button></form>
      <form class="panel" id="unit-transfer-form"><label>Matrícula ativa<select name="enrollment" required>${enrollmentOptions}</select></label><label>Unidade de destino<select name="destinationUnit" required>${options(units.filter(unit=>unit.id!==currentUnit))}</select></label><label>Turma de destino<select name="destinationClass" required>${options(allDestinationClasses.filter(item=>item.unit!==currentUnit))}</select></label><button>Transferir unidade</button></form>
      <form class="panel" id="invitation-form"><label>Matrícula<select name="enrollment" required>${enrollmentOptions}</select></label><label>Turma futura<select name="destinationClass">${options(classes)}</select></label><label>Canal<select name="channel"><option>Link</option><option>E-mail</option><option>WhatsApp</option></select></label>${input("validDays","Validade em dias","number",true,'min="1" max="120" value="30"')}<button>Gerar link de rematrícula</button></form>
    </section>`;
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
  const studentForm=$("#student-form"); if(studentForm)studentForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(studentForm));const id=studentForm.dataset.student;await request(`/api/v1/units/${currentUnit}/students${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:JSON.stringify(buildStudentPayload(raw))});toast("Ficha do aluno salva.");location.hash="alunos";await render();}catch(error){toast(error.message);}};
  const applicationForm=$("#application-form"); if(applicationForm)applicationForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(applicationForm));await request(`/api/v1/units/${currentUnit}/enrollment-applications`,{method:"POST",body:JSON.stringify({year:Number(raw.year),desiredClass:raw.desiredClass?Number(raw.desiredClass):null,kind:raw.kind,origin:raw.origin,student:buildStudentPayload(raw)})});toast("Inscrição recebida.");await render();}catch(error){toast(error.message);}};
  const documentForm=$("#document-form"); if(documentForm)documentForm.onsubmit=async event=>{event.preventDefault();try{const raw=new FormData(documentForm);const student=Number(documentForm.dataset.student);const multipart=new FormData();multipart.append("data",new Blob([JSON.stringify({documentType:raw.get("documentType"),displayName:raw.get("displayName"),status:raw.get("status"),returnedOn:null,notes:raw.get("notes")||"",enrollment:null})],{type:"application/json"}));multipart.append("file",raw.get("file"));await request(`/api/v1/units/${currentUnit}/students/${student}/documents`,{method:"POST",body:multipart});toast("Documento salvo.");await render();}catch(error){toast(error.message);}};
  const uniformForm=$("#uniform-form"); if(uniformForm)uniformForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(uniformForm));await request(`/api/v1/units/${currentUnit}/students/${Number(raw.student)}/uniforms`,{method:"POST",body:JSON.stringify({item:raw.item,size:raw.size,quantity:Number(raw.quantity),enrollment:null,notes:raw.notes||""})});toast("Solicitação de uniforme registrada.");await render();}catch(error){toast(error.message);}};
  const settingsForm=$("#enrollment-settings-form"); if(settingsForm)settingsForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(settingsForm));await request(`/api/v1/units/${currentUnit}/enrollment-settings/${settingsForm.dataset.year}`,{method:"PUT",body:JSON.stringify({portalEnabled:raw.portalEnabled==="on",reenrollmentEnabled:raw.reenrollmentEnabled==="on",financialStageRequired:raw.financialStageRequired==="on",documentsRequiredBeforeApproval:raw.documentsRequiredBeforeApproval==="on",instructions:raw.instructions||"",terms:raw.terms||""})});toast("Configurações salvas.");await render();}catch(error){toast(error.message);}};
  const featureFilter=$("#feature-filter-form"); if(featureFilter)featureFilter.onsubmit=event=>{event.preventDefault();const form=new FormData(featureFilter);location.hash=`funcoes?area=${encodeURIComponent(form.get("area")||"")}&q=${encodeURIComponent(form.get("q")||"")}`;};
  const featureOperationForm=$("#feature-operation-form"); if(featureOperationForm)featureOperationForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(featureOperationForm));const data={};Object.entries(raw).filter(([key])=>key.startsWith("field_")).forEach(([key,val])=>data[key.slice(6)]=val);await request(`/api/v1/units/${currentUnit}/features/${featureOperationForm.dataset.code}/records`,{method:"POST",body:JSON.stringify({title:raw.title,priority:raw.priority,person:raw.person?Number(raw.person):null,enrollment:raw.enrollment?Number(raw.enrollment):null,schoolClass:raw.schoolClass?Number(raw.schoolClass):null,amount:Number(raw.amount||0),dueOn:raw.dueOn||null,data})});toast("Registro operacional salvo.");await render();}catch(error){toast(error.message);}};
  submitJson("#phase-form",`/api/v1/units/${currentUnit}/enrollment-settings/${$("#phase-form")?.dataset.year}/phases`,value=>({...value,position:Number(value.position),required:value.required==="on",active:value.active==="true"}));
  submitJson("#required-document-form",`/api/v1/units/${currentUnit}/required-documents`,value=>({...value,required:value.required==="on",active:value.active==="true"}));
  const operationForm=async(form,path,payload)=>{if(!form)return;form.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(form));await request(path(raw),{method:"POST",body:JSON.stringify(payload(raw))});toast("Operação concluída.");await render();}catch(error){toast(error.message);}};};
  operationForm($("#class-transfer-form"),raw=>`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/class-transfer`,raw=>({destinationClass:Number(raw.destinationClass)}));
  operationForm($("#reenrollment-form"),raw=>`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/reenrollment`,raw=>({destinationClass:Number(raw.destinationClass)}));
  operationForm($("#unit-transfer-form"),raw=>`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/unit-transfer`,raw=>({destinationUnit:Number(raw.destinationUnit),destinationClass:Number(raw.destinationClass)}));
  const invitationForm=$("#invitation-form"); if(invitationForm)invitationForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(invitationForm));const invitation=await request(`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/reenrollment-invitations`,{method:"POST",body:JSON.stringify({guardian:null,channel:raw.channel,destinationClass:raw.destinationClass?Number(raw.destinationClass):null,validDays:Number(raw.validDays)})});const link=`${location.origin}${location.pathname}#rematricula?token=${invitation.token}`;await request(`/api/v1/units/${currentUnit}/reenrollment-invitations/${invitation.id}/sent`,{method:"POST",body:"{}"});if(navigator.clipboard)await navigator.clipboard.writeText(link);prompt("Link de rematrícula (copiado quando permitido):",link);toast("Link de rematrícula gerado e registrado como enviado.");await render();}catch(error){toast(error.message);}};
  operationForm($("#reenrollment-accept-form"),raw=>`/api/v1/reenrollment/${$("#reenrollment-accept-form").dataset.token}/accept`,raw=>({destinationClass:Number(raw.destinationClass)}));
  const routeForm=(selector,target)=>{const form=$(selector);if(form)form.onsubmit=event=>{event.preventDefault();location.hash=target(new FormData(form));};};
  routeForm("#diary-filter",form=>`diario?class=${form.get("class")}&subject=${form.get("subject")}&period=${form.get("period")}`);
  routeForm("#results-filter",form=>`resultados?class=${form.get("class")}`);
  routeForm("#student-document-filter",form=>`documentos-aluno?student=${form.get("student")}`);
  routeForm("#settings-year-filter",form=>`config-matriculas?year=${form.get("year")}`);
  const marksForm=$("#marks-form"); if(marksForm)marksForm.onsubmit=async event=>{event.preventDefault();const form=new FormData(marksForm);const marks=[...marksForm.querySelectorAll('[name^="grade_"]')].map(input=>{const id=input.name.split("_")[1];return{enrollment:Number(id),grade:Number(form.get(`grade_${id}`)),lessons:Number(form.get(`lessons_${id}`)),absences:Number(form.get(`absences_${id}`))};});try{await request(`/api/v1/units/${currentUnit}/classes/${marksForm.dataset.class}/diary`,{method:"PUT",body:JSON.stringify({subject:Number(marksForm.dataset.subject),period:Number(marksForm.dataset.period),marks})});toast("Diário salvo.");await render();}catch(error){toast(error.message);}};
  const connection=$("#connection-form"); if(connection)connection.onsubmit=event=>{event.preventDefault();apiBase=new FormData(connection).get("url").replace(/\/$/,"");localStorage.setItem("asu-api-url",apiBase);location.hash="inicio";render();};
  document.querySelectorAll("[data-return-loan]").forEach(button=>button.onclick=async()=>{try{await request(`/api/v1/units/${currentUnit}/library/loans/${button.dataset.returnLoan}/return`,{method:"POST"});toast("Devolução registrada.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-application-status]").forEach(button=>button.onclick=async()=>{try{const notes=prompt("Observação da análise:","")||"";await request(`/api/v1/units/${currentUnit}/enrollment-applications/${button.dataset.applicationStatus}/status`,{method:"PUT",body:JSON.stringify({status:button.dataset.status,reviewNotes:notes})});toast("Inscrição atualizada.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-convert-application]").forEach(button=>button.onclick=async()=>{try{const schoolClass=Number(prompt("Informe o ID da turma para efetivar a matrícula:",button.dataset.class||""));if(!schoolClass)return;await request(`/api/v1/units/${currentUnit}/enrollment-applications/${button.dataset.convertApplication}/convert`,{method:"POST",body:JSON.stringify({schoolClass,origin:"Matrícula online"})});toast("Inscrição convertida em matrícula.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-uniform-status]").forEach(button=>button.onclick=async()=>{try{const condition=button.dataset.status==="Devolvido"?(prompt("Condição na devolução:","Bom estado")||""):"";await request(`/api/v1/units/${currentUnit}/uniforms/${button.dataset.uniformStatus}/status`,{method:"PUT",body:JSON.stringify({status:button.dataset.status,conditionOnReturn:condition,notes:""})});toast("Movimentação de uniforme registrada.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-edit-document]").forEach(button=>button.onclick=async()=>{try{const displayName=prompt("Nome do documento:",button.dataset.name);if(!displayName)return;const status=prompt("Situação (Pendente, Entregue, Validado, Devolvido, Rejeitado ou Arquivado):",button.dataset.status)||button.dataset.status;const student=Number($("#document-form")?.dataset.student);await request(`/api/v1/units/${currentUnit}/students/${student}/documents/${button.dataset.editDocument}`,{method:"PUT",body:JSON.stringify({documentType:button.dataset.type,displayName,status,returnedOn:status==="Devolvido"?new Date().toISOString().slice(0,10):null,notes:"",enrollment:null})});toast("Documento alterado.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-replace-document]").forEach(button=>button.onclick=()=>{const picker=document.createElement("input");picker.type="file";picker.accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx";picker.onchange=async()=>{if(!picker.files[0])return;try{const student=Number($("#document-form")?.dataset.student);const multipart=new FormData();multipart.append("file",picker.files[0]);await request(`/api/v1/units/${currentUnit}/students/${student}/documents/${button.dataset.replaceDocument}/file`,{method:"PUT",body:multipart});toast("Arquivo substituído e versão incrementada.");await render();}catch(error){toast(error.message);}};picker.click();});
  document.querySelectorAll("[data-edit-enrollment]").forEach(button=>button.onclick=async()=>{try{const origin=prompt("Origem da matrícula:",button.dataset.origin);if(origin===null)return;const status=prompt("Situação:",button.dataset.status)||button.dataset.status;const financialStatus=prompt("Situação financeira:",button.dataset.financial)||button.dataset.financial;const documentStatus=prompt("Situação documental:",button.dataset.documents)||button.dataset.documents;await request(`/api/v1/units/${currentUnit}/enrollments/${button.dataset.editEnrollment}`,{method:"PUT",body:JSON.stringify({schoolClass:Number(button.dataset.class),origin,status,notes:"",financialStatus,documentStatus})});toast("Matrícula alterada.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-enrollment-status]").forEach(button=>button.onclick=async()=>{if(!confirm("Confirmar alteração da situação da matrícula?"))return;try{await request(`/api/v1/units/${currentUnit}/enrollments/${button.dataset.enrollmentStatus}/status`,{method:"PATCH",body:JSON.stringify({status:button.dataset.status})});toast("Situação alterada.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-undo-reenrollment]").forEach(button=>button.onclick=async()=>{if(!confirm("Desfazer esta rematrícula preservando o histórico?"))return;try{await request(`/api/v1/units/${currentUnit}/enrollments/${button.dataset.undoReenrollment}/undo-reenrollment`,{method:"POST",body:"{}"});toast("Rematrícula desfeita.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-delete-phase]").forEach(button=>button.onclick=async()=>{if(!confirm("Excluir esta fase?"))return;try{await request(`/api/v1/units/${currentUnit}/enrollment-settings/${$("#phase-form").dataset.year}/phases/${button.dataset.deletePhase}`,{method:"DELETE"});toast("Fase excluída.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-operation-transition]").forEach(button=>button.onclick=async()=>{try{await request(`/api/v1/units/${currentUnit}/feature-records/${button.dataset.operationTransition}/transition`,{method:"POST",body:JSON.stringify({status:button.dataset.status,description:"Atualização realizada pelo painel",details:{}})});toast("Situação atualizada.");await render();}catch(error){toast(error.message);}});
  document.querySelectorAll("[data-operation-attachment]").forEach(button=>button.onclick=()=>{const picker=document.createElement("input");picker.type="file";picker.onchange=async()=>{if(!picker.files[0])return;try{const multipart=new FormData();multipart.append("displayName",picker.files[0].name);multipart.append("file",picker.files[0]);await request(`/api/v1/units/${currentUnit}/feature-records/${button.dataset.operationAttachment}/attachments`,{method:"POST",body:multipart});toast("Arquivo anexado ao histórico.");}catch(error){toast(error.message);}};picker.click();});
}

async function render() {
  const route=(location.hash.slice(1)||"inicio").split("?")[0]; renderNav(route);
  const renderers={inicio:dashboard,unidades:unitsPage,pessoas:peoplePage,funcoes:featuresPage,operacao:featureOperationPage,indicadores:indicatorsPage,alunos:studentsPage,prematriculas:applicationsPage,matriculas:enrollmentsPage,"documentos-aluno":studentDocumentsPage,uniformes:uniformsPage,"config-matriculas":enrollmentSettingsPage,rematricula:reenrollmentPortalPage,anos:yearsPage,turmas:classesPage,disciplinas:subjectsPage,diario:diaryPage,resultados:resultsPage,acervo:booksPage,exemplares:copiesPage,emprestimos:loansPage,materiais:materialsPage,almoxarifado:stockPage,conexao:connectionPage};
  try {
    if(route!=="conexao"){await loadUnits();}
    $("#app").innerHTML=await (renderers[route]||dashboard)(); await bind(route);
  } catch(error) {
    $("#app").innerHTML=pageTitle("Servidor indisponível")+`<p class="notice">${esc(error.message)}</p><p><a class="button-secondary" href="#conexao">Configurar conexão</a></p>`;
  }
}

$("#unit-picker").onchange=event=>{currentUnit=Number(event.target.value);localStorage.setItem("asu-unit",currentUnit);render();};
window.addEventListener("hashchange",render);
const updateClock=()=>{const clock=$("#system-clock");if(clock)clock.textContent=new Date().toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});};
updateClock();setInterval(updateClock,30000);
render();
