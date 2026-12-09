Warning: truncated output (original token count: 131212)
Total output lines: 5302

"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value = "") => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const githubPages = location.hostname.endsWith("github.io");
const configuredApi = (document.querySelector('meta[name="asu-api-url"]')?.content || "").trim();
const storedApi = (localStorage.getItem("asu-api-url") || "").trim();
let apiBase = (githubPages ? (configuredApi || storedApi) : location.origin).replace(/\/$/, "");
const previewMode = githubPages && !apiBase;
const previewApi = previewMode ? window.createPreviewApi() : null;
let units = [];
let unitsLoadedAt = 0;
const responseCache = new Map();
const inflightRequests = new Map();
let refreshPromise = null;
let pendingFormView = null;
let pendingFormTimer = null;
let applicationStudentResults = [];
let applicationSelectedStudent = null;
let applicationSearchTimer = null;
let applicationLookupToken = 0;
let lastFormView = null;
let currentUnit = Number(localStorage.getItem("asu-unit") || 1);
let auth = null;
let authLoading = true;
let loginChallenge = null;
const LOGIN_CHALLENGE_KEY = "asu-login-challenge";
const DEFAULT_OTP_MS = 60 * 60 * 1000;
let verifyCountdownTimer = null;
let notificationTickerSignature = "";
let activeNotifications = [];
let notificationCloseTimer = null;
let renderVersion = 0;
let activeUrl = `${location.pathname}${location.search}${location.hash}`;
const dirtyForms = new Set();
const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
const mobileMedia = window.matchMedia("(max-width: 960px)");
const appRoutes = new Set("inicio entrar verificar solicitar-acesso unidades pessoas alunos prematriculas matriculas status historico-unidade documentos-aluno uniformes config-matriculas rematricula anos turmas disciplinas calendario aulas revisao registros eventos galeria diario resultados materiais almoxarifado conexao manutencao perfil usuarios convites solicitacoes perfis permissoes auditoria".split(" "));
const resolveRoute = (source = location) => {
  const hash = String(source.hash || "").replace(/^#/, "");
  const hashRoute = hash && !hash.startsWith("access_token=") && !hash.startsWith("error=") && /^[a-z][a-z0-9-]*(?:\?|$)/i.test(hash);
  const pathParts = (hashRoute ? hash.split("?")[0] : source.pathname).split("/").filter(Boolean).map(part => decodeURIComponent(part));
  let route = hashRoute ? pathParts[0] : (pathParts[0] || "inicio");
  if(route==="conexao")route="status";
  const nested = hashRoute ? [] : pathParts.slice(1);
  const query = new URLSearchParams(hashRoute ? hash.split("?").slice(1).join("?") : source.search);
  const stockTabs = new Set(["materiais", "movimentos", "solicitacoes", "estoque"]);
  if (route === "almoxarifado" && stockTabs.has(nested[0]) && !query.has("tab")) query.set("tab", nested[0]);
  const dynamicParams = { alunos:["student"], pessoas:["person"], "documentos-aluno":["student"], matriculas:["student"], uniformes:["student"], turmas:["class"], aulas:["plan"], resultados:["class","subject"], diario:["class","subject"], usuarios:["tab"], calendario:["tab"] }[route] || [];
  dynamicParams.forEach((name,index)=>{if(nested[index]&&!query.has(name))query.set(name,nested[index]);});
  return { route, query, nested, hashRoute, recognized: appRoutes.has(route) };
};
const params = () => resolveRoute().query;
const routePath = (route, query = new URLSearchParams(), nested = []) => {
  const parts = [route, ...nested].filter(Boolean);
  if (route === "almoxarifado" && query.has("tab")) {
    const tab = query.get("tab");
    if (["materiais", "movimentos", "solicitacoes", "estoque"].includes(tab) && !parts.includes(tab)) parts.push(tab);
    query.delete("tab");
  }
  const search = query.toString();
  return `/${parts.map(encodeURIComponent).join("/")}${search ? `?${search}` : ""}`;
};
const currentUrl = () => `${location.pathname}${location.search}${location.hash}`;
const canonicalizeRouteUrl = () => {
  const state = resolveRoute();
  if ((!state.hashRoute && location.pathname!=="/conexao") || !state.recognized) return;
  const next = routePath(state.route, state.query, state.nested);
  history.replaceState(null, "", next);
  activeUrl = next;
};
const navigateRoute = (route, query = new URLSearchParams(), nested = [], { replace = false } = {}) => {
  const next = routePath(route, new URLSearchParams(query), nested);
  if (currentUrl() === next) return;
  history[replace ? "replaceState" : "pushState"](null, "", next);
  activeUrl = next;
  render();
};

let routedDialog = null;
const modalTriggers = {
  "novo-ano":"[data-open-year]",
  "nova-turma":"[data-open-class]",
  "nova-materia":"[data-open-subject-dialog]",
  "novo-calendario":"[data-open-calendar]",
  "novo-horario":"[data-open-schedule]",
  "novo-evento":"[data-open-event]",
  "nova-midia":"[data-open-gallery]",
  "nova-inscricao":"[data-new-application]",
  "novo-convite":"[data-open-invite]",
  "nova-solicitacao":"[data-open-uniform]",
  "novo-material":"[data-open-item]",
  "nova-movimentacao":"[data-open-stock-movement]",
  "novo-documento":"[data-open-document]",
  "nova-fase":"[data-open-phase-modal]",
  "novo-documento-obrigatorio":"[data-open-required-document]",
  "vincular-responsavel":"[data-open-student-guardian]",
  "novo-registro":"[data-open-record]",
  "novo-lancamento-historico":"[data-open-history-bulk]",
};
const editModalTriggers = {
  papel:"data-change-role",
  academico:"data-edit-academic",
  calendario:"data-edit-calendar",
  horario:"data-edit-schedule",
  evento:"data-edit-event",
  midia:"data-edit-gallery",
  movimentacao:"data-edit-movement",
  registro:"data-edit-record",
  convite:"data-edit-invitation",
  permissoes:"data-user-permissions",
  uniforme:"data-uniform-swap",
  devolucao:"data-uniform-status",
  documento:"data-document-swap",
};

function clearDialogRoute(dialog) {
  if(routedDialog?.dialog!==dialog)return;
  const {key,url}=routedDialog;
  routedDialog=null;
  if(currentUrl()!==url)return;
  const state=resolveRoute();
  state.query.delete(key);
  const baseUrl=routePath(state.route,state.query,state.nested);
  history.replaceState(null,"",baseUrl);
  if(pendingFormView?.url===url)pendingFormView.url=baseUrl;
  if(lastFormView?.url===url)lastFormView.url=baseUrl;
  activeUrl=currentUrl();
}

function showRoutedDialog(dialog,key,value) {
  const state=resolveRoute();
  state.query.set(key,value);
  const url=routePath(state.route,state.query,state.nested);
  if(currentUrl()!==url)history.pushState(null,"",url);
  activeUrl=url;
  routedDialog={dialog,key,url};
  dialog.addEventListener("close",()=>clearDialogRoute(dialog),{once:true});
  dialog.showModal();
}
const personLabel = person => `${person.name}${person.birth ? ` · ${formatDate(person.birth)}` : ""}`;
const ageFromBirth = birth => {
  if(!birth)return null;
  const born=new Date(`${String(birth).slice(0,10)}T00:00:00`);
  if(Number.isNaN(born.getTime()))return null;
  const today=new Date();
  let age=today.getFullYear()-born.getFullYear();
  const month=today.getMonth()-born.getMonth();
  if(month<0||(month===0&&today.getDate()<born.getDate()))age-=1;
  return age>=0?age:null;
};
const personOptions = (people, selected) => options(people.map(person => ({...person, name:personLabel(person)})), selected);
const normalizeName = value => String(value||"").trim().toLocaleLowerCase("pt-BR");
const parseVariations = value => [...new Set(String(value||"").split(/\r?\n|,/).map(item=>item.trim()).filter(Boolean))].slice(0,50);
const bindVariationFields = scope => scope.querySelectorAll("[data-variations-toggle]").forEach(toggle=>{
  const field=toggle.closest("form")?.querySelector("[data-variations-field]");
  if(!field)return;
  const update=()=>{field.hidden=!toggle.checked;if(!toggle.checked){field.querySelectorAll('input[type="hidden"],textarea').forEach(control=>control.value="");field.querySelector(".tag-list")?.replaceChildren();const entry=field.querySelector(".tag-entry-input");if(entry)entry.value="";}};
  toggle.onchange=update;update();
});
const comboOptions = combo => [...(combo?.querySelectorAll("[data-combo-value]") || [])];
const comboVisibleOptions = combo => comboOptions(combo).filter(option => !option.hidden);
function enhanceDatalists(root = document) {
  const inputs = root.matches?.('input[list]') ? [root] : [...(root.querySelectorAll?.('input[list]') || [])];
  for (const input of inputs) {
    const datalist = document.getElementById(input.getAttribute("list"));
    if (!datalist || input.dataset.systemListEnhanced === "true") continue;
    input.dataset.systemListEnhanced = "true";
    input.dataset.systemListId = datalist.id;
    input.removeAttribute("list");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    const oldPicker = input.closest(".picker-with-list");
    oldPicker?.querySelector("select[data-uniform-pick]")?.remove();
    oldPicker?.classList.add("has-system-list");
    const picker = document.createElement("div");
    picker.className = "system-list-picker";
    const menu = document.createElement("div");
    menu.className = "system-list-menu";
    menu.hidden = true;
    menu.id = `system-list-${Math.random().toString(36).slice(2, 10)}`;
    menu.setAttribute("role", "listbox");
    const toggle = document.createElement("button");
    toggle.className = "system-list-toggle";
    toggle.type = "button";
    toggle.setAttribute("aria-label", "Mostrar opções");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", menu.id);
    toggle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    input.setAttribute("aria-controls", menu.id);
    input.before(picker);
    picker.append(input, toggle, menu);
    const close = () => {
      menu.hidden = true;
      input.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-expanded", "false");
    };
    const refresh = (filter = true) => {
      const term = filter ? input.value.trim().toLocaleLowerCase("pt-BR") : "";
      const entries = [...datalist.querySelectorAll("option")]
        .map(option => ({ value: option.value, label: option.label || option.textContent.trim() || option.value, id: option.dataset.id }))
        .filter((entry, index, all) => entry.value && all.findIndex(candidate => candidate.value === entry.value) === index)
        .filter(entry => !term || entry.value.toLocaleLowerCase("pt-BR").includes(term) || entry.label.toLocaleLowerCase("pt-BR").includes(term));
      menu.replaceChildren();
      if (!entries.length) {
        const empty = document.createElement("div");
        empty.className = "system-list-empty";
        empty.textContent = "Nenhuma opção encontrada";
        menu.append(empty);
        return;
      }
      for (const entry of entries) {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "system-list-option";
        option.setAttribute("role", "option");
        option.textContent = entry.label;
        option.dataset.value = entry.value;
        if (entry.id) option.dataset.id = entry.id;
        option.addEventListener("mousedown", event => event.preventDefault());
        option.addEventListener("click", () => {
          input.value = entry.value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          close();
          input.focus({ preventScroll: true });
        });
        menu.append(option);
      }
    };
    const open = (filter = true) => {
      refresh(filter);
      menu.hidden = false;
      input.setAttribute("aria-expanded", "true");
      toggle.setAttribute("aria-expanded", "true");
    };
    input.addEventListener("focus", close);
    input.addEventListener("input", () => open(true));
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") { close(); return; }
      if (event.key === "Enter" && !menu.hidden) {
        const active = menu.querySelector("[role=option]:focus") || menu.querySelector("[role=option]");
        if (active) { event.preventDefault(); active.click(); }
        return;
      }
      if (event.key === "ArrowDown" && menu.hidden) { event.preventDefault(); open(true); return; }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const options = [...menu.querySelectorAll("[role=option]")];
        if (!options.length) return;
        event.preventDefault();
        const active = options.indexOf(document.activeElement);
        options[Math.max(0, Math.min(options.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)))].focus();
      }
    });
    toggle.addEventListener("click", () => {
      if (!menu.hidden) { close(); return; }
      input.focus({ preventScroll: true });
      open(false);
    });
    menu.addEventListener("keydown", event => {
      if (event.key === "Escape") { event.preventDefault(); close(); input.focus({ preventScroll: true }); }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const options = [...menu.querySelectorAll("[role=option]")];
        if (!options.length) return;
        event.preventDefault();
        const active = options.indexOf(document.activeElement);
        options[Math.max(0, Math.min(options.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)))].focus();
      }
    });
    picker.addEventListener("focusout", event => { if (!picker.contains(event.relatedTarget)) close(); });
    picker._refreshSystemList = refresh;
    refresh(true);
  }
}
enhanceDatalists(document);
const modalListObserver = new MutationObserver(records => {
  for (const record of records) {
    for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) enhanceDatalists(node);
    const datalist = record.target.nodeType === Node.ELEMENT_NODE
      ? (record.target.matches("datalist") ? record.target : record.target.closest("datalist"))
      : null;
    if (datalist) document.querySelectorAll(".system-list-picker").forEach(picker => {
      if (picker.querySelector("input")?.dataset.systemListId === datalist.id) picker._refreshSystemList?.(true);
    });
  }
});
modalListObserver.observe(document.body, { childList: true, subtree: true });
const setComboActive = (combo, index) => {
  const options = comboVisibleOptions(combo);
  options.forEach(option => option.classList.remove("is-active"));
  const active = options[index];
  if (active) {
    active.classList.add("is-active");
    combo.dataset.comboActive = String(options.indexOf(active));
    active.scrollIntoView({ block: "nearest" });
  } else {
    delete combo.dataset.comboActive;
  }
};
const openCombo = (combo, filter = false) => {
  const menu = combo?.querySelector("[data-combo-menu]");
  if (!menu) return;
  document.querySelectorAll("[data-combo-menu]").forEach(item => { if (item !== menu) item.hidden = true; });
  if (filter) {
    const input = combo.querySelector("[data-evaluation-text]");
    const values = String(input?.value || "").split(",").map(item => item.trim());
    const term = (values.at(-1) || "").toLocaleLowerCase("pt-BR");
    for (const option of comboOptions(combo)) {
      option.hidden = Boolean(term && !String(option.dataset.comboValue || "").toLocaleLowerCase("pt-BR").includes(term));
    }
    if (term && comboOptions(combo).some(option => String(option.dataset.comboValue || "").toLocaleLowerCase("pt-BR") === term)) {
      menu.hidden = true;
      combo.querySelector("[data-combo-toggle]")?.setAttribute("aria-expanded", "false");
      return;
    }
  } else {
    comboOptions(combo).forEach(option => { option.hidden = false; });
  }
  menu.hidden = false;
  combo.querySelector("[data-combo-toggle]")?.setAttribute("aria-expanded", "true");
  setComboActive(combo, 0);
};
const selectComboValue = (combo, option) => {
  const input = combo?.querySelector("input");
  if (!input || !option) return;
  const value = option.dataset.comboValue || "";
  const values = input.value.split(",").map(item => item.trim());
  const last = values.at(-1) || "";
  const known = comboOptions(combo).some(item => String(item.dataset.comboValue || "").toLocaleLowerCase("pt-BR") === last.toLocaleLowerCase("pt-BR"));
  if (last && !known) values[values.length - 1] = value;
  else {
    const index = values.findIndex(item => item.toLocaleLowerCase("pt-BR") === value.toLocaleLowerCase("pt-BR"));
    if (index >= 0) values.splice(index, 1); else values.push(value);
  }
  input.value = values.filter(Boolean).join(", ");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  openCombo(combo, true);
  input.focus({ preventScroll: true });
};
document.addEventListener("click", event => {
  const toggle = event.target.closest("[data-combo-toggle]");
  const option = event.target.closest("[data-combo-value]");
  const field = event.target.closest("[data-combo-field]");
  if (toggle) {
    event.preventDefault();
    const combo = toggle.closest("[data-combo-field]");
    const menu = combo?.querySelector("[data-combo-menu]");
    if (menu) {
      const open = menu.hidden;
      if (open) openCombo(combo);
      else {
        menu.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
      }
    }
    return;
  }
  if (option) {
    event.preventDefault();
    selectComboValue(option.closest("[data-combo-field]"), option);
    return;
  }
  if (!field) document.querySelectorAll("[data-combo-menu]").forEach(menu => { menu.hidden = true; });
  else if (event.target.closest("[data-evaluation-text]")) openCombo(field);
});
document.addEventListener("input", event => {
  const input = event.target.closest("[data-evaluation-text]");
  if (!input) return;
  const combo = input.closest("[data-combo-field]");
  if (combo) openCombo(combo, true);
});
document.addEventListener("keydown", event => {
  const input = event.target.closest("[data-evaluation-text]");
  if (!input) return;
  const combo = input.closest("[data-combo-field]");
  if (!combo) return;
  const menu = combo.querySelector("[data-combo-menu]");
  if (event.key === "Escape") {
    if (menu) menu.hidden = true;
    combo.querySelector("[data-combo-toggle]")?.setAttribute("aria-expanded", "false");
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!menu || menu.hidden) openCombo(combo, true);
    const options = comboVisibleOptions(combo);
    if (!options.length) return;
    const current = Number(combo.dataset.comboActive ?? -1);
    const next = event.key === "ArrowDown" ? (current + 1) % options.length : (current - 1 + options.length) % options.length;
    setComboActive(combo, next);
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    if (!menu || menu.hidden) openCombo(combo, true);
    const options = comboVisibleOptions(combo);
    if (!options.length) return;
    const active = Number(combo.dataset.comboActive ?? 0);
    selectComboValue(combo, options[active] || options[0]);
  }
});
document.addEventListener("click", event => {
  const button = event.target.closest(".modal-cancel");
  if (button) button.closest("dialog")?.close();
});
let deferredRender = false;
document.addEventListener("close", event => {
  if (!(event.target instanceof HTMLDialogElement)) return;
  setTimeout(() => {
    if (!document.querySelector("dialog[open]") && deferredRender) {
      deferredRender = false;
      render();
    }
  }, 0);
}, true);
const formatDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date.split("-").reverse().join("/") : (date || "—");
let lastPrintSettings = null;
let lastPrintRoute = null;
let openedAttentionReportKey = "";
const printFilterText = () => {
  const query=params().toString();
  return [...new URLSearchParams(query)].filter(([key])=>!["new","edit","person"].includes(key)).map(([key,value])=>`${key}=${value}`).join(", ");
};
function updatePrintMeta(settings=lastPrintSettings||{}) {
  const meta=document.querySelector("#print-meta");
  if(!meta)return;
  const footer=document.querySelector("#print-footer");
  const title=String(settings.title||currentDocumentTitle()).trim();
  const issuedAt=settings.issuedAt instanceof Date?settings.issuedAt:new Date();
  const date=issuedAt.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const time=issuedAt.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const issued=`${date} às ${time}`;
  const total=settings.recordCount??printRecordCount();
  meta.innerHTML=`<div class="print-meta-brand">NOW — Gestão de Projetos Sociais</div><div class="print-meta-title">${esc(title)}</div><div class="print-meta-date">${esc(date)} · ${time}</div>`;
  if(footer)footer.innerHTML=`<span class="print-footer-total">Total de registros: ${total}</span><span class="print-footer-user">Usuário: ${esc(auth?.name||"—")}</span><span class="print-footer-page">Página <i></i></span><span class="print-footer-issue">Emitido em ${esc(issued)}</span>`;
}
function printRecordCount() {
  const tables=[...document.querySelectorAll("#app table tbody")];
  if(tables.length)return tables.reduce((total,body)=>total+[...body.querySelectorAll("tr")].filter(row=>row.querySelector("td")&&!row.querySelector("td[colspan]")&&!row.classList.contains("empty-row")).length,0);
  return 1;
}
function applyPrintSettings(settings) {
  lastPrintSettings=settings;
  let style=document.querySelector("#print-style");
  if(!style){style=document.createElement("style");style.id="print-style";document.head.append(style);}
  const accent="#2563eb";
  const orientation=settings.orientation==="landscape"?"landscape":"portrait";
  const fontSize=Number(settings.fontSize)||12;
  const margin=Number(settings.margin)||12;
  const rules=[`@page { size: A4 ${orientation}; margin: ${margin}mm ${margin}mm ${Math.max(margin,22)}mm; }`];
  if(settings.columnCount){
    const visible=new Set((settings.columns||[]).map(Number));
    for(let index=0;index<settings.columnCount;index+=1)if(!visible.has(index))rules.push(`@media print { #app table[data-print-target] th:nth-child(${index+1}), #app table[data-print-target] td:nth-child(${index+1}) { display: none !important; } }`);
  }
  rules.push(`@media print { body { font-size: ${fontSize}px; } :root { --accent: ${accent}; --accent-soft: color-mix(in srgb, ${accent} 14%, white); } }`);
  style.textContent=rules.join("\n");
  updatePrintMeta(settings);
}
function openPrintDialog(defaults={}) {
  if(document.querySelector(".print-dialog[open]"))return;
  const tables=[...document.querySelectorAll("#app table")];
  const table=tables.length===1?tables[0]:null;
  const headers=table?[...table.querySelectorAll("thead th")].map(header=>header.textContent.trim()):[];
  const tableSignature=headers.join("\u241f");
  document.querySelectorAll("#app table[data-print-target]").forEach(item=>item.removeAttribute("data-print-target"));
  const canChooseColumns=Boolean(table&&headers.length&&defaults.columns!==false);
  const rows=table?[...table.querySelectorAll("tbody tr")].filter(row=>row.querySelector("td")&&!row.querySelector("td[colspan]")&&!row.classList.contains("empty-row")):[];
  const current=lastPrintSettings||{};
  const checkedColumns=new Set(current.tableSignature===tableSignature?current.columns||[]:headers.map((_,index)=>index).filter(index=>headers[index].toUpperCase()!=="AÇÕES"));
  const title=defaults.title||currentDocumentTitle();
  const printIssuedAt=new Date();
  const printDate=printIssuedAt.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const printTime=printIssuedAt.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const recordCount=canChooseColumns?rows.length:defaults.plan?1:printRecordCount();
  const orientation=defaults.orientation||current.orientation||"portrait";
  const plan=defaults.plan;
  const planPreview=plan?`<dl class="print-sheet-plan">${[
    ["Turma",plan.className],["Matéria",plan.subjectName],["Educador",plan.teacherName],
    ["Data da aula",plan.scheduledOn?formatDate(plan.scheduledOn):""],["Objetivo",plan.objective],
    ["Habilidades",plan.bnccSkills?.join(" · ")],["Metodologia",plan.methodology],["Atividades",plan.activities]
  ].filter(([,value])=>value).map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>`:"";
  const printStyle=current.style==="mono"?"mono":"accent";
  const printAccent=style=>style==="mono"?"#3f3f46":"#2563eb";
  const columns=canChooseColumns?`<fieldset class="print-fieldset print-columns"><legend>Colunas incluídas</legend><div class="print-option-list print-column-list">${headers.map((header,index)=>`<label class="print-option"><input type="checkbox" name="columns" value="${index}" ${checkedColumns.has(index)?"checked":""}><span>${esc(header)}</span></label>`).join("")}</div></fieldset>`:"";
  const sampleRows=table&&headers.length?`<div class="print-sheet-row print-sheet-row-head" style="--preview-columns:${Math.max(1,checkedColumns.size)}">${headers.map((header,index)=>`<span ${checkedColumns.has(index)?"":"hidden"}>${esc(header)}</span>`).join("")}</div>${rows.slice(0,1).map(row=>`<div class="print-sheet-row" style="--preview-columns:${Math.max(1,checkedColumns.size)}">${headers.map((_,index)=>`<span ${checkedColumns.has(index)?"":"hidden"}>${esc(row.cells[index]?.textContent?.trim()||"—")}</span>`).join("")}</div>`).join("")}`:"";
  const summary=canChooseColumns?`${rows.length} ${rows.length===1?"linha":"linhas"} · ${checkedColumns.size} ${checkedColumns.size===1?"coluna":"colunas"}`:"";
  const dialog=document.createElement("dialog");
  dialog.className=plan?"print-dialog print-dialog--plan":"print-dialog";
  dialog.setAttribute("aria-labelledby","print-dialog-title");
  dialog.setAttribute("aria-describedby","print-dialog-description");
  dialog.innerHTML=`<header class="print-dialog-heading"><div><h2 id="print-dialog-title">${plan?"Imprimir planejamento de aula":"Preparar impressão"}</h2><p id="print-dialog-description">NOW · ${esc(units.find(item=>item.id===currentUnit)?.name||"")}</p></div><button type="button" class="icon-action" data-close-print aria-label="Fechar">${icons.close}</button></header>
    <form id="print-config" class="print-config" data-no-return="true">
      <div class="print-config-main">
        <label class="print-title-field">Título do documento<input name="title" value="${esc(title)}" autocomplete="off"></label>
        <div class="print-config-grid">
          <label>Formato<select name="orientation"><option value="portrait" ${orientation!=="landscape"?"selected":""}>A4 retrato</option><option value="landscape" ${orientation==="landscape"?"selected":""}>A4 paisagem</option></select></label>
          <label>Margens<select name="margin"><option value="8" ${current.margin==="8"?"selected":""}>Estreitas</option><option value="12" ${!current.margin||current.margin==="12"?"selected":""}>Normais</option><option value="20" ${current.margin==="20"?"selected":""}>Amplas</option></select></label>
        </div>
        <div class="print-config-grid">
          <label>Tamanho do texto<select name="fontSize"><option value="10" ${current.fontSize==="10"?"selected":""}>Compacto</option><option value="12" ${!current.fontSize||current.fontSize==="12"?"selected":""}>Normal</option><option value="14" ${current.fontSize==="14"?"selected":""}>Ampliado</option></select></label>
          <fieldset class="print-style-fieldset"><legend>Estilo</legend><div class="print-style-options"><label><input type="radio" name="style" value="accent" ${printStyle==="accent"?"checked":""}><span>Acento</span></label><label><input type="radio" name="style" value="mono" ${printStyle==="mono"?"checked":""}><span>Mono</span></label></div></fieldset>
        </div>
        ${columns}
      </div>
      <aside class="print-preview" aria-label="Prévia da impressão">
        <div class="print-preview-head"><span>Prévia</span><span class="print-preview-count">${esc(summary)}</span></div>
        <div class="print-sheet-viewport"><div class="print-sheet" data-orientation="${orientation}">
          <div class="print-sheet-brand">NOW — Gestão de Projetos Sociais</div>
          <strong class="print-sheet-title">${esc(title)}</strong>
          <div class="print-sheet-meta">${esc(printDate)} · ${printTime}</div>
          ${planPreview||(sampleRows&&canChooseColumns?`<div class="print-sheet-table">${sampleRows}</div>`:`<div class="print-sheet-lines"><i></i><i></i><i></i><i></i><i></i><i></i></div>`)}
          <footer class="print-sheet-footer"><span>Total de registros: ${recordCount}</span><span>Usuário: ${esc(auth?.name||"—")}</span><span>Página 1</span><span>Emitido em ${esc(printDate)} às ${printTime}</span></footer>
        </div></div>
      </aside>
      <div class="actions print-config-actions"><span class="print-dialog-hints" aria-hidden="true"><kbd>Enter</kbd> imprimir <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Imprimir</button></div>
    </form>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector("[data-close-print]")?.addEventListener("click",()=>dialog.close());
  const form=dialog.querySelector("form");
  const updatePreview=()=>{
    const preview=dialog.querySelector(".print-sheet");
    const selected=[...form.querySelectorAll('[name="columns"]:checked')].map(input=>Number(input.value));
    const previewTitle=dialog.querySelector(".print-sheet-title");
    const previewOrientation=form.elements.orientation.value;
    preview.dataset.orientation=previewOrientation;
    const style=form.elements.style.value;
    preview.dataset.style=style;
    preview.style.setProperty("--preview-accent",printAccent(style));
    preview.style.setProperty("--preview-font-scale",Number(form.elements.fontSize.value)/12);
    preview.style.setProperty("--preview-margin",({"8":"14px","12":"18px","20":"23px"})[form.elements.margin.value]||"18px");
    previewTitle.textContent=form.elements.title.value.trim()||"Documento";
    dialog.querySelector(".print-sheet-meta").textContent=`${printDate} · ${printTime}`;
    dialog.querySelector(".print-sheet-footer").innerHTML=`<span>Total de registros: ${canChooseColumns?rows.length:recordCount}</span><span>Usuário: ${esc(auth?.name||"—")}</span><span>Página 1</span><span>Emitido em ${esc(printDate)} às ${printTime}</span>`;
    if(canChooseColumns){
      dialog.querySelectorAll(".print-sheet-row").forEach(row=>[...row.children].forEach((cell,index)=>cell.hidden=!selected.includes(index)));
      dialog.querySelectorAll(".print-sheet-row").forEach(row=>row.style.setProperty("--preview-columns",Math.max(1,selected.length)));
      dialog.querySelector(".print-preview-count").textContent=`${rows.length} ${rows.length===1?"linha":"linhas"} · ${selected.length} ${selected.length===1?"coluna":"colunas"}`;
    }
  };
  form.addEventListener("input",updatePreview);
  form.addEventListener("change",updatePreview);
  form.onsubmit=event=>{
    event.preventDefault();
    const form=event.target;
    const data=Object.fromEntries(new FormData(form));
    const emittedAt=new Date();
    const emittedDate=emittedAt.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
    const emittedTime=emittedAt.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
    dialog.querySelector(".print-sheet-meta").textContent=`${emittedDate} · ${emittedTime}`;
    dialog.querySelector(".print-sheet-footer").innerHTML=`<span>Total de registros: ${canChooseColumns?rows.length:recordCount}</span><span>Usuário: ${esc(auth?.name||"—")}</span><span>Página 1</span><span>Emitido em ${esc(emittedDate)} às ${emittedTime}</span>`;
    if(canChooseColumns)table.setAttribute("data-print-target","");
    applyPrintSettings({title:data.title,orientation:data.orientation,fontSize:data.fontSize,style:data.style,margin:data.margin,recordCount:canChooseColumns?rows.length:recordCount,issuedAt:emittedAt,
      columnCount:canChooseColumns?headers.length:0,columns:canChooseColumns?[...form.querySelectorAll('[name="columns"]:checked')].map(input=>Number(input.value)):[],tableSignature:canChooseColumns?tableSignature:""});
    dialog.close();
    if(typeof defaults.onPrint==="function")defaults.onPrint();
    else window.print();
  };
  showRoutedDialog(dialog,"print",defaults.planId?`plan-${defaults.planId}`:"preview");
  updatePreview();
  form.elements.title.focus({preventScroll:true});
}
function printLessonPlan(plan) {
  if(!plan)return;
  const levelLabels={ANNUAL:"Anual",PERIOD:"Período",MONTHLY:"Mensal",WEEKLY:"Semanal",LESSON:"Aula"};
  const statusLabels={RASCUNHO:"Rascunho",ENVIADO:"Enviado",EM_ANALISE:"Em análise",APROVADO:"Aprovado",DEVOLVIDO:"Devolvido",ARQUIVADO:"Arquivado"};
  const multiline=value=>esc(value||"—").replace(/\n/g,"<br>");
  const reference=[plan.referenceStart?formatDate(plan.referenceStart):"",plan.referenceEnd?formatDate(plan.referenceEnd):""].filter(Boolean).join(" – ")||"—";
  const area=document.createElement("section");
  area.className="plan-print";
  area.innerHTML=`<header><h1>${esc(plan.title)}</h1><p>${esc(levelLabels[plan.level]||plan.level||"Aula")} · ${esc(statusLabels[plan.status]||plan.status)}</p></header><dl class="plan-print-grid"><dt>Turma</dt><dd>${esc(plan.className||"—")}${plan.section?` · ${esc(plan.section)}`:""}</dd><dt>Matéria</dt><dd>${esc(plan.subjectName||"—")}</dd><dt>Educador</dt><dd>${esc(plan.teacherName||"—")}</dd><dt>Data da aula</dt><dd>${plan.scheduledOn?esc(formatDate(plan.scheduledOn)):"—"}</dd><dt>Referência</dt><dd>${esc(reference)}</dd><dt>Objetivo</dt><dd>${multiline(plan.objective)}</dd><dt>Habilidades BNCC</dt><dd>${multiline((plan.bnccSkills||[]).join(" · "))}</dd><dt>Metodologia</dt><dd>${multiline(plan.methodology)}</dd><dt>Atividades</dt><dd>${multiline(plan.activities)}</dd><dt>Observações</dt><dd>${multiline(plan.notes)}</dd></dl>`;
  document.body.append(area);
  document.body.classList.add("printing-plan");
  try{window.print();}finally{document.body.classList.remove("printing-plan");area.remove();}
}
window.addEventListener("beforeprint",()=>updatePrintMeta());
const personPhotoUrl = (unit, id, version = "") => `${apiBase}/api/v1/units/${unit}/people/${id}/photo${version ? `?v=${encodeURIComponent(version)}` : ""}`;
const myPhotoUrl = (version = "") => `${apiBase}/api/v1/auth/me/photo${version ? `?v=${encodeURIComponent(version)}` : ""}`;
const initials = name => authInitials(name).slice(0, 2) || "AS";
function avatar(person, unit, extra = "") {
  if (person?.hasPhoto) return `<span class="avatar ${extra}"><img src="${esc(personPhotoUrl(unit || person.unit, person.id))}" alt="" loading="lazy"></span>`;
  return `<span class="avatar ${extra}" aria-hidden="true">${esc(initials(person?.name || "AS"))}</span>`;
}
function photoField(name, label, person, unit, description = "JPEG, PNG ou WebP · até 2 MB.") {
  const picture=person?.hasPhoto?`<img src="${esc(personPhotoUrl(unit,person.id))}" alt="">`:icons.profile;
  return `<div class="person-photo-upload"><span class="person-photo-avatar" aria-hidden="true">${picture}</span><span class="person-photo-copy"><strong>${esc(label)}</strong><small>${esc(description)}</small></span><label class="person-photo-button">Enviar foto<input type="file" name="${name}" accept="image/png,image/jpeg,image/webp" aria-label="Enviar ${esc(label.toLocaleLowerCase("pt-BR"))}"></label></div>`;
}
async function uploadPhoto(path, file) {
  if (!file || !file.size) return;
  const data = new FormData();
  data.append("file", file);
  await request(path, { method: "POST", body: data });
}
function starsView(stars) {
  if (!stars) return "";
  const filled = Math.max(0, Math.min(5, Number(stars.stars) || 0));
  const glyphs = Array.from({length:5}, (_, index) => `<span class="${index < filled ? "star-on" : "star-off"}" aria-hidden="true">★</span>`).join("");
  return `<div class="stars-block"><div class="stars" role="img" aria-label="${filled} de 5 estrelas">${glyphs}</div><strong>${esc(stars.label || "Avaliação")}</strong><small>${Number(stars.score || 0).toFixed(1)}/5 · Média ${stars.averageGrade ?? "—"} · Frequência ${stars.attendance ?? "—"}%</small></div>`;
}
function canLeave() { return !dirtyForms.size || confirm("Há alterações não salvas. Deseja descartá-las e sair?"); }
function saved(form) { dirtyForms.delete(form); }
function clearFormFields(form) {
  form.reset();
  for (const control of form.elements) {
    if (control instanceof HTMLSelectElement) control.selectedIndex = 0;
    else if (control instanceof HTMLInputElement) {
      if (control.type === 'checkbox' || control.type === 'radio') control.checked = false;
      else if (!['file', 'submit', 'button', 'hidden'].includes(control.type)) control.value = '';
    } else if (control instanceof HTMLTextAreaElement) control.value = '';
  }
}
function normalizeLoginChallenge(value) {
  if (!value?.challengeId) return null;
  const now = Date.now();
  const issuedAtMs = Number(value.issuedAtMs) || (value.issuedAt ? Date.parse(value.issuedAt) : NaN);
  let expiresAtMs = Number(value.expiresAtMs) || (value.expiresAt ? Date.parse(value.expiresAt) : NaN);
  if (!Number.isFinite(expiresAtMs)) expiresAtMs = (Number.isFinite(issuedAtMs) ? issuedAtMs : now) + DEFAULT_OTP_MS;
  if (Number.isFinite(issuedAtMs) && expiresAtMs > issuedAtMs) {
    const duration = expiresAtMs - issuedAtMs;
    return {...value, issuedAtMs: now, expiresAtMs: now + duration};
  }
  return expiresAtMs > now ? {...value, issuedAtMs: Number.isFinite(issuedAtMs) ? issuedAtMs : now, expiresAtMs} : null;
}
function saveLoginChallenge(value) {
  const normalized = normalizeLoginChallenge(value);
  if (!normalized) { clearLoginChallenge(); return null; }
  loginChallenge = normalized;
  try { localStorage.setItem(LOGIN_CHALLENGE_KEY, JSON.stringify(normalized)); } catch {}
  return normalized;
}
function restoreLoginChallenge() {
  if (loginChallenge) {
    const current = normalizeLoginChallenge(loginChallenge);
    if (current) { loginChallenge = current; return current; }
  }
  try {
    const raw = localStorage.getItem(LOGIN_CHALLENGE_KEY);
    if (!raw) return null;
    const stored = normalizeLoginChallenge(JSON.parse(raw));
    if (!stored) { localStorage.removeItem(LOGIN_CHALLENGE_KEY); loginChallenge = null; return null; }
    loginChallenge = stored;
    return stored;
  } catch {
    try { localStorage.removeItem(LOGIN_CHALLENGE_KEY); } catch {}
    loginChallenge = null;
    return null;
  }
}
function clearLoginChallenge() {
  loginChallenge = null;
  if (verifyCountdownTimer) { clearInterval(verifyCountdownTimer); verifyCountdownTimer = null; }
  try { localStorage.removeItem(LOGIN_CHALLENGE_KEY); } catch {}
}
function countdownText(remainingMs) {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}`
    : `${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}`;
}
function connectionState(text, ok) {
  const indicator=$(".online-indicator");
  if(indicator) { indicator.title=text; indicator.style.background=ok?"#15803d":"#b45309"; indicator.setAttribute("aria-label",text); }
}

const navGroups = {
  "Início": [["inicio","Visão geral"],["unidades","Resumo da unidade"]],
  "Pessoas e turmas": [["anos?tab=educadores","Educadores"],["alunos","Participantes"],["pessoas","Responsáveis"]],
  "Inscrições": [["prematriculas","Pré-matrículas"],["matriculas","Matrículas"],["documentos-aluno","Documentos"],["uniformes","Uniformes"],["config-matriculas","Configuração"]],
  "Pedagógico": [["calendario","Calendário Letivo"],["calendario?tab=schedules","Horários"],["aulas","Planejamento de Aulas"]],
  "Almoxarifado": [["almox-materiais","Materiais"],["almox-movimentos","Movimentos"],["almox-solicitacoes","Solicitações"],["almox-estoque","Estoque"]],
  "Sistema e API": [["status","Status da Plataforma"],["manutencao","Resete Operacional"]],
  "Administração": [["usuarios","Usuários"],["convites","Convites"],["solicitacoes","Solicitações de Acesso"],["perfis","Perfis"],["permissoes","Permissões"],["auditoria","Auditoria"]]
};

const routeTitles = {
  inicio:"Visão geral", unidades:"Unidades",
  alunos:"Participantes", pessoas:"Pessoas e responsáveis",
  prematriculas:"Pré-matrículas online", matriculas:"Matrículas", "historico-unidade":"Histórico",
  "documentos-aluno":"Documentos", uniformes:"Uniformes", "config-matriculas":"Configuração de matrículas", rematricula:"Rematrícula online",
  anos:"Anos letivos", turmas:"Turmas", disciplinas:"Matérias", calendario:"Calendário", aulas:"Planejamento de aulas", revisao:"Revisão pedagógica", registros:"Diário realizado",
  eventos:"Eventos", galeria:"Galeria", diario:"Diário de classe", resultados:"Resultados",
  materiais:"Materiais", almoxarifado:"Almoxarifado",
  conexao:"Conexão com a API", status:"Status da Plataforma", manutencao:"RESETE", perfil:"Meu perfil",
  usuarios:"Usuários", convites:"Convites", solicitacoes:"Solicitações", perfis:"Perfis", permissoes:"Permissões", auditoria:"Auditoria",
  verificar:"Verificação de acesso", "solicitar-acesso":"Solicitação de acesso"
};
const currentRouteKey = () => resolveRoute().route;
const currentDocumentTitle = () => {
  const route=currentRouteKey();
  const sectionTitles={alunos:params().has("student")?"Ficha do participante":"Lista de participantes",pessoas:"Lista de pessoas e responsáveis",matriculas:"Matrículas","historico-unidade":"Histórico"};
  return sectionTitles[route]||$("#app h1")?.innerText?.trim()||document.title||"Documento";
};

const routePermission = {
  inicio:null, conexao:null, status:null,
  unidades:"network.read",
  alunos:"people.read", pessoas:"people.read",
  prematriculas:"enrollment.read", matriculas:"enrollment.read", "historico-unidade":"enrollment.read",
  "documentos-aluno":"documents.read", uniformes:"stock.read", "config-matriculas":"enrollment.read",
  anos:"academic.read", turmas:"academic.read", disciplinas:"academic.read",
  calendario:"calendar.read", aulas:"lessons.read", revisao:"lessons.review", registros:"records.read", eventos:"events.read", galeria:"gallery.read",
  diario:"grades.read", resultados:"grades.read",
  materiais:"stock.read", almoxarifado:"stock.read", "almox-materiais":"stock.read", "almox-movimentos":"stock.read", "almox-solicitacoes":"stock.read", "almox-estoque":"stock.read",
  usuarios:"users.read", convites:"users.read", solicitacoes:"users.read", perfis:"users.read", permissoes:"users.read", auditoria:"audit.read",
  manutencao:"settings.manage", perfil:null
};

const hasPermission = permission => !permission || Boolean(auth && (auth.permissions || []).includes("*")) || Boolean(auth && (auth.permissions || []).includes(permission));
const isNetworkAdmin = () => Boolean(auth?.profiles?.some(profile=>profile.code==="NETWORK_ADMIN"));
const authInitials = name => (name || "AS").split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join("").toUpperCase();

async function request(path, options = {}) {
  if (previewApi) return previewApi.request(path, options);
  if (!apiBase) throw new Error("Configure a URL da API para usar o painel. Abra Configuração > Conexão com a API e informe o endereço.");
  const method = (options.method || "GET").toUpperCase();
  const cacheable = method === "GET" && !options.body && options.cache !== false && !options._retry;
  const cacheKey = `${currentUnit}|${path}`;
  if (cacheable) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return clone(cached.body);
    const pending = inflightRequests.get(cacheKey);
    if (pending) return clone(await pending);
  }
  const execute = async () => {
    const isFormData = options.body instanceof FormData;
    const headers = isFormData ? {...(options.headers || {})} : {"Content-Type":"application/json", ...(options.headers || {})};
    if (currentUnit) headers["X-ASU-Unit"] = String(currentUnit);
    const {cache: _cacheMode, ...fetchOptions} = options;
    const response = await fetch(apiBase + path, {...fetchOptions, credentials:"include", headers});
    const publicAuth=["/api/v1/auth/login","/api/v1/auth/verify","/api/v1/auth/magic","/api/v1/auth/resend","/api/v1/auth/access-request","/api/v1/auth/refresh"];
    if (response.status === 401 && !options._retry && !publicAuth.includes(path)) {
      if (await refreshSession()) return request(path, {...options, _retry:true});
      auth = null;
    }
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) { console.error("Now API", path, response.status, body); const error = new Error(body?.message || `Falha HTTP ${response.status}. Tente novamente; se o problema persistir, avise o suporte.`); error.status=response.status;error.requestId=body?.requestId||response.headers.get("X-Request-ID");error.fields=body?.fields||{};throw error; }
    if (method !== "GET") responseCache.clear();
    else if (cacheable) responseCache.set(cacheKey, {body, expiresAt: Date.now() + 15_000});
    return body;
  };
  if (!cacheable) return execute();
  const promise = execute().finally(() => inflightRequests.delete(cacheKey));
  inflightRequests.set(cacheKey, promise);
  return clone(await promise);
}

function clone(value) {
  if (value == null || typeof structuredClone === "function") return value == null ? value : structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function refreshSession() {
  if (refreshPromise) return refreshPromise;
  const attempt = (async () => {
    try {
      const headers={"Content-Type":"application/json"};
      if(currentUnit)headers["X-ASU-Unit"]=String(currentUnit);
      const response = await fetch(apiBase + "/api/v1/auth/refresh", {method:"POST", credentials:"include", headers});
      if (!response.ok) return false;
      const body = await response.json().catch(() => null);
      if (!body) return false;
      responseCache.clear();
      auth = body;
      if (body.selectedUnit) currentUnit = Number(body.selectedUnit) || currentUnit;
      return true;
    } catch { return false; }
  })();
  refreshPromise = attempt.finally(() => { refreshPromise = null; });
  return refreshPromise;
}

const pageTitle = (text, actions="", shortText="") => `<div class="page-heading"><div><h1>${shortText?`<span class="title-long">${esc(text)}</span><span class="title-short">${esc(shortText)}</span>`:esc(text)}</h1></div>${actions}</div>`;
const moduleTabs = (items, active, label = "Seções") => `<nav class="diary-tabs academic-tabs module-tabs" aria-label="${esc(label)}">${items.map(item => `<a class="diary-tab ${item.key === active ? "is-active" : ""}" href="${esc(item.href)}" ${item.key === active ? 'aria-current="page"' : ""}>${esc(item.label)}</a>`).join("")}</nav>`;
const actionIcon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const icons = {
  actions: actionIcon('<path d="M4 7h8m4 0h4M4 17h4m4 0h8"/><circle cx="14" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  close: actionIcon('<path d="m6 6 12 12M18 6 6 18"/>'),
  check: actionIcon('<path d="m5 12 4 4L19 6"/>'),
  undo: actionIcon('<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6v1"/>'),
  transfer: actionIcon('<path d="M4 8h14m-4-4 4 4-4 4M20 16H6m4 4-4-4 4-4"/>'),
  reenroll: actionIcon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 11h18M12 14v6m-3-3h6"/>'),
  unit: actionIcon('<path d="M4 21V5l8-3v19M12 21h8V9l-8-3"/><path d="M8 8h.01M8 12h.01M8 16h.01M16 12h.01M16 16h.01"/>'),
  invite: actionIcon('<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>'),
  reset: actionIcon('<path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5.5 15a7 7 0 0 0 11.5 2.5M18.5 9A7 7 0 0 0 7 6.5"/>'),
  refresh: actionIcon('<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2.6L20 12M4 12l2.8 5.6A7 7 0 0 0 18.4 15"/>'),
  back: actionIcon('<path d="M19 12H5m6-6-6 6 6 6"/>'),
  history: actionIcon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  notes: actionIcon('<path d="M9 5h6M9 3h6a2 2 0 0 1 2 2v16H7V5a2 2 0 0 1 2-2Z"/><path d="M9 11h6M9 15h4"/>'),
  attendance: actionIcon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 11h18"/><path d="m8 16 2 2 4-4"/>'),
  results: actionIcon('<path d="M4 20V10m6 10V4m6 16v-7m4 7H2"/>'),
  edit: actionIcon('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13 6 5 5"/>'),
  plus: actionIcon('<path d="M12 5v14M5 12h14"/>'),
  minus: actionIcon('<path d="M5 12h14"/>'),
  profile: actionIcon('<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a6 6 0 0 1 12 0v2"/><path d="M17 8h5m-5 4h5m-5 4h3"/>'),
  roles: actionIcon('<path d="M4 8h13m-3-3 3 3-3 3M20 16H7m3-3-3 3 3 3"/>'),
  print: actionIcon('<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>'),
  lock: actionIcon('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  globe: actionIcon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  layers: actionIcon('<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/><path d="m3 18 9 5 9-5"/>'),
  document: actionIcon('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>'),
  download: actionIcon('<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  upload: actionIcon('<path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  trash: actionIcon('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/><path d="M10 11v5m4-5v5"/>'),
  send: actionIcon('<path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/>'),
  key: actionIcon('<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M15 4l4 4M17 6l2-2"/>'),
  open: actionIcon('<path d="M14 3h7v7"/><path d="M21 3 10 14"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>'),
  gallery: actionIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>'),
  swap: actionIcon('<path d="M4 7h13m-3-3 3 3-3 3M20 17H7m3-3-3 3 3 3"/>'),
  block: actionIcon('<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>'),
  save: actionIcon('<path d="M4 4h12l4 4v12H4Z"/><path d="M8 4v6h8V4M8 20v-6h8v6"/>'),
  chevron: actionIcon('<path d="m6 9 6 6 6-6"/>'),
  warning: actionIcon('<path d="m12 3 9 18H3L12 3Z"/><path d="M12 9v4m0 4h.01"/>')
};
const authBrand = `<div class="auth-brand"><span class="auth-brand-tile" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><rect x="2.2" y="2.2" width="4.8" height="4.8" rx="1.1" fill="currentColor"/><rect x="9" y="2.2" width="4.8" height="4.8" rx="1.1" fill="currentColor" opacity=".28"/><rect x="2.2" y="9" width="4.8" height="4.8" rx="1.1" fill="currentColor"/><rect x="9" y="9" width="4.8" height="4.8" rx="1.1" fill="#0070f3"/></svg></span><strong class="auth-brand-name">NOW</strong><span class="auth-brand-sep" aria-hidden="true">/</span><span class="auth-brand-sub">Gestão de Projetos Sociais</span></div>`;
const options = (items, selected, placeholder = "Selecione") => `<option value="">${placeholder}</option>${items.map(item => `<option value="${item.id}" ${Number(selected)===item.id?"selected":""}${item.groupName!==undefined?` data-group="${esc(item.groupName)}" data-section="${esc(item.section||"")}" data-year="${esc(item.yearName||"")}"`:""}>${esc(item.name)}</option>`).join("")}`;
const evaluationModes = ["Notas","Frequência","Descritivo","Sem classificação"];
const personRoleOptions = ["Aluno","Responsável","Professor","Voluntário","Funcionário","Fornecedor","Outro"];
const evaluationModeValues = value => Array.isArray(value) ? value : String(value||"").split(",").map(item=>item.trim()).filter(Boolean);
const evaluationModeField = (selected, label="Acompanhamento", text=false, availableModes=evaluationModes) => {
  const values=evaluationModeValues(selected);
  if(text)return `<label class="evaluation-mode-field">${esc(label)} *${label==="Acompanhamento padrão"?" (escolha 2 ou mais)":""}<span class="combo-field" data-combo-field><input name="evaluationModes" data-evaluation-text value="${esc(values.join(", "))}" autocomplete="off" placeholder="Digite ou selecione" required role="combobox" aria-autocomplete="list" aria-expanded="false"><button type="button" class="combo-toggle" data-combo-toggle aria-label="Abrir opções de acompanhamento" aria-expanded="false" title="Abrir opções">${icons.chevron}</button><span class="combo-menu" data-combo-menu hidden role="listbox">${evaluationModes.map(mode=>`<button type="button" class="combo-option" data-combo-value="${esc(mode)}" role="option">${esc(mode)}</button>`).join("")}</span></span></label>`;
  return `<fieldset class="mode-picker" data-evaluation-modes><legend>${esc(label)} *${label==="Acompanhamento padrão"?" (escolha 2 ou mais)":""}</legend><div class="mode-picker-options">${availableModes.map(mode=>`<label class="mode-chip"><input type="checkbox" name="evaluationModes" value="${esc(mode)}" ${values.includes(mode)?"checked":""}><span>${esc(mode)}</span></label>`).join("")}</div></fieldset>`;
};
const formEvaluationModes = (form,data) => {
  const text=form.querySelector("[data-evaluation-text]");
  if(text)return [...new Set(String(text.value||"").split(",").map(value=>value.trim()).filter(Boolean))];
  return data.getAll("evaluationModes");
};
const table = (headers, rows, options = {}) => {
  const canSort = header => options.sortable ? options.sortable.includes(header) : !["Situação","Ação","Ações"].includes(header);
  return `<div class="table-wrap"><table><thead><tr>${headers.map((header,index)=>`<th${options.headerClasses?.[index]?` class="${esc(options.headerClasses[index])}"`:''}>${canSort(header)?`<button type="button" class="table-sort" data-table-sort="${index}" aria-label="Ordenar por ${esc(header)}">${esc(header)}</button>`:esc(header)}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty-state">${options.emptyContent || "Nenhum registro encontrado."}</td></tr>`}</tbody></table></div>`;
};
const input = (name,label,type="text",required=true,extra="") => `<label>${esc(label)}${required?" *":""}<input name="${name}" type="${type}" ${required?"required":""} ${extra}></label>`;
const fileField = (name,label,{required=true,accept="",help="",multiple=false}={}) => `<label class="file-field"><span data-file-label>${esc(label)}${required?" *":""}</span><span class="file-control"><input name="${name}" type="file" ${required?"required":""} ${multiple?"multiple":""} ${accept?`accept="${esc(accept)}"`:""}><span class="file-action">Escolher arquivo</span><span class="file-name" data-file-name>Nenhum arquivo selecionado</span></span>${help?`<small>${esc(help)}</small>`:""}</label>`;
const textarea = (name,label,value="",required=false,className="",placeholder="") => `<label${className?` class="${esc(className)}"`:""}>${esc(label)}${required?" *":""}<textarea name="${name}"${required?" required":""}${placeholder?` placeholder="${esc(placeholder)}"`:""}>${esc(value)}</textarea></label>`;
const tagField = (name, label, values = [], { multiline = false, required = false, max = 0 } = {}) => {
  const items = Array.isArray(values) ? values : String(values || "").split("\n").map(item => item.trim()).filter(Boolean);
  const serialized = items.join(multiline ? "\n" : ", ");
  return `<div class="tag-field" data-tag-field="${name}" data-tag-multiline="${multiline ? "1" : "0"}" data-max-items="${max || ""}"${required?' data-required="1"':""}><span class="field-caption">${esc(label)}${required?" *":""}</span><div class="tag-entry"><input type="text" class="tag-entry-input" placeholder="Digite e pressione Enter" aria-label="Adicionar ${esc(label)}"></div><ul class="tag-list"></ul>${max?`<small class="tag-limit">Até ${max} itens.</small>`:""}<input type="hidden" name="${name}" value="${esc(serialized).replace(/\n/g, "&#10;")}"></div>`;
};
const materialTitle = item => item.source || item.author || `Material ${item.id}`;
const materialOption = (item, selected) => `<label class="resource-option"><input type="checkbox" value="${item.id}" ${selected ? "checked" : ""}><span><strong>${esc(materialTitle(item))}</strong>${item.author ? `<small>${esc(item.author)}</small>` : ""}${item.siteUrl ? `<small>${esc(item.siteUrl)}</small>` : ""}${item.files?.length ? `<small>${item.files.length} arquivo(s)</small>` : ""}</span></label>`;
const resourceField = (materials, selectedIds = []) => `<div class="resource-field" data-resource-field>
  <span class="field-caption">Recursos</span>
  <div class="resource-tabs" role="tablist" aria-label="Recursos do planejamento">
    <button type="button" class="resource-tab is-active" role="tab" aria-selected="true" data-resource-tab="list">Materiais cadastrados</button>
    <button type="button" class="resource-tab" role="tab" aria-selected="false" data-resource-tab="new">Novo material</button>
  </div>
  <div class="resource-panel" role="tabpanel" data-resource-panel="list">
    <input type="search" class="resource-search" placeholder="Buscar material cadastrado" aria-label="Buscar material cadastrado">
    <div class="resource-list">${materials.length ? materials.map(item => materialOption(item, selectedIds.includes(item.id))).join("") : '<p class="notice resource-empty">Nenhum material cadastrado.</p>'}</div>
  </div>
  <div class="resource-panel" role="tabpanel" data-resource-panel="new" hidden>
    <div class="resource-form" data-resource-form>
      ${input("materialDraftSource", "Origem", "text", false)}
      ${input("materialDraftAuthor", "Autor", "text", false)}
      ${input("materialDraftYoutube", "YouTube", "text", false)}
      ${input("materialDraftSite", "Site", "text", false)}
      ${input("materialDraftInstagram", "Instagram", "text", false)}
      ${input("materialDraftEmail", "E-mail", "email", false)}
      ${fileField("materialDraftFiles", "Arquivos", { required: false, multiple: true, accept: ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt", help: "Até 10 MB por arquivo." })}
    </div>
  </div>
  <input type="hidden" name="materialIds" value="${selectedIds.join(",")}">
</div>`;
const checked = value => value ? "checked" : "";
const value = data => `value="${esc(data ?? "")}"`;
const toast = message => { const element=$("#toast"); element.textContent=message; element.classList.add("show"); clearTimeout(toast.timer); toast.timer=setTimeout(()=>element.classList.remove("show"),3000); };

function randomCode(length = 4) {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function fieldErrorHost(control) {
  return control.closest("label, .tag-field, .field, td") || control.parent…101212 tokens truncated…<form><h2>Aprovar solicitação</h2><label>Perfil *<select name="profileId" required>${options(profiles.map(profile=>({id:profile.id,name:`${profile.name} — ${profile.code}`})))}</select></label><label>Observação<textarea name="notes"></textarea></label><button>Aprovar e gerar convite</button><button type="button" data-cancel>Cancelar</button></form>`;
    document.body.append(dialog);
    dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
    dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(event.target));const result=await request(`/api/v1/access/requests/${button.dataset.approveRequest}/approve`,{method:"POST",body:JSON.stringify({profileId:Number(raw.profileId),notes:raw.notes||""})});dialog.close();toast(result.invitation?.inviteLink?`Solicitação aprovada. Convite enviado.`:`Solicitação aprovada. Código de acesso: ${result.invitation?.code||"—"}`);await render();}catch(error){reportError(error);}};
    dialog.showModal();
  });
  document.querySelectorAll("[data-reject-request]").forEach(button=>button.onclick=async()=>{const notes=prompt("Motivo da rejeição:","");if(notes===null)return;try{await request(`/api/v1/access/requests/${button.dataset.rejectRequest}/reject`,{method:"POST",body:JSON.stringify({notes})});toast("Solicitação rejeitada.");await render();}catch(error){reportError(error);}});
}

function syncHeadingActions() {
  document.querySelectorAll("[data-heading-actions]").forEach(group=>{
    const heading=group.closest(".page-heading");
    if(!heading)return;
    const title=heading.firstElementChild;
    if(!group.dataset.fullWidth){
      const gap=parseFloat(getComputedStyle(group).columnGap)||0;
      const items=[...group.children];
      group.dataset.fullWidth=items.reduce((sum,item)=>sum+item.getBoundingClientRect().width,0)+gap*Math.max(0,items.length-1);
    }
    const gap=parseFloat(getComputedStyle(heading).columnGap)||0;
    const required=title.getBoundingClientRect().width+gap+Number(group.dataset.fullWidth);
    heading.classList.toggle("heading-actions-condensed",required>heading.clientWidth);
  });
}

function renderFooter() {
  syncShell();
}

async function render() {
  if (document.querySelector("dialog[open]")) { deferredRender = true; return; }
  if(routedDialog)clearDialogRoute(routedDialog.dialog);
  canonicalizeRouteUrl();
  deferredRender = false;
  const version=++renderVersion;
  closeEnrollmentCard();
  const pending = pendingFormView || (lastFormView && Date.now() - lastFormView.at < 1200 ? lastFormView : null);
  if (pendingFormView) lastFormView = {...pendingFormView, at: Date.now()};
  pendingFormView = null;
  clearTimeout(pendingFormTimer);
  if (pending && currentUrl() !== pending.url) { history.replaceState(null, "", pending.url); activeUrl=pending.url; }
  const routeState=resolveRoute();
  const route=routeState.route;
  if(lastPrintRoute!==route){lastPrintSettings=null;lastPrintRoute=route;}
  if(!auth && !loginChallenge) restoreLoginChallenge();
  if(!auth && loginChallenge && route!=="verificar" && route!=="solicitar-acesso"){
    history.replaceState(null,"",routePath("verificar"));activeUrl=currentUrl();return render();
  }
  const app=$("#app");
  app.setAttribute("aria-busy","true");
  app.innerHTML=loadingPage();
  dirtyForms.clear();
  try {
    if(!auth) {
      document.body.classList.add("auth-mode");
      $("#main-nav").innerHTML="";
      if(route==="verificar"&&loginChallenge){app.innerHTML=verifyPage();bindAuth(route);return;}
      if(route==="solicitar-acesso"){app.innerHTML=accessRequestPage();bindAuth(route);return;}
      app.innerHTML=loginPage();bindAuth("entrar");return;
    }
    if(!auth.selectedUnit){document.body.classList.add("auth-mode");$("#main-nav").innerHTML="";app.innerHTML=unitSelectionPage();bindAuth(route);return;}
    document.body.classList.remove("auth-mode");
    if(!routeState.recognized){app.innerHTML=pageTitle("Página não encontrada")+'<p class="notice">Este endereço não corresponde a uma seção disponível.</p><p><a class="button-secondary" href="/inicio">Voltar à visão geral</a></p>';renderFooter();return;}
    currentUnit=Number(auth.selectedUnit)||currentUnit;
    localStorage.setItem("asu-unit",currentUnit);
    renderNav(route);
    const required=routePermission[route];
    if((required&&!hasPermission(required))||(route==="manutencao"&&!isNetworkAdmin())){
      app.innerHTML=pageTitle("Acesso não autorizado")+`<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p><p><a class="button-secondary" href="#inicio">Voltar ao início</a></p>`;
      return;
    }
    if(route!=="conexao"&&route!=="status") await loadUnits();
    if(version!==renderVersion)return;
    if(route!=="conexao"&&route!=="status"&&!units.length){app.innerHTML=pageTitle("Sem unidades disponíveis")+'<p class="notice" role="alert">Nenhuma unidade está disponível para o seu acesso. Procure o administrador do sistema.</p>';renderFooter();return;}
    const accessTab=route==="usuarios"?(accessRouteKeys.has(params().get("tab"))?params().get("tab"):"usuarios"):accessRouteKeys.has(route)?route:null;
    const renderers={inicio:dashboard,unidades:unitsPage,pessoas:peoplePage,alunos:studentsPage,prematriculas:applicationsPage,matriculas:enrollmentsPage,"historico-unidade":unitHistoryPage,"documentos-aluno":studentDocumentsPage,uniformes:uniformsPage,"config-matriculas":enrollmentSettingsPage,rematricula:reenrollmentPortalPage,anos:yearsPage,turmas:classesPage,disciplinas:subjectsPage,calendario:academicStructurePage,aulas:lessonPlansPage,revisao:reviewQueuePage,registros:()=>lessonPlansPage("registros"),eventos:eventsPage,galeria:galleryPage,diario:()=>lessonPlansPage("diario"),resultados:resultsPage,materiais:()=>stockPage("materiais"),almoxarifado:stockPage,conexao:connectionPage,status:connectionPage,manutencao:maintenancePage,perfil:profilePage};
    const html=accessTab?await accessPage(accessTab):await (renderers[route]||dashboard)();
    if(version!==renderVersion)return;
    app.innerHTML=html;
    app.insertAdjacentHTML("afterbegin",'<div id="print-meta" class="print-only"></div><footer id="print-footer" class="print-only"></footer>');
    updatePrintMeta();
    await bind(route);
    bindAccess(route);
    enhancePage(route);
    renderFooter();
    syncHeadingActions();
    const modal=routeState.query.get("modal");
    if(modal&&!document.querySelector("dialog[open]")){
      const edit=modal.match(/^editar-([a-z]+)-(\d+)$/);
      const attr=edit&&Object.hasOwn(editModalTriggers,edit[1])?editModalTriggers[edit[1]]:null;
      const trigger=attr?`[${attr}="${edit[2]}"]${edit[1]==="devolucao"?'[data-status="Devolvido"]':""}`:Object.hasOwn(modalTriggers,modal)?modalTriggers[modal]:null;
      const enrollment=route==="matriculas"&&modal.match(/^matricula-(\d+)(?:-([a-z-]+))?$/);
      if(enrollment&&(!enrollment[2]||Object.hasOwn(enrollmentOperations,enrollment[2]))){
        const anchor=app.querySelector(`[data-enrollment-actions="${enrollment[1]}"]:not(:disabled)`);
        if(anchor)openEnrollmentCard(anchor,true,enrollment[2]||"");
      }
      if(trigger)app.querySelector(trigger)?.click();
    }
    const print=routeState.query.get("print");
    if(print&&!document.querySelector("dialog[open]")){
      const trigger=print==="preview"
        ? app.querySelector("[data-print-report], [data-print-participants], [data-print-people], [data-print-applications]")
        : /^plan-\d+$/.test(print)&&app.querySelector(`[data-print-plan="${print.slice(5)}"]`);
      trigger?.click();
    }
    if (pending) requestAnimationFrame(() => window.scrollTo({top: pending.scrollY, behavior: "auto"}));
    connectionState(previewMode?"Demonstração":"Conexão disponível",true);
  } catch(error) {
    if(version!==renderVersion)return;
    if(error.status===401){
      auth=null;clearLoginChallenge();
      document.body.classList.add("auth-mode");
      $("#main-nav").innerHTML="";
      app.innerHTML=loginPage();bindAuth("entrar");
      toast("Sessão expirada. Entre novamente.");
      return;
    }
    const unavailable=!error.status || error.status>=500;
    app.innerHTML=pageTitle(unavailable?"Não foi possível carregar":"Não foi possível concluir")+`<p class="notice" role="alert">${esc(error.message)}</p><p><a class="button-secondary" href="#${unavailable?"conexao":route}">${unavailable?"Verificar conexão":"Voltar à consulta"}</a></p>`;
    connectionState(unavailable?"Conexão indisponível":"Conexão disponível; verifique a solicitação",!unavailable);
  } finally {
    if(version===renderVersion){
      app.removeAttribute("aria-busy");
      syncShell();
      if(!document.querySelector("dialog[open]"))focusMain();
      announce(app.querySelector("h1")?.textContent?.trim() || "Página atualizada");
    }
  }
}

function enhanceClassPickers(root = document, { refresh = false } = {}) {
  root.querySelectorAll('select[name="class"],select[name="schoolClass"],select[name="destinationClass"],select[name="classId"],select[name="desiredClass"]').forEach(select => {
    const wasEnhanced = select.dataset.classPicker === "true";
    if (wasEnhanced && !refresh) return;
    const caption = select.dataset.classPickerCaption || select.closest("label")?.querySelector(".field-caption")?.textContent?.trim() || "Turma";
    const required = select.dataset.classPickerRequired === "true" || select.required;
    if (wasEnhanced) {
      const oldWrapper = select.closest(".class-picker");
      if (oldWrapper) oldWrapper.replaceWith(select);
      select.classList.remove("class-picker-source");
      select.removeAttribute("aria-hidden");
      select.tabIndex = 0;
      select.required = required;
      delete select.dataset.classPicker;
    }
    const entries = [...select.options].filter(option => option.value && option.dataset.group !== undefined).map(option => ({
      id: Number(option.value),
      group: option.dataset.group || option.textContent.trim(),
      section: option.dataset.section || "",
      year: option.dataset.year || "",
      label: option.textContent.trim()
    }));
    if (!entries.length) return;
    const groups = new Map();
    for (const entry of entries) {
      const key = `${entry.year}::${entry.group}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    const hasMultiple = [...groups.values()].some(items => items.length > 1);
    if (!hasMultiple) {
      if (wasEnhanced) {
        const label = document.createElement("label");
        label.append(document.createTextNode(caption));
        select.replaceWith(label);
        label.append(select);
        select.dataset.classPickerCaption = caption;
        select.required = required;
      }
      return;
    }
    const years = new Set(entries.map(entry => entry.year).filter(Boolean));
    const wrapper = document.createElement("div");
    wrapper.className = "class-picker";
    wrapper.inert = Boolean(select.closest("label")?.inert);
    const groupLabel = document.createElement("label");
    groupLabel.append(document.createTextNode(caption));
    const groupSelect = document.createElement("select");
    groupSelect.required = required;
    groupSelect.disabled = select.disabled;
    groupSelect.innerHTML = `<option value="">Selecione</option>${[...groups.entries()].map(([key, items]) => {
      const first = items[0];
      const text = years.size > 1 && first.year ? `${first.year} / ${first.group}` : first.group;
      return `<option value="${esc(key)}">${esc(text)}</option>`;
    }).join("")}`;
    groupLabel.append(groupSelect);
    const sectionLabel = document.createElement("label");
    sectionLabel.className = "class-picker-section";
    sectionLabel.hidden = true;
    sectionLabel.append(document.createTextNode("Classe"));
    const sectionSelect = document.createElement("select");
    sectionSelect.disabled = select.disabled;
    sectionLabel.append(sectionSelect);
    wrapper.append(groupLabel, sectionLabel);
    select.required = false;
    select.classList.add("class-picker-source");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    select.dataset.classPicker = "true";
    select.dataset.classPickerRequired = String(required);
    select.dataset.classPickerCaption = caption;
    if (select.closest("label")) select.closest("label").replaceWith(wrapper);
    else select.before(wrapper);
    wrapper.append(select);
    const sync = (value, notify = true) => {
      select.value = String(value || "");
      if (notify) select.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const populateSections = (key, preferred, notify = true) => {
      const items = groups.get(key) || [];
      const showSection = items.length > 1;
      sectionLabel.hidden = !showSection;
      sectionSelect.required = showSection;
      if (sectionLabel.firstChild) sectionLabel.firstChild.textContent = showSection ? "Classe *" : "Classe";
      wrapper.classList.toggle("has-section", showSection);
      if (!items.length) { sectionSelect.innerHTML = ""; sync("", notify); return; }
      if (!showSection) {
        sectionSelect.removeAttribute("aria-invalid");
        sectionLabel.classList.remove("has-required-error");
        sectionLabel.querySelectorAll(":scope > .field-required-error").forEach(node => node.remove());
        sectionSelect.innerHTML = "";
        sync(items[0].id, notify);
        return;
      }
      sectionSelect.innerHTML = items.map(item => `<option value="${item.id}">${esc(item.section || item.label)}</option>`).join("");
      sectionSelect.value = items.some(item => String(item.id) === String(preferred)) ? String(preferred) : String(items[0].id);
      sync(sectionSelect.value, notify);
    };
    groupSelect.onchange = () => populateSections(groupSelect.value);
    sectionSelect.onchange = () => sync(sectionSelect.value);
    const current = entries.find(entry => String(entry.id) === select.value);
    if (current) {
      const key = `${current.year}::${current.group}`;
      groupSelect.value = key;
      populateSections(key, current.id, false);
    }
  });
}

function enhanceSubjectPicker(root = document) {
  const classSelect = root.querySelector('select[name="classId"]');
  const subjectSelect = root.querySelector('select[name="subjectId"]');
  if (!classSelect || !subjectSelect || subjectSelect.dataset.subjectReady) return;
  subjectSelect.dataset.subjectReady = "1";
  const placeholder = subjectSelect.querySelector('option[value=""]')?.textContent || "Selecione a matéria";
  const subjects = [...subjectSelect.options].filter(option => option.value).map(option => ({
    id: option.value,
    classId: String(option.dataset.class || ""),
    label: option.textContent,
  }));
  const apply = () => {
    const classId = classSelect.value;
    const current = subjectSelect.value;
    const linked = classId ? subjects.filter(item => item.classId === classId) : [];
    subjectSelect.innerHTML = `<option value="">${esc(placeholder)}</option>` + linked.map(item =>
      `<option value="${item.id}" ${item.id === current ? "selected" : ""}>${esc(item.label)}</option>`).join("");
    if (!linked.some(item => item.id === current)) subjectSelect.value = "";
  };
  classSelect.addEventListener("change", apply);
  apply();
}

function enhanceTagFields(root) {
  for (const field of root.querySelectorAll("[data-tag-field]")) {
    if (field.dataset.tagReady) continue;
    field.dataset.tagReady = "1";
    const hidden = field.querySelector('input[type="hidden"]');
    const list = field.querySelector(".tag-list");
    const entry = field.querySelector(".tag-entry-input");
    const multiline = field.dataset.tagMultiline === "1";
    const separator = multiline ? "\n" : ", ";
    const max = Number(field.dataset.maxItems || 0);
    const texts = () => [...list.querySelectorAll(".tag-text")];
    const sync = () => { hidden.value = texts().map(node => node.textContent).join(separator); if (hidden.value.trim()) clearTagRequiredError(field); };
    const startEdit = item => {
      const text = item.querySelector(".tag-text");
      if (!text) return;
      const original = text.textContent;
      const input = document.createElement("input");
      input.type = "text";
      input.className = "tag-edit-input";
      input.value = original;
      input.setAttribute("aria-label", `Editar ${original}`);
      text.replaceWith(input);
      input.focus();
      input.select();
      let finished = false;
      const finish = save => {
        if (finished) return;
        finished = true;
        const next = input.value.trim();
        const span = document.createElement("span");
        span.className = "tag-text";
        span.textContent = save && next ? next : original;
        input.replaceWith(span);
        sync();
      };
      input.addEventListener("keydown", event => {
        if (event.key === "Enter") { event.preventDefault(); finish(true); }
        else if (event.key === "Escape") { event.preventDefault(); finish(false); }
      });
      input.addEventListener("blur", () => finish(true));
    };
    const add = (text, enforceLimit = true) => {
      const clean = text.trim();
      if (!clean) return;
      const exists = texts().some(node => node.textContent.toLocaleLowerCase("pt-BR") === clean.toLocaleLowerCase("pt-BR"));
      if (exists) { sync(); return; }
      if (enforceLimit && max && texts().length >= max) {
        toast(`Limite de ${max} itens neste campo. Remova um item antes de adicionar outro.`);
        return;
      }
      const item = document.createElement("li");
      item.className = "tag-item";
      const span = document.createElement("span");
      span.className = "tag-text";
      span.textContent = clean;
      const actions = document.createElement("span");
      actions.className = "tag-actions";
      actions.innerHTML = `<button type="button" class="icon-action tag-edit" aria-label="Editar ${esc(clean)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger tag-remove" aria-label="Remover ${esc(clean)}" title="Remover">${icons.trash}</button>`;
      item.append(span, actions);
      list.append(item);
      sync();
    };
    for (const item of hidden.value.split(multiline ? "\n" : ",").map(value => value.trim()).filter(Boolean)) add(item, false);
    entry.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      add(entry.value);
      entry.value = "";
    });
    list.addEventListener("click", event => {
      const button = event.target.closest("button");
      const item = button?.closest(".tag-item");
      if (!button || !item) return;
      if (button.classList.contains("tag-remove")) { item.remove(); sync(); entry.focus(); }
      else if (button.classList.contains("tag-edit")) startEdit(item);
    });
  }
}

function enhanceResourceFields(root) {
  for (const field of root.querySelectorAll("[data-resource-field]")) {
    if (field.dataset.resourceReady) continue;
    field.dataset.resourceReady = "1";
    const hidden = field.querySelector('input[name="materialIds"]');
    const tabs = [...field.querySelectorAll("[data-resource-tab]")];
    const panels = [...field.querySelectorAll("[data-resource-panel]")];
    const search = field.querySelector(".resource-search");
    const list = field.querySelector(".resource-list");
    const form = field.querySelector("[data-resource-form]");
    const sync = () => {
      hidden.value = [...list.querySelectorAll('.resource-option input:checked')].map(input => input.value).join(",");
    };
    const showTab = name => {
      tabs.forEach(tab => {
        const active = tab.dataset.resourceTab === name;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      panels.forEach(panel => { panel.hidden = panel.dataset.resourcePanel !== name; });
    };
    const valueOf = name => form.querySelector(`[name="${name}"]`).value.trim();
    tabs.forEach(tab => tab.addEventListener("click", () => showTab(tab.dataset.resourceTab)));
    list.addEventListener("change", event => {
      if (event.target.matches('input[type="checkbox"]')) sync();
    });
    search.addEventListener("input", () => {
      const term = search.value.trim().toLocaleLowerCase("pt-BR");
      list.querySelectorAll(".resource-option").forEach(option => {
        option.hidden = term !== "" && !option.textContent.toLocaleLowerCase("pt-BR").includes(term);
      });
    });
    search.addEventListener("keydown", event => { if (event.key === "Enter") event.preventDefault(); });
    field.saveDraft = async () => {
        const files = form.querySelector('[name="materialDraftFiles"]').files;
        const drafted = [...form.querySelectorAll('input:not([type="file"])')].some(input=>input.value.trim());
        if(!drafted&&!files.length)return;
        const source = valueOf("materialDraftSource");
        if(!source){
          showTab("new");
          form.querySelector('[name="materialDraftSource"]').focus();
          throw new Error("Informe a origem do material.");
        }
        const data = new FormData();
        data.append("source", source);
        data.append("author", valueOf("materialDraftAuthor"));
        data.append("youtubeUrl", valueOf("materialDraftYoutube"));
        data.append("instagramUrl", valueOf("materialDraftInstagram"));
        data.append("siteUrl", valueOf("materialDraftSite"));
        data.append("email", valueOf("materialDraftEmail"));
        for (const file of files) {
          if (file.size > 10 * 1024 * 1024) throw new Error("O limite é 10 MB por arquivo. Envie um arquivo menor.");
          data.append("files", file);
        }
        const material = await request(`/api/v1/units/${currentUnit}/lesson-materials`, { method: "POST", body: data });
        list.querySelector(".resource-empty")?.remove();
        const holder = document.createElement("div");
        holder.innerHTML = materialOption(material, true);
        list.append(holder.firstElementChild);
        sync();
        form.querySelectorAll("input").forEach(input => { input.value = ""; });
        showTab("list");
    };
  }
}

function enhancePage(route) {
  const app=$("#app");
  for(const table of app.querySelectorAll(".table-wrap table")) {
    const headers=[...table.querySelectorAll("thead th")].map(header=>header.textContent.trim());
    for(const row of table.querySelectorAll("tbody tr")) {
      [...row.children].forEach((cell,index)=>{if(headers[index])cell.dataset.label=headers[index];});
    }
  }
  for(const status of app.querySelectorAll(".status")) {
    const text=status.textContent.toLocaleLowerCase("pt-BR");
    const tone=/(ativa|ativo|aprovad|conclu|valid|entreg|presente|pago|sim|disponível|deferid|active|approved|sent|accepted|delivered|present|paid|available|completed|concluded)/.test(text)?"success"
      :/(cancel|rejeit|indefer|evad|transfer|inativ|desativ|falta|atras|vencid|reject|denied|inactive|disabled|absent|late|expired)/.test(text)?"danger"
      :/(pendente|aguard|análise|analise|parcial|aberto|andamento|reservad|pending|waiting|partial|open|in.progress|reserved|review)/.test(text)?"warning":"neutral";
    status.classList.add(`status-${tone}`);
  }
  for(const control of app.querySelectorAll("input,select,textarea")) {
    if(control.type==="hidden"||control.type==="checkbox")continue;
    const label=control.closest("label");
    if(label&&!label.closest(".filter-panel")&&!label.closest(".heading-year-filter")&&label.firstChild.nodeType===Node.TEXT_NODE&&!label.firstChild.textContent.includes("*")&&control.required)label.firstChild.textContent+=" *";
    if(label&&label.firstChild.nodeType===Node.TEXT_NODE){const caption=document.createElement("span");caption.className="field-caption";caption.textContent=label.firstChild.textContent;label.replaceChild(caption,label.firstChild);}
    const name=control.name.toLowerCase();
    if(name.endsWith("cpf")) {control.placeholder="000.000.000-00";control.inputMode="numeric";}
    if(name.includes("phone")) {control.placeholder="(00) 90000-0000";control.inputMode="tel";}
    if(name==="postalcode"){control.placeholder="00000-000";control.inputMode="numeric";}
    if(name==="state"||name.endsWith("rgstate"))control.placeholder="Ex.: AC";
  }
  for(const select of app.querySelectorAll('select[name$="State"]')) {
    const description=app.querySelector(`[name="${select.name.slice(0,-5)}"]`);
    if(!description)continue;
    const update=()=>{description.disabled=select.value!=="Descrição informada";description.required=select.value==="Descrição informada";};select.onchange=update;update();
  }
  for(const form of app.querySelectorAll("#student-form,#application-form")) {
    const expandedStudentForm=form.id==="student-form"&&window.matchMedia("(min-width: 1100px)").matches;
    [...form.querySelectorAll(":scope > fieldset")].forEach((fieldset,index)=>{
      const section=document.createElement("details");section.open=expandedStudentForm||index===0;
      const legend=fieldset.querySelector("legend");
      const summary=document.createElement("summary");summary.textContent=legend.textContent;legend.hidden=true;
      if(index===0 && form.id==="student-form") {
        const grid=fieldset.querySelector(".form-grid");const extra=[...grid.children].slice(2);
        const detail=document.createElement("details");detail.open=expandedStudentForm;const heading=document.createElement("summary");heading.textContent="Complementar identificação e contatos";const content=document.createElement("div");content.className="form-grid";content.append(...extra);detail.append(heading,content);grid.after(detail);
      }
      fieldset.before(section);section.append(summary,fieldset);
    });
    form.addEventListener("invalid",event=>{const section=event.target.closest("details");if(section)section.open=true;},true);
  }
  enhanceClassPickers(app);
  enhanceSubjectPicker(app);
  enhanceTagFields(app);
  enhanceResourceFields(app);
  const trackDirtyForm=event=>{const form=event.target.form;if(form&&!form.classList.contains("filter-panel")&&!form.hasAttribute("data-secondary-action"))dirtyForms.add(form);};
  app.oninput=trackDirtyForm;
  app.onchange=trackDirtyForm;
  if(route==="matriculas"){
    const {active,classes,allDestinationClasses}=window.enrollmentContext;
    for(const id of ["class-transfer-form","reenrollment-form","unit-transfer-form","invitation-form"]){
      const form=$("#"+id);if(!form)continue;
      const source=form.querySelector('[name="enrollment"]');const destination=form.querySelector('[name="destinationClass"]');const unit=form.querySelector('[name="destinationUnit"]');
      const update=()=>{const origin=active.find(item=>item.id===Number(source.value));const eligible=!origin?[]:(id==="unit-transfer-form"?allDestinationClasses.filter(item=>item.unit===Number(unit.value)&&item.available>0):classes.filter(item=>item.available>0&&item.id!==origin.schoolClass&&(id==="class-transfer-form"?item.year===origin.year:item.year!==origin.year)));
        destination.innerHTML=options(eligible.map(item=>({...item,name:`${item.yearName} / ${item.name} — ${item.available} vagas`})));destination.disabled=!eligible.length;
        enhanceClassPickers(form,{refresh:true});
        form.querySelector("button").disabled=!eligible.length;
        let notice=form.querySelector(".eligibility-notice");if(!notice){notice=document.createElement("p");notice.className="eligibility-notice";form.append(notice);}notice.textContent=!origin?"Selecione uma inscrição ativa.":!eligible.length?"Não há turma de destino com vagas para esta operação.":`${origin.studentName} — ${origin.className}`;
      };source.onchange=update;if(unit)unit.onchange=update;update();
    }
  }
  app.querySelectorAll("[data-document-history]").forEach(button=>button.onclick=async()=>{try{const versions=await request(`/api/v1/units/${currentUnit}/students/${button.dataset.student}/documents/${button.dataset.documentHistory}/versions`);const dialog=document.createElement("dialog");dialog.innerHTML=`<h2>Arquivos anteriores</h2>${versions.length?versions.map(item=>`<p><a href="${apiBase}/api/v1/units/${currentUnit}/students/${button.dataset.student}/documents/${button.dataset.documentHistory}/versions/${item.version}/download">Revisão ${item.version}: ${esc(item.fileName)}</a></p>`).join(""):"<p>Nenhum arquivo anterior preservado.</p>"}<button>Fechar</button>`;document.body.append(dialog);dialog.querySelector("button").onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();}catch(error){reportError(error);}});
  app.querySelectorAll("[data-edit-academic]").forEach(button=>button.onclick=()=>{
    const row=window.academicRows.find(item=>item.id===Number(button.dataset.editAcademic));const resource=button.dataset.resource;
    const source=$(resource==="years"?"#year-form":resource==="classes"?"#class-form":"#subject-form")||$("#class-subject-form");
    const dialog=document.createElement("dialog");dialog.className=`academic-edit-dialog${resource==="classes"?" class-edit-dialog":resource==="subjects"?" subject-edit-dialog":""}`;const form=source.cloneNode(true);form.removeAttribute("id");form.removeAttribute("hidden");
    for(const control of form.elements){if(!control.name||control.name==="evaluationModes")continue;if(resource==="classes"&&control.name==="name")control.value=row.groupName||row.name;else if(resource==="classes"&&control.name==="section")control.value=row.section||"";else if(row[control.name]!=null)control.value=row[control.name];}
    const modeValues=evaluationModeValues(row.evaluationModes||row.evaluationMode);form.querySelectorAll('[name="evaluationModes"]').forEach(input=>{if(input.hasAttribute("data-evaluation-text"))input.value=modeValues.join(", ");else input.checked=modeValues.includes(input.value);});
    if(resource==="classes"){
      const groupRows=window.academicRows.filter(item=>item.year===row.year&&normalizeName(item.groupName||item.name)===normalizeName(row.groupName||row.name));
      const variations=[...new Set(groupRows.map(item=>item.section).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
      const control=form.querySelector('[name="variations"]');if(control)control.value=variations.join(", ");
      const accompaniment=form.querySelector(".evaluation-mode-field");const classesField=form.querySelector('[name="variations"]')?.closest("label");const editFields=document.createElement("div");editFields.className="class-edit-paired-fields";
      if(accompaniment&&classesField){accompaniment.classList.add("class-edit-accompaniment");classesField.classList.add("class-edit-variations");editFields.append(accompaniment,classesField);form.insertBefore(editFields,form.querySelector(".actions"));}
      const heading=document.createElement("header");heading.className="class-edit-heading";heading.innerHTML=`<span class="class-edit-mark" aria-hidden="true">${icons.edit}</span><div><strong id="class-edit-title">Editar turma</strong><small>${esc(row.yearName||"Ano letivo")} · ${esc(row.groupName||row.name)}</small></div>`;heading.setAttribute("aria-labelledby","class-edit-title");dialog.setAttribute("aria-labelledby","class-edit-title");dialog.append(heading);
      form.classList.add("class-edit-form");
    }else if(resource==="subjects"){
      form.classList.remove("subject-form");form.classList.add("subject-edit-form");
      const heading=document.createElement("header");heading.className="subject-form-heading";heading.innerHTML=`<div><strong id="subject-edit-title">Editar matéria</strong><small id="subject-edit-description">${esc(row.className||"Atualize os dados e o acompanhamento da matéria.")}</small></div><button type="button" class="icon-action" data-close-subject-dialog aria-label="Fechar">${icons.close}</button>`;dialog.setAttribute("aria-labelledby","subject-edit-title");dialog.setAttribute("aria-describedby","subject-edit-description");dialog.append(heading);
      const submit=form.querySelector('button[type="submit"]');let cancel=form.querySelector(".modal-cancel");if(!cancel){cancel=document.createElement("button");cancel.type="button";cancel.className="button-secondary modal-cancel";cancel.textContent="Cancelar";}const fields=document.createElement("div");fields.className="subject-edit-fields";
      const sourceFields=form.querySelector(".subject-form-fields");
      if(sourceFields){fields.append(...sourceFields.children);sourceFields.replaceWith(fields);}else form.prepend(fields);
      if(submit){submit.replaceChildren("Salvar alterações");const actions=form.querySelector(".subject-form-actions")||document.createElement("div");actions.className="actions subject-edit-actions";actions.replaceChildren(cancel,submit);if(!actions.isConnected)form.append(actions);}
    }else if(resource==="years"){
      dialog.classList.add("year-create-dialog");
      const heading=document.createElement("header");heading.className="year-dialog-heading";heading.innerHTML=`<div><strong id="year-edit-title">Editar ano letivo</strong><small>Ano ${esc(row.name)}</small></div><button type="button" class="icon-action" data-close-year-dialog aria-label="Fechar">${icons.close}</button>`;dialog.setAttribute("aria-labelledby","year-edit-title");dialog.append(heading);
      const actions=form.querySelector(".actions");if(actions){actions.classList.add("year-dialog-actions");const hints=document.createElement("span");hints.className="year-dialog-hints";hints.setAttribute("aria-hidden","true");hints.innerHTML="<kbd>Enter</kbd> salvar <kbd>Esc</kbd> cancelar";actions.prepend(hints);const yearCancel=form.querySelector(".modal-cancel");if(yearCancel)actions.insertBefore(yearCancel,actions.querySelector('button[type="submit"]'));}
    }
    if(resource!=="subjects")(form.querySelector('button[type="submit"]')||form.querySelector(".actions > button:not([type])"))?.replaceChildren("Salvar alterações");
    const cancel=form.querySelector(".modal-cancel");if(cancel)cancel.onclick=()=>dialog.close();
    dialog.querySelector("[data-close-year-dialog]")?.addEventListener("click",()=>dialog.close());
    dialog.querySelector("[data-close-subject-dialog]")?.addEventListener("click",()=>dialog.close());
    dialog.append(form);document.body.append(dialog);if(resource==="subjects")enhanceClassPickers(dialog,{refresh:true});dialog.onclose=()=>dialog.remove();
    form.onsubmit=async event=>{event.preventDefault();try{const data=new FormData(form);const raw=Object.fromEntries(data);for(const field of ["minGrade","minAttendance","year","capacity","schoolClass","teacher"])if(field in raw)raw[field]=raw[field]===""?null:Number(raw[field]);if(form.querySelector("[data-evaluation-modes],[data-evaluation-text]")){const evaluationModes=formEvaluationModes(form,data);if(evaluationModes.length<2)throw new Error("Selecione pelo menos duas formas de acompanhamento.");raw.evaluationModes=evaluationModes;delete raw.evaluationMode;}if(resource==="classes"){raw.variations=parseVariations(raw.variations);delete raw.hasVariations;}await request(`/api/v1/units/${currentUnit}/academic/${resource}/${row.id}`,{method:"PUT",body:JSON.stringify(raw)});dialog.close();toast("Cadastro atualizado.");await render();}catch(error){reportError(error);}};
    showRoutedDialog(dialog,"modal",`editar-academico-${row.id}`);
  });
  app.querySelectorAll("[data-delete-subject]").forEach(button=>button.onclick=async()=>{
    if(!await confirmActionDialog({title:"Excluir matéria",message:`Excluir a matéria <strong>${esc(button.dataset.name||"")}</strong>? Registros vinculados serão removidos.`}))return;
    try{await request(`/api/v1/units/${currentUnit}/academic/subjects/${button.dataset.deleteSubject}`,{method:"DELETE"});lastFormView=null;pendingFormView=null;toast("Matéria excluída.");await render();}catch(error){reportError(error);}
  });
  app.querySelectorAll("[data-delete-class]").forEach(button=>button.onclick=async()=>{
    if(!confirm(`Excluir a turma "${button.dataset.name}"? A ação só será permitida se não houver matrículas; matérias sem participantes serão removidas.`))return;
    try{await request(`/api/v1/units/${currentUnit}/academic/classes/${button.dataset.deleteClass}`,{method:"DELETE"});lastFormView=null;pendingFormView=null;toast("Turma excluída.");location.hash="turmas";await render();}catch(error){reportError(error);}
  });
  app.querySelectorAll("[data-delete-year]").forEach(button=>button.onclick=async()=>{
    const dialog=document.createElement("dialog");
    dialog.className="confirm-year-dialog";
    dialog.setAttribute("aria-labelledby","delete-year-title");
    dialog.innerHTML=`<header class="confirm-year-heading"><div><strong id="delete-year-title">Excluir ano letivo</strong><small>${esc(button.dataset.name||"")}</small></div><button type="button" class="icon-action" data-close aria-label="Fechar">${icons.close}</button></header><div class="confirm-year-body"><strong>Excluir o ano letivo ${esc(button.dataset.name||"")}?</strong><p>Permitido apenas se não houver turmas, matrículas ou inscrições vinculadas.</p></div><form class="confirm-year-actions"><span class="confirm-year-hints" aria-hidden="true"><kbd>Enter</kbd> confirmar <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary" data-cancel>Cancelar</button><button type="submit" class="confirm-year-delete">Excluir ano</button></form>`;
    document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    dialog.querySelectorAll("[data-close],[data-cancel]").forEach(control=>control.addEventListener("click",()=>{if(alternate&&control.hasAttribute("data-cancel"))answer="alternate";dialog.close();}));
    dialog.querySelector("form").onsubmit=async event=>{
      event.preventDefault();
      try{await request(`/api/v1/units/${currentUnit}/academic/years/${button.dataset.deleteYear}`,{method:"DELETE"});dialog.close();lastFormView=null;pendingFormView=null;toast("Ano letivo excluído.");await render();}catch(error){reportError(error);}
    };
    dialog.showModal();
    dialog.querySelector("[data-cancel]")?.focus({preventScroll:true});
  });
  app.querySelectorAll("[data-edit-guardian]").forEach(button=>button.onclick=()=>{const guardian=window.participantGuardians.find(item=>item.id===Number(button.dataset.editGuardian));const form=$("#guardian-link-form");if(!guardian||!form)return;form.reset();form.elements.person.value=guardian.id;form.elements.relationship.value=guardian.relationship;form.elements.priority.value=guardian.priority;for(const field of ["legalResponsible","authorizedPickup","livesWithStudent"])form.elements[field].checked=guardian[field];$("#student-guardian-title").textContent="Revisar vínculo";guardianDialog?.showModal();});
  app.querySelectorAll("[data-expectation]").forEach(button=>button.onclick=async()=>{const status=button.dataset.status;const dispensa=status==="Dispensado";const notes=await confirmActionDialog({title:dispensa?"Registrar dispensa":"Registrar pendência",message:"Registre a situação deste documento obrigatório.",reason:dispensa?"Motivo da dispensa":"Motivo da pendência",requiredReason:dispensa,confirmLabel:"Registrar",primary:true});if(notes===null)return;try{await request(`/api/v1/units/${currentUnit}/students/${button.dataset.student}/document-expectations`,{method:"PUT",body:JSON.stringify({requirement:Number(button.dataset.expectation),status,notes})});toast(status==="Dispensado"?"Dispensa registrada.":"Pendência registrada.");await render();}catch(error){reportError(error);}});
  app.querySelectorAll("[data-application-documents]").forEach(button=>button.onclick=async()=>{try{
    const id=button.dataset.applicationDocuments;const documents=await request(`/api/v1/units/${currentUnit}/enrollment-applications/${id}/documents`);const canManageDocuments=hasPermission("documents.manage");const required=canManageDocuments?await request(`/api/v1/units/${currentUnit}/required-documents`):[];
    const documentItems=documents.map(doc=>`<article class="application-document-item"><div><strong>${esc(doc.documentType)}</strong><small>${esc(doc.status)}${doc.fileName?` · ${esc(doc.fileName)}`:" · Sem arquivo"}${doc.notes?` · ${esc(doc.notes)}`:""}</small></div>${doc.fileName?`<a href="${apiBase}/api/v1/units/${currentUnit}/enrollment-applications/${id}/documents/${doc.id}/download">Baixar</a>`:""}</article>`).join("");
    const documentForm=canManageDocuments?`<form id="application-document-form"><div class="application-document-fields"><label>Tipo *<select name="documentType" required>${required.filter(item=>item.active).map(item=>`<option>${esc(item.name)}</option>`).join("")}<option>Outro</option></select></label><label>Situação<select name="status"><option>Entregue</option><option>Validado</option><option>Dispensado</option></select></label><label class="application-document-notes">Observação<input name="notes" type="text" placeholder="Opcional ou justificativa"></label>${fileField("file","Arquivo",{required:false,accept:".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"})}</div><div class="actions application-document-actions"><span class="application-document-hints" aria-hidden="true"><kbd>Enter</kbd> salvar <span>·</span> <kbd>Esc</kbd> fechar</span><button type="button" class="button-secondary" data-cancel>Fechar</button><button type="submit">Salvar</button></div></form>`:`<div class="actions application-document-actions"><button type="button" class="button-secondary" data-cancel>Fechar</button></div>`;
    const dialog=document.createElement("dialog");dialog.className="document-dialog application-document-dialog";dialog.setAttribute("aria-labelledby","application-document-title");dialog.innerHTML=`<header class="application-document-heading"><div><strong id="application-document-title">Documentos da inscrição</strong><small>Conferência de arquivos · até 10 MB</small></div><button type="button" class="icon-action" data-close-application-documents aria-label="Fechar">${icons.close}</button></header><div class="application-document-list">${documentItems||`<div class="application-document-empty">${icons.document}<span>Nenhum documento anexado</span></div>`}</div>${documentForm}`;
    document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.onclick=event=>{if(event.target===dialog)dialog.close();};dialog.querySelectorAll("[data-cancel],[data-close-application-documents]").forEach(control=>control.addEventListener("click",()=>dialog.close()));
    const form=dialog.querySelector("#application-document-form");
    if(form){const notesField=form.elements.notes;const file=form.elements.file;const fileLabel=form.querySelector("[data-file-label]");const updateDocumentFields=()=>{const dispensed=form.elements.status.value==="Dispensado";notesField.required=dispensed;file.required=!dispensed;if(fileLabel)fileLabel.textContent=dispensed?"Arquivo":"Arquivo *";};form.elements.status.addEventListener("change",updateDocumentFields);updateDocumentFields();form.onsubmit=async event=>{event.preventDefault();try{if(file.files?.[0]?.size>10*1024*1024)throw new Error("O limite é 10 MB por arquivo. Envie um arquivo menor.");await request(`/api/v1/units/${currentUnit}/enrollment-applications/${id}/documents`,{method:"POST",body:new FormData(form)});dialog.close();toast("Documento da inscrição registrado.");await render();}catch(error){reportError(error);}};}
    dialog.showModal();
  }catch(error){reportError(error);}});
  app.querySelectorAll("[data-person-roles]").forEach(button=>button.onclick=async()=>{try{const id=button.dataset.personRoles;const roles=await request(`/api/v1/units/${currentUnit}/people/${id}/roles`);const dialog=document.createElement("dialog");dialog.innerHTML=`<h2>Papéis da mesma pessoa</h2><p>Adicionar um papel mantém a identidade e os vínculos existentes.</p><form>${personRoleOptions.map(role=>`<label><input type="checkbox" name="role" value="${role}" ${roles.includes(role)?"checked disabled":""}>${role==="Aluno"?"Participante":role}</label>`).join("")}<button>Adicionar papéis selecionados</button><button type="button" data-cancel>Fechar</button></form>`;document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{await request(`/api/v1/units/${currentUnit}/people/${id}/roles`,{method:"PUT",body:JSON.stringify({roles:new FormData(event.target).getAll("role")})});dialog.close();toast("Papéis vinculados à mesma pessoa.");await render();}catch(error){reportError(error);}};dialog.showModal();}catch(error){reportError(error);}});
  const inlineItem=$("#inline-item");
  if(inlineItem)inlineItem.onclick=()=>{const dialog=document.createElement("dialog");dialog.className="inline-item-dialog";dialog.innerHTML=`<form>${input("code","Código","text",false,'readonly placeholder="Gerado automaticamente"')}${input("name","Material")}<label>Unidade de medida *<select name="measure" required>${measureUnits.map(unit=>`<option>${esc(unit)}</option>`).join("")}</select></label><label>Destinação<select name="audience"><option>Para alunos</option><option>Uso interno</option><option>Geral</option></select></label><label><input type="checkbox" name="hasVariations" data-variations-toggle> Este material possui variações</label>${stockVariationsEditor([],true)}<button>Salvar material</button><button type="button" data-cancel>Cancelar</button></form>`;document.body.append(dialog);enhanceTagFields(dialog);bindVariationFields(dialog);dialog.onclose=()=>dialog.remove();dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();dialog.querySelector("form").dataset.noReturn="true";dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(event.target));const payload={code:"",name:raw.name,measure:raw.measure,audience:raw.audience||"Para alunos",variations:raw.hasVariations==="on"?parseVariations(raw.variations):[]};const item=await request(`/api/v1/units/${currentUnit}/stock/items`,{method:"POST",body:JSON.stringify(payload)});const codeField=event.target.elements.code;if(item?.code)codeField.value=item.code;const select=$('#movement-form [name="item"]');select.add(new Option(`${item.name} (${item.measure})`,item.id,true,true));$("#movement-form button").disabled=false;const submit=event.target.querySelector('button:not([type])');if(submit){submit.disabled=true;submit.textContent="Material cadastrado";}toast("Material cadastrado. Continue o movimento.");}catch(error){reportError(error);}};dialog.showModal();};
  const movement=$("#movement-form");
  if(movement){
    const type=movement.elements.recipientType;const purpose=movement.elements.purpose;const person=movement.elements.person;const reference=movement.elements.recipientReference;
    const update=()=>{const distribution=purpose.value==="Distribuição";$("#distribution-fields").hidden=!distribution;person.required=distribution&&type.value==="Pessoa";reference.required=distribution&&type.value!=="Pessoa";$("#distribution-person").hidden=type.value!=="Pessoa";$("#distribution-reference").hidden=type.value==="Pessoa";if(distribution)movement.elements.direction.value="Saída";};
    type.onchange=update;purpose.onchange=update;update();
  }
  const uniformForm=$("#uniform-form");
  if(uniformForm){
    document.querySelectorAll("[data-close-uniform]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
    const itemField=uniformForm.querySelector('[name="item"]'),sizeList=$("#uniform-size-options");
    const stock=JSON.parse(uniformForm.dataset.stockItems||"[]");
    const allSizes=[...new Set(stock.flatMap(entry=>entry.variations||[]))];
    const updateSizes=()=>{if(!sizeList)return;const linked=stock.find(entry=>normalizeName(entry.name)===normalizeName(itemField.value));const sizes=itemField.value.trim()?(linked?.variations||[]):allSizes;sizeList.innerHTML=[...new Set(sizes)].map(size=>`<option value="${esc(size)}"></option>`).join("");};
    itemField.oninput=updateSizes;itemField.onchange=updateSizes;updateSizes();
    uniformForm.querySelectorAll("[data-uniform-pick]").forEach(select=>select.onchange=()=>{const field=uniformForm.querySelector(`[name="${select.dataset.uniformPick}"]`);if(field)field.value=select.value;if(select.dataset.uniformPick==="item")updateSizes();});
  }
  const uniformSwapForm=$("#uniform-swap-form");
  if(uniformSwapForm){
    const stock=JSON.parse(uniformSwapForm.dataset.stockItems||"[]");
    const itemField=uniformSwapForm.querySelector('[name="item"]'),sizeList=$("#uniform-swap-size-options");
    const updateSizes=()=>{if(!sizeList)return;const linked=stock.find(entry=>normalizeName(entry.name)===normalizeName(itemField.value));sizeList.innerHTML=[...new Set(linked?.variations||[])].map(size=>`<option value="${esc(size)}"></option>`).join("");};
    itemField.oninput=updateSizes;itemField.onchange=updateSizes;
    document.querySelectorAll("[data-uniform-swap]").forEach(button=>button.onclick=()=>{if(button.disabled)return;const dialog=$("#uniform-swap-dialog");if(!dialog)return;uniformSwapForm.dataset.uniform=button.dataset.uniformSwap;itemField.value=button.dataset.item;uniformSwapForm.querySelector('[name="size"]').value=button.dataset.size;uniformSwapForm.querySelector('[name="quantity"]').value=button.dataset.quantity;updateSizes();showRoutedDialog(dialog,"modal",`editar-uniforme-${button.dataset.uniformSwap}`);itemField.focus();});
    document.querySelectorAll("[data-close-uniform-swap]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
    uniformSwapForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(uniformSwapForm));const linked=stock.find(entry=>normalizeName(entry.name)===normalizeName(String(raw.item||"")));if(!linked)throw new Error("Selecione um item existente no estoque.");if(!(linked.variations||[]).some(size=>normalizeName(size)===normalizeName(String(raw.size||""))))throw new Error("Selecione um tamanho disponível no estoque para este item.");await request(`/api/v1/units/${currentUnit}/uniforms/${uniformSwapForm.dataset.uniform}`,{method:"PUT",body:JSON.stringify({item:raw.item,size:raw.size,quantity:Number(raw.quantity)})});$("#uniform-swap-dialog")?.close();toast("Uniforme alternado.");await render();}catch(error){reportError(error);}};
  }
  document.querySelectorAll("[data-uniform-delete]").forEach(button=>button.onclick=async()=>{if(button.disabled||!await confirmActionDialog({title:"Excluir solicitação",message:`Tem certeza que deseja excluir a solicitação de uniforme de <strong>${esc(button.dataset.name||"")}</strong>? Essa ação não pode ser desfeita.`,confirmLabel:"Excluir solicitação",closable:false,stock:true,uniform:true,details:`<div class="confirm-stock-details"><span>Item <strong>${esc(button.dataset.item||"")} (${esc(button.dataset.size||"")})</strong></span><span>Quantidade <strong>${esc(button.dataset.quantity||"")} ${Number(button.dataset.quantity)===1?"unidade":"unidades"}</strong></span></div>`}))return;button.disabled=true;try{await request(`/api/v1/units/${currentUnit}/uniforms/${button.dataset.uniformDelete}`,{method:"DELETE"});toast("Solicitação de uniforme excluída.");await render();}catch(error){if(error.status===404){toast("A solicitação já foi removida. A lista foi atualizada.");await render();}else{button.disabled=false;reportError(error);}}});
  bindVariationFields(app);
  const categoryField=$('#person-form [name="category"]');
  if(categoryField){const birthField=$('#person-form [name="birth"]'),ageNote=$("#person-age-note");const update=()=>{const isProfessor=categoryField.value==="Professor";$("#education-field").hidden=!isProfessor;const age=ageFromBirth(birthField.value);birthField.setCustomValidity(isProfessor&&(age===null||age<16)?"Professor ou educador deve ter pelo menos 16 anos.":"");ageNote.hidden=!isProfessor;};categoryField.onchange=update;birthField.oninput=update;birthField.onchange=update;update();}
  const diaryFilter=$("#diary-filter");
  if(diaryFilter)diaryFilter.addEventListener("change",event=>{
    if(event.target.name==="hadClass")return;
    const query=new URLSearchParams(new FormData(diaryFilter));
    query.delete("hadClass");
    if(event.target.name==="class"){query.delete("subject");dismissedDiarySubject="";}
    if(canLeave()){dirtyForms.clear();location.hash=`diario?${query}`;}
  });
  for(const form of app.querySelectorAll("form")) {
    if(form.classList.contains("filter-panel"))continue;
    if(form.id==="educator-form")continue;
    for(const select of form.querySelectorAll("select[required]")) {
      if(select.name==="subjectId"&&["lesson-plan-form","schedule-form"].includes(form.id))continue;
      if(![...select.options].some(option=>option.value)) {
        const notice=document.createElement("p");notice.className="notice";notice.textContent=`Não há opções disponíveis em ${select.closest("label")?.firstChild.textContent.trim() || "este campo"}. Cadastre o vínculo necessário antes de continuar.`;
        form.before(notice);form.querySelectorAll('button[type="submit"],button:not([type])').forEach(button=>button.disabled=true);
      }
    }
  }
  for(const form of app.querySelectorAll("#unit-form,#year-form,#class-form,#item-form,#application-form")) {
    if(form.closest("dialog"))continue;
    const block=document.createElement("details");block.open=params().has("new")||params().has("edit");
    const title=document.createElement("summary");title.textContent="Cadastrar / complementar";
    form.before(block);block.append(title,form);
    form.addEventListener("invalid",()=>{block.open=true;},true);
  }
  const resolutions={almoxarifado:["almoxarifado?tab=materiais&new=1","Cadastrar material"],matriculas:["alunos?new=1","Cadastrar participante"],disciplinas:["turmas?new=1","Cadastrar turma"]};
  const dependencyForms={almoxarifado:"#movement-form",matriculas:"#enrollment-form",disciplinas:"#subject-form"};
  if(app.querySelector(`${dependencyForms[route]||"#no-dependency"} button:disabled`)&&resolutions[route]){const [href,text]=resolutions[route];const link=document.createElement("a");link.className="dependency-action";link.href="#"+href;link.textContent=text;app.querySelector(".page-heading").after(link);}
  for(const id of ["class-transfer-form","reenrollment-form","unit-transfer-form","invitation-form"]) {
    const form=$("#"+id);if(!form)continue;
    const notices=[];let previous=form.previousElementSibling;while(previous?.classList.contains("notice")){notices.unshift(previous);previous=previous.previousElementSibling;}
    const section=document.createElement("details");const title=document.createElement("summary");title.textContent=form.querySelector("button").textContent;form.before(section);section.append(title,...notices,form);
    if(params().get("operation")===id){section.open=true;const source=form.querySelector('[name="enrollment"]');source.value=params().get("enrollment")||"";source.onchange?.();}
  }
  for(const form of app.querySelectorAll("form.panel:not(.filter-panel)")) {
    const buttons=[...form.querySelectorAll(":scope > button")];
    if(buttons.length){const actions=document.createElement("div");actions.className="form-actions";buttons[0].before(actions);actions.append(...buttons);}
  }
  for(const form of app.querySelectorAll("form")) {
    const original=form.onsubmit;if(!original)continue;
    form.onsubmit=async event=>{event.preventDefault();if(form.dataset.saving)return;form.dataset.saving="true";const buttons=[...form.querySelectorAll('button:not([type]),button[type="submit"]')];const states=buttons.map(button=>button.disabled);buttons.forEach(button=>button.disabled=true);try{await original(event);}finally{delete form.dataset.saving;buttons.forEach((button,index)=>button.disabled=states[index]);}};
  }
}

$("#unit-picker").onchange=async event=>{
  if(!canLeave()){event.target.value=currentUnit;return;}
  const unit=Number(event.target.value);
  try {
    auth=await request("/api/v1/auth/select-unit",{method:"POST",body:JSON.stringify({unit})});
    dirtyForms.clear();currentUnit=unit;localStorage.setItem("asu-unit",currentUnit);
    const state=resolveRoute();
    history.replaceState(null,"",routePath(state.route,new URLSearchParams(),state.nested));activeUrl=currentUrl();
    toast("Unidade alterada. Selecione o registro nesta unidade.");render();
  } catch(error) { event.target.value=currentUnit; reportError(error); }
};
const handleRouteLocationChange = () => {
  setNavOpen(false);
  closeAccountMenu();
  if(location.hash.startsWith("#access_token=")||location.hash.startsWith("#error="))return;
  if(location.hash&&!resolveRoute().recognized)return;
  if(!canLeave()){history.replaceState(null,"",activeUrl);return;}
  canonicalizeRouteUrl();
  if(routedDialog&&routedDialog.url!==currentUrl())routedDialog.dialog.close();
  activeUrl=currentUrl();
  render();
};
window.addEventListener("hashchange",handleRouteLocationChange);
window.addEventListener("popstate",handleRouteLocationChange);
document.addEventListener("click",event=>{
  const row=event.target.closest?.("[data-switch-unit]");
  if(!row)return;
  const picker=$("#unit-picker");
  if(!picker||String(picker.value)===row.dataset.switchUnit)return;
  picker.value=row.dataset.switchUnit;picker.dispatchEvent(new Event("change"));
});
document.addEventListener("keydown",event=>{
  if(event.key!=="Enter"&&event.key!==" ")return;
  const row=event.target.closest?.("[data-switch-unit]");
  if(row){event.preventDefault();row.click();}
});
document.addEventListener("click",event=>{
  const anchor=event.target.closest?.("a[href]");
  if(!anchor||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||anchor.target||anchor.hasAttribute("download"))return;
  const target=new URL(anchor.href,location.href);
  if(target.origin!==location.origin)return;
  const state=resolveRoute(target);
  if(!state.recognized)return;
  event.preventDefault();
  if(!canLeave())return;
  navigateRoute(state.route,state.query,state.nested);
});
window.addEventListener("beforeunload",event=>{if(dirtyForms.size){event.preventDefault();event.returnValue="";}});
const updateClock=()=>{const clock=$("#system-clock");if(clock)clock.textContent=new Date().toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});};
updateClock();setInterval(updateClock,30000);
async function consumeMagicLink() {
  const raw=location.hash.slice(1);
  if(!raw) return false;
  const values=new URLSearchParams(raw);
  const accessToken=values.get("access_token");
  if(!accessToken) {
    if(values.get("error")) {
      toast(values.get("error_description")||"Link de acesso inválido. Solicite um novo link ou entre com código.");
      history.replaceState(null,"",routePath("entrar"));activeUrl=currentUrl();
    }
    return false;
  }
  const refreshToken=values.get("refresh_token");
  const expiresIn=Number(values.get("expires_in")||3600);
  history.replaceState(null,"",routePath("inicio"));activeUrl=currentUrl();
  try {
    auth=await request("/api/v1/auth/magic",{method:"POST",body:JSON.stringify({accessToken,refreshToken,expiresIn})});
    toast("Acesso confirmado.");
    return true;
  } catch(error) { reportError(error); return false; }
}
initShell();
async function bootstrap() {
  restoreLoginChallenge();
  try {
    if(!(await consumeMagicLink())) auth=await request("/api/v1/auth/me");
    if(auth){ clearLoginChallenge(); if(auth.selectedUnit) currentUnit=Number(auth.selectedUnit)||currentUnit; }
  } catch(error) { auth=null; }
  authLoading=false;
  render();
}
bootstrap();
