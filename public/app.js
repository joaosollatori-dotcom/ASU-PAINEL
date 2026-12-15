"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value = "") => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const appVersion = new URL(document.currentScript.src).searchParams.get("v");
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
const offlineSessionKey = "now-offline-session";
const offlineSessionLifetime = 24 * 60 * 60 * 1000;
const savedDataMessage = "Exibindo dados salvos — reconecte para atualizar";
const partialDataMessage = "Alguns dados desta tela estão indisponíveis. Reconecte para atualizar.";
let networkReads = null;
let routeReads = null;
let shellConnectionFailed = false;
let showingSavedData = false;
let showingPartialData = false;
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
const coarsePointer = window.matchMedia("(pointer: coarse)");
const standaloneMedia = window.matchMedia("(display-mode: standalone)");
const visitKey = "now-visit-count";
const installDismissedKey = "now-install-dismissed";
let installEvent = null;
let mobileVisitCounted = false;
const isMobileSurface = () => mobileMedia.matches && (coarsePointer.matches || navigator.maxTouchPoints > 0);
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
  if (history.state?.mobileDesktopOnlyRedirect && state.hashRoute && state.route === "inicio" &&
      !state.query.size && mobileRouteScope()) return;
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
  const born=new Date(`${birth}T00:00:00Z`);
  if(Number.isNaN(born.getTime())||born.toISOString().slice(0,10)!==birth)return null;
  const today=new Date();
  let age=today.getUTCFullYear()-born.getUTCFullYear();
  const month=today.getUTCMonth()-born.getUTCMonth();
  if(month<0||(month===0&&today.getUTCDate()<born.getUTCDate()))age-=1;
  return age>=0&&age<=125?age:null;
};
const participantAge = person => person.birth ? ageFromBirth(person.birth)
  : Number.isInteger(person.age) && person.age>=0 && person.age<=125 ? person.age : null;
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
function exportTableCsv(table,filename) {
  if(!table)return;
  const rows=[...table.rows].filter(row=>!row.querySelector("td[colspan]")).map(row=>[...row.cells].map(cell=>`"${String(cell.innerText||"").trim().replaceAll('"','""')}"`).join(";"));
  const blob=new Blob([`\uFEFF${rows.join("\r\n")}`],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;link.download=`${filename}.csv`;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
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
// A folha nativa de compartilhamento exige um arquivo gerado antes de o gesto
// de toque expirar. Carregue o módulo ao abrir a prévia, sem enviar dados.
async function preparePdfShare(form, rows, headers, subtitle) {
  if (!navigator.share || !navigator.canShare || !rows.length) return;
  const tip=form.querySelector(".print-pdf-tip");
  const makeFile=bytes=>new File([bytes],"relatorio-now.pdf",{type:"application/pdf"});
  try {
    if (!navigator.canShare({files:[makeFile("%PDF-1.4")]})) return;
    const {reportPdf}=await import("/pdf-document.js");
    if (!form.isConnected) return;
    const button=document.createElement("button");
    button.type="button";
    button.className="button-secondary print-share";
    button.textContent="Compartilhar PDF";
    button.disabled=form.querySelector('[type="submit"]').disabled;
    tip.before(button);
    tip.hidden=true;
    button.onclick=async()=>{
      button.disabled=true;
      const settings=Object.fromEntries(new FormData(form));
      const selected=[...form.querySelectorAll('[name="columns"]:checked')].map(input=>Number(input.value));
      try {
        const title=settings.title.trim() || "Documento";
        const bytes=reportPdf({...settings,title,subtitle,rows:rows.map(row=>selected.map(index=>[
          headers[index],row.cells[index]?.textContent.trim() || "—"
        ]))});
        const files=[makeFile(bytes)];
        if (!navigator.canShare({files})) {
          tip.hidden=false;
          return;
        }
        await navigator.share({title,files});
      } catch (error) {
        if (error.name!=="AbortError") tip.hidden=false;
      } finally {
        button.disabled=false;
      }
    };
  } catch {
    // A impressão do sistema continua disponível se o navegador não aceitar PDFs.
    tip.hidden=false;
  }
}

function openPrintDialog(defaults={}) {
  if(document.querySelector(".print-dialog[open]"))return;
  const tables=[...document.querySelectorAll("#app table")];
  const table=tables.length===1?tables[0]:null;
  const headers=table?[...table.querySelectorAll("thead th")].map(header=>header.textContent.trim()):[];
  const tableSignature=headers.join("\u241f");
  document.querySelectorAll("#app table[data-print-target]").forEach(item=>item.removeAttribute("data-print-target"));
  const canChooseColumns=Boolean(table&&headers.length&&defaults.columns!==false);
  const rows=table?[...table.querySelectorAll("tbody tr")].filter(row=>!row.hidden&&row.querySelector("td")&&!row.querySelector("td[colspan]")&&!row.classList.contains("empty-row")):[];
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
  const mobile=document.body.classList.contains("mobile-shell-active");
  let sampleIndex=0;
  if(mobile){
    // A prévia e os ajustes rolam juntos. As ações continuam fora dessa área.
    const pane=document.createElement("div");
    pane.className="print-mobile-content";
    const options=document.createElement("details");
    options.innerHTML="<summary>Ajustar impressão</summary>";
    const preview=form.querySelector(".print-preview");
    const actions=form.querySelector(".print-config-actions");
    pane.append(form.elements.orientation.closest("label"),preview,options);
    options.append(form.querySelector(".print-config-main"));
    actions.before(pane);
    actions.querySelector(".print-dialog-hints").remove();
    actions.insertAdjacentHTML("afterbegin",'<p class="print-pdf-tip">Para compartilhar, toque em Imprimir e escolha Salvar como PDF, se disponível.</p>');
    if(canChooseColumns) void preparePdfShare(form,rows,headers,`${units.find(unit=>unit.id===currentUnit)?.name||'NOW'} · ${printDate} · ${printTime}`);
    if(canChooseColumns&&rows.length>1){
      preview.insertAdjacentHTML("beforeend",'<div class="print-sample-nav"><button type="button" class="button-secondary" data-prev-row>Anterior</button><span aria-live="polite"></span><button type="button" class="button-secondary" data-next-row>Próximo</button></div>');
      preview.querySelector("[data-prev-row]").onclick=()=>{sampleIndex--;updatePreview();};
      preview.querySelector("[data-next-row]").onclick=()=>{sampleIndex++;updatePreview();};
    }
  }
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
      if(mobile){
        const row=rows[sampleIndex];
        const fields=selected.map(index=>`<div><dt>${esc(headers[index])}</dt><dd>${esc(row?.cells[index]?.textContent.trim()||"—")}</dd></div>`).join("");
        preview.querySelector(".print-sheet-table").innerHTML=!row?"Nenhum registro encontrado.":fields?`<dl class="print-sample">${fields}</dl>`:"Selecione uma coluna em Ajustar impressão.";
        const nav=form.querySelector(".print-sample-nav");
        if(nav){
          nav.querySelector("span").textContent=`${sampleIndex+1} de ${rows.length}`;
          nav.querySelector("[data-prev-row]").disabled=sampleIndex===0;
          nav.querySelector("[data-next-row]").disabled=sampleIndex===rows.length-1;
        }
        form.querySelectorAll('[type="submit"],.print-share').forEach(button=>button.disabled=!selected.length);
      }else{
        dialog.querySelectorAll(".print-sheet-row").forEach(row=>[...row.children].forEach((cell,index)=>cell.hidden=!selected.includes(index)));
        dialog.querySelectorAll(".print-sheet-row").forEach(row=>row.style.setProperty("--preview-columns",Math.max(1,selected.length)));
      }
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
  if(!mobile)form.elements.title.focus({preventScroll:true});
}
const planStatusLabels={RASCUNHO:"Rascunho",ENVIADO:"Enviado",EM_ANALISE:"Em análise",APROVADO:"Aprovado",DEVOLVIDO:"Devolvido",ARQUIVADO:"Arquivado"};
const planLevelLabels={ANNUAL:"Anual",PERIOD:"Período",MONTHLY:"Mensal",WEEKLY:"Semanal",LESSON:"Aula"};

function printLessonPlan(plan) {
  if(!plan)return;
  const multiline=value=>esc(value||"—").replace(/\n/g,"<br>");
  const reference=[plan.referenceStart?formatDate(plan.referenceStart):"",plan.referenceEnd?formatDate(plan.referenceEnd):""].filter(Boolean).join(" – ")||"—";
  const area=document.createElement("section");
  area.className="plan-print";
  area.innerHTML=`<header><h1>${esc(plan.title)}</h1><p>${esc(planLevelLabels[plan.level]||plan.level||"Aula")} · ${esc(planStatusLabels[plan.status]||plan.status)}</p></header><dl class="plan-print-grid"><dt>Turma</dt><dd>${esc(plan.className||"—")}${plan.section?` · ${esc(plan.section)}`:""}</dd><dt>Matéria</dt><dd>${esc(plan.subjectName||"—")}</dd><dt>Educador</dt><dd>${esc(plan.teacherName||"—")}</dd><dt>Data da aula</dt><dd>${plan.scheduledOn?esc(formatDate(plan.scheduledOn)):"—"}</dd><dt>Referência</dt><dd>${esc(reference)}</dd><dt>Objetivo</dt><dd>${multiline(plan.objective)}</dd><dt>Habilidades BNCC</dt><dd>${multiline((plan.bnccSkills||[]).join(" · "))}</dd><dt>Metodologia</dt><dd>${multiline(plan.methodology)}</dd><dt>Atividades</dt><dd>${multiline(plan.activities)}</dd><dt>Observações</dt><dd>${multiline(plan.notes)}</dd></dl>`;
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

class OfflineReadError extends Error {}

function readOfflineSession() {
  try { return JSON.parse(localStorage.getItem(offlineSessionKey)); }
  catch { return null; }
}

function availableOfflineSession() {
  if (apiBase !== location.origin) return null;
  const saved = readOfflineSession();
  if (!saved?.auth?.userId || !saved.key) return null;
  if (Date.now() - saved.savedAt <= offlineSessionLifetime) return saved;
  forgetOfflineSession();
  return null;
}

function forgetOfflineSession() {
  const previous = readOfflineSession();
  try { localStorage.removeItem(offlineSessionKey); } catch {}
  if (previous?.key && "caches" in window) {
    void caches.delete(`now-api-${previous.key}`).catch(() => {});
  }
  responseCache.clear();
  unitsLoadedAt = 0;
}

function rememberOfflineSession(session, newLogin = false) {
  if (!session?.userId || apiBase !== location.origin || !crypto.randomUUID) return;
  const previous = readOfflineSession();
  const scope = ({userId, selectedUnit, permissions, profiles, units, classes}) =>
    JSON.stringify([userId, selectedUnit, permissions, profiles, units, classes]);
  const sameScope = previous?.auth && Date.now() - previous.savedAt <= offlineSessionLifetime &&
    scope(previous.auth) === scope(session);
  if (previous && (newLogin || !sameScope)) forgetOfflineSession();
  const key = !newLogin && sameScope ? previous.key : crypto.randomUUID();
  try { localStorage.setItem(offlineSessionKey, JSON.stringify({key, auth: session, savedAt: Date.now()})); }
  catch {}
}

function syncOfflineNotice() {
  const notice = $("#offline-shell-notice");
  notice.hidden = !showingSavedData && !showingPartialData && navigator.onLine && !shellConnectionFailed;
  if (showingSavedData && showingPartialData) notice.textContent = `${savedDataMessage}. ${partialDataMessage}`;
  else if (showingSavedData) notice.textContent = savedDataMessage;
  else notice.textContent = showingPartialData ? partialDataMessage : "Sem conexão. Reconecte para atualizar os dados do painel.";
}

function showSavedData(savedAt) {
  if (!savedAt || Date.now() - savedAt <= 60_000) return;
  showingSavedData = true;
  connectionState(savedDataMessage, false);
  syncOfflineNotice();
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

const mobileRoutes = {
  TEACHER: ["inicio", "aulas", "diario", "registros"],
  STUDENT: ["inicio", "eventos", "galeria"],
  GUARDIAN: ["inicio", "eventos", "galeria"],
  SECRETARY: ["inicio", "alunos", "pessoas", "prematriculas", "matriculas", "documentos-aluno", "historico-unidade"],
  UNIT_DIRECTOR: ["inicio", "revisao", "resultados", "eventos"],
  PEDAGOGICAL: ["inicio", "revisao", "resultados", "eventos"],
  STOCK: ["inicio", "almoxarifado", "uniformes"],
  LIBRARIAN: ["inicio", "almoxarifado", "uniformes"],
  NETWORK_ADMIN: ["inicio"]
};

const lessonTabRoutes = {plans:"aulas", revisao:"revisao", diario:"diario", registros:"registros", resultados:"resultados"};
const calendarTabRoutes = {events:"eventos", gallery:"galeria"};
const mobileRouteKey = ({route, query}) => {
  const tab = query.get("tab");
  if (route === "aulas" && Object.hasOwn(lessonTabRoutes, tab)) return lessonTabRoutes[tab];
  if (route === "calendario" && Object.hasOwn(calendarTabRoutes, tab)) return calendarTabRoutes[tab];
  return route === "materiais" ? "almoxarifado" : route;
};
const mobileRouteScope = () => {
  if (!isMobileSurface()) return null;
  const profiles = (auth?.profiles || []).filter(({code}) => Object.hasOwn(mobileRoutes, code));
  return profiles.length ? new Set(profiles.flatMap(({code}) => mobileRoutes[code])) : null;
};
const allowsMobileRoute = (route, scope) => !scope || route === "perfil" || scope.has(route);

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
const canShowRoute = (route, scope, permissionRoute = route) =>
  allowsMobileRoute(route, scope) && hasPermission(routePermission[permissionRoute]) &&
  (route !== "manutencao" || isNetworkAdmin());

const authInitials = name => (name || "AS").split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join("").toUpperCase();

async function request(path, options = {}) {
  if (previewApi) return previewApi.request(path, options);
  if (!apiBase) throw new Error("Configure a URL da API para usar o painel. Abra Configuração > Conexão com a API e informe o endereço.");
  const method = (options.method || "GET").toUpperCase();
  const reading = method === "GET";
  const version = renderVersion;
  const fresh = networkReads;
  const authPath = path.startsWith("/api/v1/auth/");
  const apiRead = reading && path.startsWith("/api/v1/");
  const view = authPath ? null : routeReads;
  const succeeded = body => {
    if (apiRead && view) view.succeeded = true;
    return body;
  };
  const cacheable = reading && !options.body && options.cache !== false && !options._retry;
  const cacheKey = `${currentUnit}|${path}`;
  if (cacheable) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return succeeded(clone(cached.body));
    const pending = inflightRequests.get(cacheKey);
    if (pending) {
      try { return succeeded(clone(await pending)); }
      catch (error) {
        if (view && error instanceof OfflineReadError) view.error = error;
        throw error;
      }
    }
  }
  const execute = async () => {
    const isFormData = options.body instanceof FormData;
    const headers = new Headers(options.headers);
    if (!isFormData && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (currentUnit) headers.set("X-ASU-Unit", String(currentUnit));
    if (apiRead && cacheable && apiBase === location.origin && auth && !authPath) {
      const session = readOfflineSession();
      if (session?.auth?.userId === auth.userId && Date.now() - session.savedAt <= offlineSessionLifetime) {
        headers.set("X-Now-Offline-Session", session.key);
        if (fresh && !fresh.has(cacheKey)) headers.set("X-Now-Read-Mode", "network");
      }
    }
    const {cache: _cacheMode, ...fetchOptions} = options;
    if (!reading && !navigator.onLine) {
      throw new Error("Sem conexão. Nada foi gravado. Reconecte e tente novamente.");
    }
    let response;
    try {
      response = await fetch(apiBase + path, {...fetchOptions, credentials:"include", headers});
    } catch (error) {
      if (error.name === "AbortError") throw error;
      if (!reading) throw new Error("A conexão falhou. A gravação não foi confirmada. Reconecte e confira os dados antes de tentar novamente.");
      if (!apiRead) throw error;
      const offline = new OfflineReadError("Sem conexão para carregar estes dados.");
      if (view) view.error = offline;
      throw offline;
    }
    const publicAuth=["/api/v1/auth/login","/api/v1/auth/verify","/api/v1/auth/magic","/api/v1/auth/resend","/api/v1/auth/access-request","/api/v1/auth/refresh"];
    if (response.status === 401 && !options._retry && !publicAuth.includes(path)) {
      if (await refreshSession()) return request(path, {...options, _retry:true});
      auth = null;
      forgetOfflineSession();
    }
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) { console.error("Now API", path, response.status, body); const error = new Error(body?.message || `Falha HTTP ${response.status}. Tente novamente; se o problema persistir, avise o suporte.`); error.status=response.status;error.requestId=body?.requestId||response.headers.get("X-Request-ID");error.fields=body?.fields||{};throw error; }
    const savedAt = Number(response.headers.get("X-Now-Cache"));
    if (savedAt) {
      if (version === renderVersion) showSavedData(savedAt);
    }
    else if (reading) {
      fresh?.add(cacheKey);
      if (cacheable) responseCache.set(cacheKey, {body, expiresAt: Date.now() + 15_000});
    } else {
      responseCache.clear();
      networkReads = new Set();
    }
    const login = !reading && ["/api/v1/auth/login", "/api/v1/auth/verify", "/api/v1/auth/magic"].includes(path);
    if (path === "/api/v1/auth/me" || path === "/api/v1/auth/select-unit" || login) {
      rememberOfflineSession(body, login);
    }
    return succeeded(body);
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
      rememberOfflineSession(body);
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
  review: actionIcon('<path d="M8 3h8l4 4v14H4V3h4Z"/><path d="M8 11h4m-4 4h3"/><circle cx="16.5" cy="15.5" r="3"/><path d="m18.7 17.7 2 2"/>'),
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
function mobileEmptyState(message, suggestion) {
  if (!mobileRouteScope()) return esc(message);
  return `<span class="mobile-empty-state"><span aria-hidden="true">${icons.document}</span>
    <span>${esc(message)}</span>${suggestion ? `<small>${esc(suggestion)}</small>` : ""}</span>`;
}

const table = (headers, rows, options = {}) => {
  const canSort = header => options.sortable ? options.sortable.includes(header) : !["Situação","Ação","Ações"].includes(header);
  return `<div class="table-wrap${options.wrapperClass ? ` ${esc(options.wrapperClass)}` : ""}"><table><thead><tr>${headers.map((header,index)=>`<th${options.headerClasses?.[index]?` class="${esc(options.headerClasses[index])}"`:''}>${canSort(header)?`<button type="button" class="table-sort" data-table-sort="${index}" aria-label="Ordenar por ${esc(header)}">${esc(header)}</button>`:esc(header)}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty-state">${options.emptyContent || mobileEmptyState("Nenhum registro encontrado.", params().size ? "Ajuste os filtros para procurar outros registros." : "Consulte novamente mais tarde.")}</td></tr>`}</tbody></table></div>`;
};
const input = (name,label,type="text",required=true,extra="") => `<label>${esc(label)}${required?" *":""}<input name="${name}" type="${type}" ${required?"required":""} ${extra}></label>`;
const fileField = (name,label,{required=true,accept="",help="",multiple=false,capture=""}={}) => `<label class="file-field"><span data-file-label>${esc(label)}${required?" *":""}</span><span class="file-control"><input name="${name}" type="file" ${required?"required":""} ${multiple?"multiple":""} ${accept?`accept="${esc(accept)}"`:""} ${capture?`capture="${esc(capture)}"`:""}><span class="file-action">${capture?"Abrir câmera":"Escolher arquivo"}</span><span class="file-name" data-file-name>Nenhum arquivo selecionado</span></span>${help?`<small>${esc(help)}</small>`:""}</label>`;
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
  return control.closest("label, .tag-field, .field, td") || control.parentElement;
}

function showRequiredError(control) {
  if (!control || control.type === "hidden") return;
  control.setAttribute("aria-invalid", "true");
  const host = fieldErrorHost(control);
  if (!host) return;
  host.classList.add("has-required-error");
  if (host.querySelector(":scope > .field-required-error")) return;
  const notice = document.createElement("small");
  notice.className = "field-error field-required-error";
  notice.textContent = control.validity?.valueMissing ? "⚠ Campo obrigatório" : "⚠ Valor inválido";
  host.append(notice);
}

function clearRequiredError(control) {
  if (!control) return;
  control.removeAttribute("aria-invalid");
  const host = fieldErrorHost(control);
  if (!host) return;
  host.classList.remove("has-required-error");
  host.querySelectorAll(":scope > .field-required-error").forEach(node => node.remove());
}

function showTagRequiredError(field) {
  field.classList.add("is-invalid");
  field.setAttribute("aria-invalid", "true");
  if (field.querySelector(":scope > .field-required-error")) return;
  const notice = document.createElement("small");
  notice.className = "field-error field-required-error";
  notice.textContent = "⚠ Informe ao menos um item";
  field.append(notice);
}

function clearTagRequiredError(field) {
  if (!field) return;
  field.classList.remove("is-invalid");
  field.removeAttribute("aria-invalid");
  field.querySelectorAll(":scope > .field-required-error").forEach(node => node.remove());
}

function validateRequiredTags(form) {
  if (!form) return null;
  let first = null;
  form.querySelectorAll('[data-tag-field][data-required="1"]').forEach(field => {
    const hidden = field.querySelector('input[type="hidden"]');
    if (String(hidden?.value || "").trim()) {
      clearTagRequiredError(field);
    } else {
      showTagRequiredError(field);
      if (!first) first = field.querySelector(".tag-entry-input") || field;
    }
  });
  return first;
}

const invalidFocusTimers = new WeakSet();
document.addEventListener("invalid", event => {
  const control = event.target;
  if (!(control instanceof HTMLElement) || control.type === "hidden") return;
  event.preventDefault();
  showRequiredError(control);
  validateRequiredTags(control.form);
  const form = control.form;
  if (!form || invalidFocusTimers.has(form)) return;
  invalidFocusTimers.add(form);
  setTimeout(() => {
    invalidFocusTimers.delete(form);
    const first = [...form.querySelectorAll("input,select,textarea")].find(item =>
      item.willValidate && !item.disabled && !item.validity.valid);
    first?.focus();
  }, 0);
}, true);

document.addEventListener("submit", event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const first = validateRequiredTags(form);
  if (!first) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  first.focus();
}, true);

const clearRequiredOnEdit = event => {
  const control = event.target;
  if (!(control instanceof HTMLElement)) return;
  const tag = control.closest?.('[data-tag-field][data-required="1"]');
  if (tag && String(tag.querySelector('input[type="hidden"]')?.value || "").trim()) clearTagRequiredError(tag);
  if (!control.matches?.("input,select,textarea") || control.type === "hidden") return;
  if (control.validity?.valid) clearRequiredError(control);
};
document.addEventListener("input", clearRequiredOnEdit, true);
document.addEventListener("change", clearRequiredOnEdit, true);

function reportError(error) {
  pendingFormView = null;
  lastFormView = null;
  clearTimeout(pendingFormTimer);
  toast(error.message);
  document.querySelectorAll(".field-error,.operation-error").forEach(node=>node.remove());
  document.querySelectorAll("[aria-invalid]").forEach(node=>node.removeAttribute("aria-invalid"));
  document.querySelectorAll(".has-required-error").forEach(node=>node.classList.remove("has-required-error"));
  document.querySelectorAll(".tag-field.is-invalid").forEach(node=>node.classList.remove("is-invalid"));
  const notice=document.createElement("p");notice.className="notice operation-error";notice.setAttribute("role","alert");notice.textContent=error.message;$("#app").prepend(notice);
  for(const [field,message] of Object.entries(error.fields||{})) {
    const control=[...$("#app").querySelectorAll("[name]")].find(item=>item.name===field);
    if(!control)continue;
    const hint=document.createElement("small");hint.className="field-error";hint.textContent=message;
    control.setAttribute("aria-invalid","true");control.after(hint);
    const section=control.closest("details");if(section)section.open=true;
  }
}


function themeLabel(preference) {
  return preference === "light" ? "claro" : preference === "dark" ? "escuro" : "sistema";
}

function themeIcon(preference) {
  if (preference === "light") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
  if (preference === "dark") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" stroke="none"/></svg>';
}

function resolvedTheme(preference) {
  return preference === "system" ? (themeMedia.matches ? "dark" : "light") : preference;
}

function applyTheme(preference, options = {}) {
  const safe = ["system", "light", "dark"].includes(preference) ? preference : "system";
  try { localStorage.setItem("asu-theme", safe); } catch {}
  document.documentElement.dataset.theme = resolvedTheme(safe);
  document.documentElement.dataset.themePreference = safe;
  const button = $("#theme-toggle");
  if (button) {
    const icon = $("#theme-icon");
    if (icon) icon.innerHTML = themeIcon(safe);
    else button.innerHTML = themeIcon(safe);
    button.title = `Aparência: ${themeLabel(safe)}`;
    button.setAttribute("aria-label", `Aparência: ${themeLabel(safe)}. Clique para alternar.`);
  }
  if (options.announce) toast(`Aparência: ${themeLabel(safe)}.`);
}

function setNavOpen(open) {
  const sidebar = $("#sidebar");
  const backdrop = $("#sidebar-backdrop");
  const button = $("#mobile-menu-button");
  const active = Boolean(open && mobileMedia.matches);
  document.body.classList.toggle("nav-open", active);
  if (button) button.setAttribute("aria-expanded", String(active));
  if (backdrop) backdrop.hidden = !active;
  if (sidebar) {
    if (active) sidebar.removeAttribute("inert");
    else if (mobileMedia.matches) sidebar.setAttribute("inert", "");
    else sidebar.removeAttribute("inert");
  }
  if (active && sidebar) {
    const first = sidebar.querySelector(".nav-toggle, .nav-links a, button");
    first?.focus({ preventScroll: true });
  }
}

function closeAccountMenu() {
  const menu = $("#account-menu");
  const button = $("#account-button");
  if (menu) {
    menu.hidden = true;
    if (window.accountMenuHome && menu.parentElement !== window.accountMenuHome) window.accountMenuHome.append(menu);
  }
  if (button) button.setAttribute("aria-expanded", "false");
}

function toggleAccountMenu() {
  const menu = $("#account-menu");
  const button = $("#account-button");
  if (!menu || !button) return;
  if (menu.hidden) {
    if (!window.accountMenuHome) window.accountMenuHome = menu.parentElement;
    document.body.append(menu);
    menu.hidden = false;
    const rect = button.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 24);
    menu.style.width = `${width}px`;
    menu.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
    menu.style.top = `${Math.max(12, rect.top - menu.offsetHeight - 8)}px`;
    button.setAttribute("aria-expanded", "true");
    menu.querySelector("button")?.focus({ preventScroll: true });
  } else {
    closeAccountMenu();
  }
}

function sortTable(table, columnIndex, direction) {
  const tbody=table.tBodies[0];
  if(!tbody)return;
  const rows=[...tbody.rows].filter(row=>!row.querySelector(".empty-state")&&row.cells[columnIndex]);
  const collator=new Intl.Collator("pt-BR",{numeric:true,sensitivity:"base"});
  const entries=rows.map((row,index)=>{
    const text=(row.cells[columnIndex].innerText||row.cells[columnIndex].textContent||"").replace(/\s+/g," ").trim();
    const date=/^\d{4}-\d{2}-\d{2}/.test(text);
    const parsedDate=date?Date.parse(text):NaN;
    const cleaned=text.replace(/^R\$\s*/i,"").replace(/%$/,"").replace(/\s/g,"");
    const numeric=/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$|^-?\d+\.\d+$/.test(cleaned);
    return {row,index,text,number:!Number.isNaN(parsedDate)?parsedDate:numeric?Number(cleaned.replace(/\./g,"").replace(",",".")):null};
  });
  const numeric=entries.some(entry=>entry.text)&&entries.every(entry=>!entry.text||entry.number!==null);
  entries.sort((a,b)=>{
    let result;
    if(numeric){
      if(a.number===null&&b.number===null)result=0;
      else if(a.number===null)result=1;
      else if(b.number===null)result=-1;
      else result=a.number-b.number;
    }else result=collator.compare(a.text,b.text);
    if(!result)result=a.index-b.index;
    return direction==="asc"?result:-result;
  });
  entries.forEach(entry=>tbody.append(entry.row));
  table.querySelectorAll("th").forEach(header=>header.removeAttribute("aria-sort"));
  table.querySelectorAll(".table-sort").forEach(button=>button.removeAttribute("data-direction"));
  const button=table.querySelector(`[data-table-sort="${columnIndex}"]`);
  button?.setAttribute("data-direction",direction);
  button?.closest("th")?.setAttribute("aria-sort",direction==="asc"?"ascending":"descending");
}

document.addEventListener("click",event=>{
  const button=event.target.closest("[data-table-sort]");
  if(!button)return;
  const table=button.closest("table");
  if(!table)return;
  const columnIndex=Number(button.dataset.tableSort);
  const direction=table.dataset.sortIndex===String(columnIndex)&&table.dataset.sortDirection==="asc"?"desc":"asc";
  table.dataset.sortIndex=String(columnIndex);
  table.dataset.sortDirection=direction;
  sortTable(table,columnIndex,direction);
});

function syncFileControl(input) {
  const control=input.closest(".file-control");
  control.classList.toggle("has-file",Boolean(input.files?.length));
  const name=control.querySelector("[data-file-name]");
  if(name)name.textContent=input.files?.length?(input.files.length>1?`${input.files.length} arquivos selecionados`:input.files[0].name):"Nenhum arquivo selecionado";
}
document.addEventListener("change",event=>{
  const input=event.target.closest(".file-control input[type=file]");
  if(input)syncFileControl(input);
});

document.addEventListener("click",event=>{
  const button=event.target.closest("[data-toggle-subject-form],[data-toggle-person-form]");
  if(!button)return;
  if(button.hasAttribute("data-toggle-person-form")){
    const dialog=$("#person-dialog");
    if(!dialog)return;
    dialog.showModal();button.setAttribute("aria-expanded","true");dialog.querySelector('[name="category"]')?.focus({preventScroll:true});return;
  }
  const form=$("#subject-form");
  if(!form)return;
  form.hidden=!form.hidden;
  button.setAttribute("aria-expanded",String(!form.hidden));
  if(!form.hidden){form.scrollIntoView({block:"nearest",behavior:"smooth"});form.querySelector("input,select")?.focus({preventScroll:true});}
});

function closeEnrollmentCard() {
  for(const selector of ["#enrollment-action-card","#enrollment-create-card"]){
    const dialog=$(selector);
    if(!dialog)continue;
    if(dialog.open)dialog.close();
    else dialog.remove();
  }
}

const enrollmentOperations = {
  "class-transfer-form":"Transferir turma",
  "reenrollment-form":"Inscrever em outro período",
  "unit-transfer-form":"Transferir unidade",
  "invitation-form":"Gerar convite"
};

function enrollmentModalValue(anchor, operation="") {
  return `matricula-${anchor.dataset.enrollment}${operation?`-${operation}`:""}`;
}

function syncEnrollmentModalRoute(card, anchor, operation) {
  if(routedDialog?.dialog!==card)return;
  const state=resolveRoute();
  state.query.set("modal",enrollmentModalValue(anchor,operation));
  const url=routePath(state.route,state.query,state.nested);
  history.replaceState(null,"",url);
  routedDialog.url=url;
  activeUrl=url;
}

function wireEnrollmentCard(card, anchor) {
  card.querySelector("[data-close-enrollment]")?.addEventListener("click",()=>card.close());
  card.querySelector("[data-operation-back]")?.addEventListener("click",()=>showEnrollmentMain(card,anchor));
}

function mobileEnrollmentStatus(status) {
  if (!mobileRouteScope()) return esc(status);
  const tone = ["Ativa","Concluída","Deferida","Convertida","Entregue","Validado"].includes(status) ? "success"
    : ["Cancelada","Arquivada","Rejeitado","Devolvido"].includes(status) ? "danger"
    : ["Recebida","Em análise","Pendente","Não entregue"].includes(status) ? "warning" : "neutral";
  return `<span class="status-chip enrollment-status is-${tone}">${esc(status)}</span>`;
}

function showEnrollmentMain(card, anchor, focusOperations=false) {
  const d=anchor.dataset;
  const operationList=[["class-transfer-form","Transferir turma",icons.transfer],["reenrollment-form","Inscrever em outro período",icons.reenroll],["unit-transfer-form","Transferir unidade",icons.unit],["invitation-form","Gerar convite",icons.invite]];
  const operations=d.status==="Ativa"?operationList.map(([operation,label,icon])=>`<button type="button" class="icon-action" data-enrollment-operation="${operation}" aria-label="${label}" title="${label}">${icon}</button>`).join(""):'<p class="muted">Operações disponíveis apenas para matrícula ativa.</p>';
  card.innerHTML=`<div class="enrollment-action-head"><div><strong>Alterar matrícula</strong>${mobileRouteScope()?mobileEnrollmentStatus(d.status):""}<small>${esc(d.name)} · ${esc(d.className)} · ${esc(d.year)}</small></div><button type="button" class="icon-action" data-close-enrollment aria-label="Fechar">${icons.close}</button></div><form class="enrollment-action-form" data-enrollment="${d.enrollment}" data-class="${d.class}"><label>Origem<input name="origin" value="${esc(d.origin)}" required></label><label>Situação<select name="status">${["Ativa","Cancelada","Transferida"].map(status=>`<option ${status===d.status?"selected":""}>${status}</option>`).join("")}</select></label><label>Situação documental<input name="documentStatus" value="${esc(d.documents)}" required></label><button type="submit" class="icon-action" data-save-enrollment aria-label="Salvar alteração" title="Salvar alteração">${icons.check}</button></form><div class="enrollment-action-operations"><strong>Operações desta inscrição</strong><div class="row-actions">${operations}</div></div>`;
  syncEnrollmentModalRoute(card,anchor);
  wireEnrollmentCard(card,anchor);
  card.querySelector("form").onsubmit=async event=>{event.preventDefault();const form=event.target;try{const raw=Object.fromEntries(new FormData(form));if(raw.status!==d.status&&!await confirmActionDialog({title:"Alterar situação da matrícula?",message:`Nova situação: <strong>${esc(raw.status)}</strong>.`,confirmLabel:"Confirmar alteração",primary:true}))return;await request(`/api/v1/units/${currentUnit}/enrollments/${form.dataset.enrollment}`,{method:"PUT",body:JSON.stringify({schoolClass:Number(form.dataset.class),origin:raw.origin,status:raw.status,documentStatus:raw.documentStatus})});closeEnrollmentCard();toast("Matrícula alterada.");await render();}catch(error){reportError(error);}};
  card.querySelectorAll("[data-enrollment-operation]").forEach(button=>button.onclick=()=>showEnrollmentOperation(card,anchor,button.dataset.enrollmentOperation));
  (focusOperations?card.querySelector("[data-enrollment-operation]"):card.querySelector("form input"))?.focus({preventScroll:true});
}

function showEnrollmentOperation(card, anchor, operation) {
  const ctx=window.enrollmentContext||{};
  const origin=(ctx.active||[]).find(item=>item.id===Number(anchor.dataset.enrollment));
  if(!origin){toast("Matrícula não encontrada. Atualize a página e selecione uma matrícula existente.");return;}
  const title=enrollmentOperations[operation];
  const classOptions=items=>options(items.map(item=>({...item,name:`${item.yearName} / ${item.name} — ${item.available} vagas`})));
  let fields="";
  if(operation==="class-transfer-form"){
    fields=`<label>Nova turma<select name="destinationClass" required>${classOptions((ctx.classes||[]).filter(item=>item.available>0&&item.id!==origin.schoolClass&&item.year===origin.year))}</select></label>`;
  }else if(operation==="reenrollment-form"){
    fields=`<label>Turma do novo ano<select name="destinationClass" required>${classOptions((ctx.classes||[]).filter(item=>item.available>0&&item.year!==origin.year))}</select></label>`;
  }else if(operation==="unit-transfer-form"){
    fields=`<label>Unidade de destino<select name="destinationUnit" required>${options((ctx.units||[]).filter(unit=>unit.id!==currentUnit))}</select></label><label>Turma de destino<select name="destinationClass" required>${options([],undefined,"Selecione a unidade primeiro")}</select></label>`;
  }else if(operation==="invitation-form"){
    fields=`<label>Turma futura<select name="destinationClass">${classOptions(ctx.classes||[])}</select></label><label>Canal<select name="channel"><option>Link</option><option>E-mail</option><option>WhatsApp</option></select></label><label>Validade em dias<input name="validDays" type="number" min="1" max="120" value="30" required></label>`;
  }else return;
  card.innerHTML=`<div class="enrollment-action-head"><div><strong>${title}</strong><small>${esc(origin.studentName)} · ${esc(origin.className)} · ${esc(origin.yearName)}</small></div><div class="row-actions"><button type="button" class="icon-action" data-operation-back aria-label="Voltar" title="Voltar">${icons.back}</button></div></div><form class="enrollment-action-form" id="${operation}" data-operation="${operation}" data-enrollment="${origin.id}"><input type="hidden" name="enrollment" value="${origin.id}">${fields}${operation==="invitation-form"?`<button type="submit">Gerar link de rematrícula</button>`:""}</form>`;
  enhanceClassPickers(card);
  syncEnrollmentModalRoute(card,anchor,operation);
  wireEnrollmentCard(card,anchor);
  const form=card.querySelector("form");
  if(operation==="unit-transfer-form"){
    const unitSelect=form.querySelector('[name="destinationUnit"]');
    const classSelect=form.querySelector('[name="destinationClass"]');
    unitSelect.onchange=()=>{const list=(ctx.allDestinationClasses||[]).filter(item=>item.unit===Number(unitSelect.value)&&item.available>0);classSelect.innerHTML=classOptions(list);enhanceClassPickers(form,{refresh:true});};
  }
  let pending=false;
  form.onsubmit=async event=>{event.preventDefault();if(pending)return;pending=true;try{const raw=Object.fromEntries(new FormData(form));const id=Number(form.dataset.enrollment);let path="",payload={},message="Operação concluída.";
    if(operation==="class-transfer-form"){path=`/api/v1/units/${currentUnit}/enrollments/${id}/class-transfer`;payload={destinationClass:Number(raw.destinationClass)};message="Turma transferida.";}
    else if(operation==="reenrollment-form"){path=`/api/v1/units/${currentUnit}/enrollments/${id}/reenrollment`;payload={destinationClass:Number(raw.destinationClass)};message="Rematrícula realizada.";}
    else if(operation==="unit-transfer-form"){path=`/api/v1/units/${currentUnit}/enrollments/${id}/unit-transfer`;payload={destinationUnit:Number(raw.destinationUnit),destinationClass:Number(raw.destinationClass)};message="Unidade transferida.";}
    else if(operation==="invitation-form"){path=`/api/v1/units/${currentUnit}/enrollments/${id}/reenrollment-invitations`;payload={guardian:null,channel:raw.channel,destinationClass:raw.destinationClass?Number(raw.destinationClass):null,validDays:Number(raw.validDays)};message="Link gerado. O envio ao destinatário deve ser feito por você.";}
    if(operation!=="invitation-form"){
      const destination=form.elements.destinationClass.selectedOptions[0]?.textContent;
      if(!destination)return;
      const confirmed=await confirmActionDialog({title:`${title}?`,message:`${esc(origin.studentName)} · ${esc(destination)}`,confirmLabel:"Confirmar operação",primary:true});
      if(!confirmed){showEnrollmentOperation(card,anchor,operation);return;}
    }
    const result=await request(path,{method:"POST",body:JSON.stringify(payload)});
    saved(form);
    if(operation==="invitation-form"){
      const link=new URL("/rematricula",location.origin);
      link.searchParams.set("token",result.token);
      card.innerHTML=`<div class="enrollment-action-head"><strong>Link de rematrícula</strong><button type="button" class="icon-action" data-close-enrollment aria-label="Fechar">${icons.close}</button></div><label>Link do convite<input readonly value="${esc(link.href)}"></label><div class="actions"><button type="button" data-copy-invitation-link>Copiar link</button></div>`;
      wireEnrollmentCard(card,anchor);
      card.querySelector("[data-copy-invitation-link]").onclick=async()=>{
        try{await navigator.clipboard.writeText(link.href);toast("Link copiado.");}
        catch{card.querySelector("input").select();}
      };
      toast(message);
      return;
    }
    card.close();toast(message);await render();
  }catch(error){reportError(error);}finally{pending=false;}};
  if(operation!=="invitation-form"){
    form.addEventListener("change",event=>{
      if(event.target.name==="destinationClass"&&event.target.value)form.requestSubmit();
    });
  }
  form.querySelector("select,input:not([type=hidden])")?.focus({preventScroll:true});
}

function openRoleDialog(button) {
  const id=Number(button.dataset.changeRole);
  const name=button.dataset.name||"Participante";
  const current=button.dataset.category||"Aluno";
  const birth=button.dataset.birth||"";
  const canBeEducator=(ageFromBirth(birth)??-1)>=16;
  const descriptions={"Aluno":"Turmas, matrículas e documentos","Responsável":"Vínculo e autorização do aluno","Professor":"Educador nas matérias","Voluntário":"Apoio em atividades","Funcionário":"Equipe da unidade","Fornecedor":"Serviços e materiais","Outro":"Demais vínculos"};
  const dialog=document.createElement("dialog");
  dialog.className="role-dialog";
  dialog.innerHTML=`<header class="role-dialog-heading"><div><strong>Alterar papel</strong><small>${esc(name)} — ${esc(current==="Aluno"?"Participante (aluno)":current)}</small></div><button type="button" class="icon-action" data-close aria-label="Fechar">${icons.close}</button></header><form data-no-return="true"><fieldset class="role-picker"><legend>Novo papel principal *</legend><div class="role-grid">${personRoleOptions.map(role=>`<label class="role-card"><input type="radio" name="role" value="${role}" ${role===current?"checked":""} ${role==="Professor"&&!canBeEducator?"disabled":""} required><span><strong>${esc(role==="Aluno"?"Participante (aluno)":role)}</strong><small>${esc(descriptions[role]||"")}</small></span></label>`).join("")}</div></fieldset><p class="role-dialog-note">Professor ou educador precisa ter 16 anos ou mais. Histórico, matrículas e documentos são preservados.</p><div class="actions role-dialog-actions"><span class="role-dialog-hints" aria-hidden="true"><kbd>Enter</kbd> salvar <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary" data-cancel>Cancelar</button><button>Salvar papel</button></div></form>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelectorAll("[data-cancel], [data-close]").forEach(cancel=>cancel.onclick=()=>dialog.close());
  dialog.querySelector("form").onsubmit=async event=>{
    event.preventDefault();
    try {
      const role=new FormData(event.target).get("role");
      await request(`/api/v1/units/${currentUnit}/people/${id}/role`,{method:"PUT",body:JSON.stringify({role})});
      dialog.close();
      toast("Papel alterado.");
      if(role==="Aluno") await render();
      else location.hash=`pessoas?category=${encodeURIComponent(role)}`;
    } catch(error) { reportError(error); }
  };
  showRoutedDialog(dialog,"modal",`editar-papel-${id}`);
  dialog.querySelector('input[name="role"]:checked')?.focus({preventScroll:true});
}

function confirmActionDialog({title,message,confirmLabel="Excluir",cancelLabel="Cancelar",closable=true,compact=false,details="",stock=false,uniform=false,gallery=false,lesson=false,admin=false,status=false,reason="",requiredReason=false,emailField=false,alternate=false,primary=false}) {
  return new Promise(resolve=>{
    const dialog=document.createElement("dialog");
    dialog.className=`confirm-action-dialog${compact?" confirm-action-dialog--compact":""}${stock?" confirm-action-dialog--stock":""}${uniform?" confirm-action-dialog--uniform":""}${gallery?" confirm-action-dialog--gallery":""}${lesson?" confirm-action-dialog--lesson":""}${admin?" confirm-action-dialog--admin":""}${status?" confirm-action-dialog--status":""}${reason?" confirm-action-dialog--reason":""}`;
    dialog.setAttribute("aria-labelledby","confirm-action-title");
    dialog.innerHTML=`<header><strong id="confirm-action-title">${esc(title)}</strong>${closable?`<button type="button" class="icon-action" data-close aria-label="Fechar">${icons.close}</button>`:""}</header><p>${message}</p>${details}<form>${reason?`<label class="confirm-action-reason">${esc(reason)}${emailField?`<input type="email" name="reason" autocomplete="email" required>`:`<textarea name="reason" rows="3" ${requiredReason?"required":""}></textarea>`}</label>`:""}<div class="confirm-action-buttons"><button type="button" class="button-secondary" data-cancel>${esc(cancelLabel)}</button><button type="submit" class="${primary?"":"confirm-action-danger"}">${esc(confirmLabel)}</button></div></form>`;
    document.body.append(dialog);
    let answer=reason?null:false;
    dialog.onclose=()=>{dialog.remove();resolve(answer);};
    dialog.querySelectorAll("[data-close],[data-cancel]").forEach(control=>control.addEventListener("click",()=>{if(alternate&&control.hasAttribute("data-cancel"))answer="alternate";dialog.close();}));
    dialog.querySelector("form").onsubmit=event=>{event.preventDefault();const text=reason?String(new FormData(event.target).get("reason")||"").trim():"";if(requiredReason&&!text){event.target.elements.reason.focus();return;}answer=reason?text:true;dialog.close();};
    dialog.showModal();
  });
}

function openApplicationReviewDialog(button) {
  const id=Number(button.dataset.openApplicationReview);
  const dialog=document.createElement("dialog");
  dialog.className="application-review-dialog";
  dialog.setAttribute("aria-labelledby","application-review-title");
  dialog.setAttribute("aria-describedby","application-review-description");
  const current=button.dataset.status||"Recebida";
  const selected=current==="Deferida"?"Deferida":current==="Indeferida"?"Indeferida":"Em análise";
  const statuses=[["Em análise","Em análise"],["Deferida","Aprovar"],["Indeferida","Recusar"]];
  dialog.innerHTML=`<header class="application-review-heading"><div><strong id="application-review-title">Observação da análise</strong><small id="application-review-description">${esc(button.dataset.name||"Inscrição")} · ${esc([button.dataset.kind,button.dataset.origin].filter(Boolean).join(" · "))}</small></div><button type="button" class="icon-action" data-close-application-review aria-label="Fechar">${icons.close}</button></header><form id="application-review-form"><fieldset class="application-review-status"><legend>Resultado</legend><div>${statuses.map(([value,label])=>`<label><input type="radio" name="status" value="${value}" ${value===selected?"checked":""} required><span>${label}</span></label>`).join("")}</div></fieldset><label class="application-review-note">Observação<span class="application-review-count"><span id="application-review-count">${String(button.dataset.notes||"").length}</span> / 280</span><textarea name="reviewNotes" maxlength="280" rows="4" placeholder="Registre o parecer ou pendência da análise...">${esc(button.dataset.notes||"")}</textarea></label><div class="actions application-review-actions"><span class="application-review-hints" aria-hidden="true"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> salvar <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary" data-cancel-application-review>Cancelar</button><button type="submit">Salvar análise</button></div></form>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelectorAll("[data-close-application-review],[data-cancel-application-review]").forEach(control=>control.addEventListener("click",()=>dialog.close()));
  const form=dialog.querySelector("#application-review-form");
  if (mobileRouteScope()) {
    const {yearName, guardian, phone, status} = button.dataset;
    form.insertAdjacentHTML("afterbegin", `<fieldset><legend>Dados declarados</legend>
      ${[["Ano letivo",yearName],["Responsável",guardian],["Contato",phone],["Situação",status]]
        .map(([label,value]) => `<div>${label} · ${esc(value || "Não informado")}</div>`).join("")}</fieldset>`);
  }
  const note=form.elements.reviewNotes;
  const count=dialog.querySelector("#application-review-count");
  note.addEventListener("input",()=>{if(count)count.textContent=String(note.value.length);});
  form.addEventListener("keydown",event=>{if(event.key==="Enter"&&event.ctrlKey){event.preventDefault();form.requestSubmit();}});
  form.onsubmit=async event=>{
    event.preventDefault();
    try{
      const raw=Object.fromEntries(new FormData(form));
      await request(`/api/v1/units/${currentUnit}/enrollment-applications/${id}/status`,{method:"PUT",body:JSON.stringify({status:raw.status,reviewNotes:raw.reviewNotes})});
      dialog.close();
      const search=resolveRoute().query;
      if(raw.status==="Deferida"&&search.get("status")==="Indeferida"){
        pendingFormView=null;
        lastFormView=null;
        navigateRoute("prematriculas",new URLSearchParams(),[],{replace:true});
      }
      toast(raw.status==="Deferida"?"Inscrição deferida.":raw.status==="Indeferida"?"Inscrição recusada.":"Análise salva.");
      await render();
    }catch(error){reportError(error);}
  };
  dialog.showModal();
  dialog.querySelector('input[name="status"]:checked')?.focus({preventScroll:true});
}

function openEnrollmentCard(button, focusOperations=false, operation="") {
  closeEnrollmentCard();
  const card=document.createElement("dialog");
  card.id="enrollment-action-card";
  card.className="settings-dialog enrollment-action-card";
  card.setAttribute("aria-label","Alterar matrícula");
  document.body.append(card);
  card.addEventListener("close",()=>card.remove(),{once:true});
  if(operation)showEnrollmentOperation(card,button,operation);
  else showEnrollmentMain(card,button,focusOperations);
  showRoutedDialog(card,"modal",enrollmentModalValue(button,operation));
}

function mobileFormSteps(form, stages, actions, review, group) {
  if (!form || !actions || !mobileRouteScope()) return;
  const submit = actions.querySelector('[type="submit"]');
  const navigation = document.createElement("div");
  navigation.className = "mobile-step-actions";
  navigation.innerHTML = '<button type="button" class="button-secondary">Voltar</button><button type="button">Avançar</button>';
  const [back, next] = navigation.querySelectorAll("button");
  const heading = document.createElement("p");
  heading.className = "mobile-step-heading";
  heading.tabIndex = -1;
  heading.setAttribute("aria-live", "polite");
  form.prepend(heading);
  actions.prepend(navigation);
  form.classList.add("mobile-stepped-form");
  const panels = stages.map(([title, fields]) => ({title, fields}));
  if (review) {
    const summary = document.createElement("dl");
    summary.className = "mobile-step-review";
    actions.before(summary);
    panels.push({title:"Revisão",fields:[summary]});
  }
  let current = 0;
  const show = (position, focus = true) => {
    current = position;
    const last = position === panels.length - 1;
    panels.forEach(({fields}, index) => fields.forEach(field => {
      if (field.matches("details")) field.open = index === position;
      else field.classList.toggle("mobile-step-inactive", index !== position);
    }));
    if (group) {
      group.classList.toggle("mobile-step-inactive", !panels[position].fields.some(field => group.contains(field)));
    }
    back.hidden = position === 0;
    next.hidden = last;
    if (submit) submit.classList.toggle("mobile-step-inactive", !last);
    heading.style.setProperty("--step-progress", `${(position + 1) * 100 / panels.length}%`);
    heading.textContent = `Etapa ${position + 1} de ${panels.length} · ${panels[position].title}`;
    if (last && review) {
      panels[position].fields[0].innerHTML = review().map(([label, value]) =>
        `<div><dt>${esc(label)}</dt><dd>${esc(value || "—")}</dd></div>`).join("");
    }
    if (focus) heading.focus();
  };
  const advance = () => {
    for (const field of panels[current].fields) {
      const invalid = [...form.elements].find(control => field.contains(control) && control.willValidate && !control.validity.valid);
      if (invalid) { invalid.reportValidity(); return; }
      const requiredTag = '.tag-field[data-required="1"]';
      const tags = field.matches(requiredTag) ? [field] : [...field.querySelectorAll(requiredTag)];
      const empty = tags.find(tag => !tag.querySelector('input[type="hidden"]').value.trim());
      if (empty) {
        const entry = empty.querySelector(".tag-entry-input");
        toast(`Informe ${empty.querySelector(".field-caption").textContent.replace(/\s*\*$/, "")}.`);
        entry.focus();
        return;
      }
    }
    if (current < panels.length - 1) show(current + 1);
  };
  // A ficha também permite abrir diretamente qualquer seção pelo título.
  panels.forEach(({fields}, index) => {
    for (const field of fields) {
      if (field.matches("details")) field.addEventListener("toggle", () => {
        if (field.open && index !== current) show(index, false);
      });
    }
  });
  next.onclick = advance;
  back.onclick = () => show(current - 1);
  form.addEventListener("invalid", event => {
    if (!isMobileSurface()) return;
    const position = panels.findIndex(({fields}) => fields.some(field => field.contains(event.target)));
    if (position >= 0 && position !== current) show(position, false);
  }, true);
  form.addEventListener("keydown", event => {
    if (!isMobileSurface() || event.defaultPrevented || event.key !== "Enter" || current === panels.length - 1 ||
        !event.target.matches('input:not([type="file"], [type="checkbox"], [type="radio"], .tag-entry-input)')) return;
    event.preventDefault();
    advance();
  });
  show(0, false);
}

const selectedOptionText = select => select.selectedOptions[0]?.textContent?.trim();

function openEnrollmentCreateCard(studentId, classId) {
  closeEnrollmentCard();
  const ctx=window.enrollmentContext||{};
  const dialog=document.createElement("dialog");
  dialog.id="enrollment-create-card";
  dialog.className="enrollment-modal enrollment-create-dialog";
  dialog.setAttribute("aria-labelledby","enrollment-create-title");
  dialog.setAttribute("aria-describedby","enrollment-create-description");
  const available=(ctx.classes||[]).filter(item=>item.available>0);
  const eligibleStudents=(ctx.students||[]).filter(person=>person.category==="Aluno");
  dialog.innerHTML=`<header class="enrollment-dialog-heading"><div><strong id="enrollment-create-title">Nova matrícula</strong><small id="enrollment-create-description">Vincule um participante a uma turma</small></div><button type="button" class="icon-action" data-close-enrollment-create aria-label="Fechar">${icons.close}</button></header><form class="enrollment-action-form enrollment-create-form" id="enrollment-create-form"><div class="enrollment-create-fields"><label>Aluno<select name="student" required>${personOptions(eligibleStudents,Number(studentId))}</select></label><label>Turma<select name="schoolClass" required>${options(available.map(item=>({...item,name:`${item.yearName} / ${item.name} — ${item.available} vagas`})),Number(classId))}</select></label><label>Origem<input name="origin" value="Matrícula presencial" required></label></div><div class="actions enrollment-modal-actions enrollment-create-actions"><span class="enrollment-create-hints" aria-hidden="true"><kbd>Enter</kbd> registrar <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Registrar matrícula</button></div></form>`;
  document.body.append(dialog);
  enhanceClassPickers(dialog);
  const form = dialog.querySelector("form");
  const fields = dialog.querySelector(".enrollment-create-fields");
  const submit = form.querySelector('button[type="submit"]');
  const {student, schoolClass, origin} = form.elements;
  const enrollmentFields = [...fields.querySelectorAll("select, input")];
  const initialValues = enrollmentFields.map(field => field.value);
  const participant = student.closest("label");
  const firstStep = [participant];
  const secondStep = [...fields.children].slice(1);
  if (mobileRouteScope()) {
    const search = document.createElement("label");
    search.innerHTML = '<span>Buscar participante</span><input type="search" placeholder="Nome" autocomplete="off"><small role="status" hidden>Nenhum participante encontrado.</small>';
    const [placeholder,...candidates] = student.options;
    search.querySelector("input").oninput = event => {
      const selected = student.value;
      const term = normalizeName(event.target.value);
      const matches = candidates.filter(option => normalizeName(option.textContent).includes(term));
      student.replaceChildren(placeholder,...matches);
      student.value = matches.some(option => option.value === selected) ? selected : "";
      search.querySelector("small").hidden = matches.length > 0;
    };
    participant.before(search);
    firstStep.unshift(search);
  }
  mobileFormSteps(form, [
    ["Participante", firstStep],
    ["Turma e origem", secondStep]
  ], form.querySelector(".enrollment-create-actions"), () => [
    ["Participante", selectedOptionText(student)], ["Turma", selectedOptionText(schoolClass)], ["Origem", origin.value]
  ]);
  const closeEnrollment = async () => {
    if (mobileRouteScope() && submit.disabled) return;
    if (mobileRouteScope() && enrollmentFields.some((field, index) => field.value !== initialValues[index])) {
      const discard = await confirmActionDialog({
        title: "Descartar alterações?",
        message: "Os dados desta matrícula ainda não foram registrados.",
        confirmLabel: "Descartar alterações",
        cancelLabel: "Continuar editando"
      });
      if (!discard) return;
    }
    dialog.close();
  };
  dialog.onclick = event => {
    if (event.target !== dialog && !event.target.closest("[data-close-enrollment-create], .modal-cancel")) return;
    event.stopPropagation();
    void closeEnrollment();
  };
  dialog.oncancel = event => {
    if (!mobileRouteScope()) return;
    event.preventDefault();
    void closeEnrollment();
  };
  dialog.onclose=()=>dialog.remove();
  showRoutedDialog(dialog,"new","1");
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const raw = Object.fromEntries(new FormData(form));
      await request(`/api/v1/units/${currentUnit}/enrollments`, {
        method: "POST",
        body: JSON.stringify({student: Number(raw.student), schoolClass: Number(raw.schoolClass), origin: raw.origin})
      });
      dialog.close();
      toast("Matrícula registrada.");
      await render();
    } catch (error) {
      reportError(error);
    } finally {
      submit.disabled = false;
    }
  };
  dialog.querySelector("select")?.focus({preventScroll:true});
}

function filterParticipantCards(globalTerm) {
  const localSearch = $("#app .mobile-participant-search");
  const tableBody = $("#app .participant-list tbody");
  if (!localSearch || !tableBody || !mobileRouteScope()) return null;
  const localTerm = normalizeName(localSearch.querySelector("input").value);
  const filters = Object.fromEntries(new FormData($("#student-filter")));
  let visible = 0;
  for (const row of tableBody.rows) {
    if (row.querySelector(".empty-state")) continue;
    const name = normalizeName(row.querySelector(".participant-name").textContent);
    row.hidden = !name.includes(localTerm) || !normalizeName(row.textContent).includes(globalTerm)
      || !participantMatches(row.dataset,filters);
    if (!row.hidden) visible++;
  }
  const total = tableBody.querySelectorAll("tr[data-category]").length;
  localSearch.querySelector("p").hidden = !total || visible > 0;
  $(".participants-page-heading .page-heading-count").textContent = visible===total ? total : `${visible} de ${total}`;
  return visible;
}

function setupPageSearch(route) {
  const widget=$("#page-search"), title=$("#module-title"), input=$("#page-search-input"), status=$("#page-search-status"), results=$("#page-search-results");
  if(!widget||!title||!input||!status||!results)return;
  const active=Boolean(auth)&&!["rematricula","verificar","solicitar-acesso"].includes(route);
  title.hidden=active;
  widget.hidden=!active;
  input.value="";
  results.hidden=true;
  if(!active)return;
  if(route==="alunos")filterParticipantCards("");
  input.setAttribute("aria-label","Buscar na plataforma");
  const scope=mobileRouteScope();
  const canShowHref=href=>{
    const state=resolveRoute(new URL(href,location.origin));
    return hasPermission(routePermission[state.route]) &&
      canShowRoute(scope ? mobileRouteKey(state) : state.route, scope);
  };
  const entries=Object.values(visibleNavGroups(scope)).flat()
    .map(([key,label])=>({label,href:navHref(key),detail:"Página"}));
  const actions=[
    ["Cadastrar participante","/alunos?new=1","people.create"],
    ["Cadastrar educador","/anos?tab=educadores&educator=new","people.update"],
    ["Cadastrar ano letivo","/anos?modal=novo-ano","academic.manage"],
    ["Cadastrar matéria","/anos?tab=materias&modal=nova-materia","academic.manage"],
    ["Cadastrar matrícula","/matriculas?new=1","enrollment.create"],
    ["Cadastrar planejamento","/aulas?new=1","lessons.manage"],
    ["Cadastrar evento","/calendario?tab=events&modal=novo-evento","events.manage"],
    ["Cadastrar material","/almoxarifado/materiais?modal=novo-material","stock.manage"],
  ].filter(([,href,permission])=>hasPermission(permission)&&canShowHref(href))
    .map(([label,href])=>({label,href,detail:"Ação"}));
  const canPeople=hasPermission("people.read")&&(!scope||scope.has("alunos")||scope.has("pessoas"));
  input.placeholder=route==="alunos"?"Buscar participante, página ou ação..."
    :canPeople&&actions.length?"Busque por nome, página ou ação (ex.: cadastrar)..."
    :canPeople?"Busque por nome ou página..."
    :actions.length?"Busque por página ou ação (ex.: cadastrar)..."
    :"Busque por página...";
  let sequence=0;
  let peopleRequest;
  const close=()=>{results.hidden=true;};
  const renderResults=(matches,visible)=>{
    results.innerHTML=matches.map(({label,href,detail})=>`<li><a href="${esc(href)}"><span>${esc(label)}</span><small>${esc(detail)}</small></a></li>`).join("")||`<li class="page-search-empty">${visible?`${visible} resultado(s) nesta página.`:"Nenhum resultado encontrado."}</li>`;
    status.textContent=matches.length?`${matches.length} resultado(s) na plataforma.`:results.textContent;
    results.hidden=!widget.contains(document.activeElement);
  };
  const applySearch=async()=>{
    const id=++sequence;
    const term=normalizeName(input.value.trim());
    let visible=route==="alunos" ? filterParticipantCards(term) : null;
    if(visible===null){
      visible=0;
      for(const row of document.querySelectorAll("#app .table-wrap tbody tr")){
        row.hidden=Boolean(term)&&!normalizeName(row.textContent).includes(term);
        if(!row.hidden)visible++;
      }
    }
    if(!term){close();status.textContent="";return;}
    const matches=[...actions,...entries].filter(item=>normalizeName(item.label).includes(term)).slice(0,8);
    renderResults(matches,visible);
    if(term.length<2||!hasPermission("people.read")||(scope&&!scope.has("alunos")&&!scope.has("pessoas")))return;
    peopleRequest??=request(`/api/v1/units/${currentUnit}/people`).catch(()=>{peopleRequest=null;return [];});
    const people=await peopleRequest;
    if(id!==sequence||input.oninput!==applySearch)return;
    const found=people.filter(person=>normalizeName(person.name||"").includes(term)).slice(0,8).map(person=>({
      label:person.name,detail:person.category,href:person.category==="Aluno"?`/alunos?student=${person.id}`:`/pessoas?person=${person.id}&edit=1`
    })).filter(({href})=>canShowHref(href));
    renderResults([...found,...matches].slice(0,8),visible);
  };
  input.oninput=applySearch;
  input.onfocus=applySearch;
  widget.onfocusout=event=>{if(!widget.contains(event.relatedTarget))close();};
  widget.onkeydown=event=>{
    if(event.key==="Escape"&&!results.hidden){event.preventDefault();close();}
    if(event.key==="Enter"&&event.target===input&&!results.hidden){
      const first=results.querySelector("a");
      if(first){event.preventDefault();first.click();}
    }
  };
}

const mobileProfileGroups = {
  NETWORK_ADMIN: ["NETWORK_ADMIN"],
  UNIT_DIRECTOR: ["UNIT_DIRECTOR", "PEDAGOGICAL"],
  SECRETARY: ["SECRETARY"],
  TEACHER: ["TEACHER"],
  STUDENT: ["STUDENT", "GUARDIAN"],
  STOCK: ["STOCK", "LIBRARIAN"]
};
const mobilePrimaryProfile = () => Object.keys(mobileProfileGroups).find(group =>
  auth?.profiles?.some(({code}) => mobileProfileGroups[group].includes(code))
);
const mobileNavigation = {
  NETWORK_ADMIN: ["busca"],
  UNIT_DIRECTOR: ["revisao", "resultados", "eventos"],
  SECRETARY: ["alunos", "matriculas", "documentos-aluno"],
  TEACHER: ["aulas", "diario", "busca"],
  STUDENT: ["notas", "eventos", "galeria"],
  STOCK: ["almoxarifado", "uniformes"]
};
const hasMobileTopbarTools = profile => ["NETWORK_ADMIN", "UNIT_DIRECTOR", "SECRETARY", "STOCK"].includes(profile);
const mobileSearchIcon = actionIcon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>');

function mobileNavigationItems(profile, scope) {
  return ["inicio", ...mobileNavigation[profile], "perfil"].filter(key =>
    ["busca", "notas"].includes(key) || canShowRoute(key, scope)
  );
}

function syncInstallPrompt() {
  const active = document.body.classList.contains("mobile-shell-active");
  const standalone = standaloneMedia.matches || navigator.standalone;
  const available = active && !standalone && Boolean(installEvent);
  const manual = active && !standalone && !installEvent &&
    (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  let show = false;
  try {
    const visits = Number(localStorage.getItem(visitKey)) || 0;
    if (active && !mobileVisitCounted) {
      localStorage.setItem(visitKey, String(visits + 1));
      mobileVisitCounted = true;
    }
    show = Number(localStorage.getItem(visitKey)) >= 2 && !localStorage.getItem(installDismissedKey);
  } catch {}
  $("#now-install-banner").hidden = !show || (!available && !manual);
  $("#now-install-action").hidden = !available;
  $("#now-install-ios").hidden = !manual;
  const profileInstall = $("#profile-install-app");
  if (profileInstall) profileInstall.hidden = !available;
}

function dismissInstallation() {
  try { localStorage.setItem(installDismissedKey, "1"); } catch {}
  syncInstallPrompt();
}

async function promptInstallation() {
  if (!installEvent) return;
  const event = installEvent;
  installEvent = null;
  syncInstallPrompt();
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice?.outcome === "accepted") toast("Now instalado.");
    else {
      dismissInstallation();
      toast("Instalação cancelada.");
    }
  } catch {
    toast("Não foi possível iniciar a instalação.");
  }
}

function renderMobileShell() {
  const scope = mobileRouteScope();
  const active = Boolean(scope && auth?.selectedUnit);
  const nav = $("#mobile-bottom-nav");
  const search = $("#mobile-topbar-search");
  const unit = $(".school-switch");
  document.body.classList.toggle("mobile-shell-active", active);
  syncInstallPrompt();
  nav.hidden = !active;
  const profile = mobilePrimaryProfile();
  const topbarTools = active && hasMobileTopbarTools(profile);
  search.hidden = !topbarTools;
  unit.hidden = active && (!topbarTools || (auth.units || []).length < 2);
  if (!active) {
    $("#mobile-search-sheet").close();
    nav.replaceChildren();
    return;
  }
  const state = resolveRoute();
  const route = mobileRouteKey(state);
  const current = route === "inicio" && profile === "STUDENT" && state.query.get("view") === "notas" ? "notas" : route;
  const labels = {inicio:"Início", aulas:"Aulas", diario:"Diário", busca:"Busca", perfil:"Perfil", notas:"Notas",
    eventos:"Eventos", galeria:"Galeria", revisao:"Revisão", resultados:"Resultados", alunos:"Participantes",
    matriculas:"Matrículas", "documentos-aluno":"Documentos", almoxarifado:"Almoxarifado", uniformes:"Uniformes"};
  const glyphs = {inicio:actionIcon(navIcons[0]), aulas:actionIcon(navIcons[3]), diario:icons.notes, busca:mobileSearchIcon,
    perfil:icons.profile, notas:icons.results, eventos:icons.attendance, galeria:icons.gallery, revisao:icons.review,
    resultados:icons.results, alunos:actionIcon(navIcons[1]), matriculas:icons.document, "documentos-aluno":icons.layers,
    almoxarifado:actionIcon(navIcons[4]), uniformes:actionIcon('<path d="m8 4-6 4 3 5 3-2v9h8v-9l3 2 3-5-6-4a4 4 0 0 1-8 0Z"/>')};
  nav.innerHTML = mobileNavigationItems(profile, scope).map(key => {
    const content = `${glyphs[key]}<span>${labels[key]}</span>`;
    if (key === "busca") return `<button type="button" data-open-mobile-search aria-haspopup="dialog">${content}</button>`;
    const href = key === "notas" ? "/inicio?view=notas" : `/${key}`;
    return `<a href="${href}" ${current === key ? 'aria-current="page"' : ""}>${content}</a>`;
  }).join("");
}

function initMobileSearch() {
  const sheet = $("#mobile-search-sheet");
  const widget = $("#page-search");
  const originalParent = widget.parentElement;
  const returnWidget = () => {
    originalParent.append(widget);
    if (filterParticipantCards("") !== null) $("#page-search-input").value = "";
  };
  sheet.addEventListener("close", returnWidget);
  sheet.addEventListener("focusout", event => {
    if (sheet.open && !sheet.contains(event.relatedTarget) && event.relatedTarget) sheet.close();
  });
  document.addEventListener("click", event => {
    if (event.target.closest("[data-open-mobile-search]")) {
      sheet.append(widget);
      setupPageSearch(currentRouteKey());
      sheet.showModal();
      $("#page-search-input").focus();
    }
    if (event.target.closest("#mobile-search-sheet a[href]")) {
      sheet.close();
      returnWidget();
    }
  }, true);
}

function mobileProfileOptions() {
  const scope = mobileRouteScope();
  if (!scope) return "";
  const primaryItems = mobileNavigationItems(mobilePrimaryProfile(), scope);
  const links = Object.values(visibleNavGroups(scope)).flat().filter(([key]) => !primaryItems.includes(navKeyRoute(key)));
  const unitOptions = (auth.units || []).map(unit => `<option value="${Number(unit.id)}" ${Number(unit.id) === currentUnit ? "selected" : ""}>${esc(unit.name)}</option>`).join("");
  return `<section class="my-profile-section mobile-profile-tools">
    <h2>Preferências</h2>
    ${(auth.units || []).length > 1 ? `<label>Unidade ativa<select id="profile-unit-picker">${unitOptions}</select></label>` : ""}
    <button type="button" id="profile-theme">Mudar aparência</button>
    <button type="button" id="profile-install-app" hidden>Instalar o app</button>
    <button type="button" id="profile-logout">Sair da conta</button>
  </section>${links.length ? `<section class="my-profile-section"><h2>Mais áreas</h2><nav class="mobile-profile-links" aria-label="Mais áreas">${links.map(([key,label]) => `<a href="${navHref(key)}">${esc(label)}</a>`).join("")}</nav></section>` : ""}`;
}

function syncCompactControls() {
  const footer=$("#sidebar-footer"), actions=$("#topbar-actions"), theme=$("#theme-toggle");
  const account=document.querySelector(".account-menu");
  if(!footer||!actions||!theme||!account)return;
  if(mobileMedia.matches)actions.append(account,theme);
  else footer.append(theme,account);
}

function syncShell() {
  syncCompactControls();
  renderMobileShell();
  const name = auth?.name || "Administrador";
  const email = auth?.email || "Acesso à rede";
  const profiles = (auth?.profiles || []).map(profile => profile.name).filter(Boolean).join(", ") || "Acesso à rede";
  const initials = authInitials(name);
  const setText = (selector, text) => { const element = $(selector); if (element) element.textContent = text; };
  setText("#account-menu-name", name);
  setText("#account-menu-email", email);
  setText("#account-menu-profiles", profiles);
  for (const selector of ["#account-avatar", "#account-menu-avatar"]) {
    const element = $(selector);
    if (!element) continue;
    if (auth?.hasPhoto) element.innerHTML = `<img src="${esc(myPhotoUrl(Date.now()))}" alt="">`;
    else element.textContent = initials;
  }
  const accountButton = $("#account-button");
  if (accountButton) accountButton.setAttribute("aria-label", `Abrir conta de ${name}`);
  const footer = $("#sidebar-footer");
  if (footer) footer.hidden = !auth;
  const route=currentRouteKey();
  setText("#module-title", routeTitles[route] || $("#app h1")?.innerText?.trim() || "Now");
  setupPageSearch(route);
  const title = currentDocumentTitle();
  document.title = title ? `${title} · Now` : "Now — Gestão de projetos sociais";
  if (!auth?.selectedUnit) closeAccountMenu();
  syncNotifications();
}

async function syncNotifications() {
  const bell = $("#notification-bell");
  const badge = $("#notification-badge");
  const shell = $("#notification-shell");
  const panel = $("#notification-panel");
  if (!bell || !badge || !panel) return;
  if (!auth?.selectedUnit) { shell.hidden = true; bell.hidden = true; badge.hidden = true; closeNotificationPanel(); panel.innerHTML = ""; return; }
  const alerts = [];
  try {
    const uniforms = await request(`/api/v1/units/${currentUnit}/uniforms`).catch(() => []);
    const pending = uniforms.filter(item => item.status === "Solicitado").length;
    if (pending) alerts.push({ key:`uniforms-pending:${uniforms.filter(item=>item.status==="Solicitado").map(item=>item.id).sort((a,b)=>a-b).join("-")}`, label: `${pending} solicitação(ões) de uniforme aguardando autorização`, href: "almoxarifado?tab=solicitacoes", title: "Abrir solicitações do estoque" });
  } catch {}
  try {
    const dashboardData = await request("/api/v1/dashboard").catch(() => null);
    const unit = (dashboardData?.units || []).find(item => Number(item.id) === currentUnit) || {};
    if (unit.subjects_without_teacher) alerts.push({ key:`subjects-without-teacher:${unit.subjects_without_teacher}`, label: `${unit.subjects_without_teacher} matéria(s) sem professor atribuído`, href: "disciplinas", title: "Abrir matérias" });
    if (!unit.students) alerts.push({ key:"no-students", label: "Nenhum participante cadastrado nesta unidade", href: "alunos", title: "Abrir participantes" });
  } catch {}
  shell.hidden = false;
  let viewed=new Set();
  try { viewed=new Set((await request(`/api/v1/units/${currentUnit}/notification-views`)).keys||[]); } catch {}
  activeNotifications = alerts.map(alert => ({...alert, viewed:viewed.has(alert.key)}))
    .filter(alert => mobileRouteScope() || !alert.viewed);
  const unread=activeNotifications.filter(alert=>!alert.viewed).length;
  bell.hidden = false;
  badge.hidden = !unread;
  badge.textContent = String(unread);
  bell.setAttribute("aria-label", unread?`${unread} notificação(ões) não visualizada(s)`:"Notificações visualizadas");
  bell.title = activeNotifications[0]?.label||"Nenhuma notificação pendente";
  startNotificationTicker(activeNotifications.filter(alert => !alert.viewed));
  panel.innerHTML = `<div class="notification-panel-head"><strong>Notificações ${unread?`<span class="notification-panel-count">${unread}</span>`:""}</strong>${unread?'<button type="button" class="notification-panel-clear" data-clear-notifications>Limpar</button>':""}</div>${activeNotifications.length ? `<ul class="notification-list">${activeNotifications.map(alert => `<li><a href="#${esc(alert.href)}" title="${esc(alert.title)}">${esc(alert.label)}<small>${alert.viewed?"Visualizada · pendente de resolução":"Não visualizada · pendente de resolução"}</small></a></li>`).join("")}</ul>` : '<p class="notification-empty">Nenhuma notificação no momento.</p>'}`;
  const clear = panel.querySelector("[data-clear-notifications]");
  if (clear && mobileRouteScope()) clear.textContent = "Marcar todas como lidas";
  clear?.addEventListener("click", markNotificationsViewed);
  if (!activeNotifications.length) closeNotificationPanel();
}

function startNotificationTicker(alerts) {
  const box=$("#notification-summary"),track=box?.querySelector(".notification-ticker-track"),sequences=track?.querySelectorAll(".notification-ticker-sequence");
  if(!box||!track||sequences?.length!==2)return;
  const signature=alerts.map(alert=>`${alert.key}:${alert.label}`).join("|");
  if(signature===notificationTickerSignature)return;
  notificationTickerSignature=signature;
  track.getAnimations().forEach(animation=>animation.cancel());
  const labels=alerts.map(alert=>alert.label).filter(Boolean);
  if(!labels.length)labels.push("Nenhuma notificação pendente");
  const fillSequence=sequence=>{
    sequence.replaceChildren();
    labels.forEach((label,index)=>{
      if(index){const separator=document.createElement("span");separator.className="notification-ticker-separator";separator.textContent=" · ";sequence.append(separator);}
      const item=document.createElement("span");item.className="notification-ticker-item";item.textContent=label;sequence.append(item);
    });
  };
  fillSequence(sequences[0]);fillSequence(sequences[1]);
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  sequences[1].hidden=reduced||!alerts.length;
  if(reduced||!alerts.length)return;
  const firstItem=sequences[0].querySelector(".notification-ticker-item");
  const oldDuration=Math.max(3200,Math.min(9000,(firstItem?.textContent.length||1)*68));
  const oldDistance=Math.max(1,firstItem?.getBoundingClientRect().width||0)*2;
  const halfSpeed=oldDistance/oldDuration/2;
  const duration=Math.max(1,sequences[0].getBoundingClientRect().width/halfSpeed*2);
  track.animate([{transform:"translateX(0)"},{transform:"translateX(-50%)"}],{duration,easing:"linear",iterations:Infinity});
}

async function markNotificationsViewed() {
  const keys=activeNotifications.filter(alert=>!alert.viewed).map(alert=>alert.key);
  if(!keys.length)return;
  try { await request(`/api/v1/units/${currentUnit}/notification-views`,{method:"POST",body:JSON.stringify({keys})});await syncNotifications(); }
  catch(error){reportError(error);}
}

function openNotificationPanel() {
  const bell = $("#notification-bell"), panel = $("#notification-panel");
  if (!bell || !panel) return;
  panel.hidden = false;
  bell.setAttribute("aria-expanded", "true");
  const rect = ( $("#notification-shell")||bell ).getBoundingClientRect();
  const width = panel.offsetWidth, height = panel.offsetHeight;
  let left = window.matchMedia("(min-width: 1100px)").matches ? Math.max(12, rect.right - width) : rect.left;
  left = Math.min(left, Math.max(12, document.documentElement.clientWidth - width - 12));
  let top = rect.bottom + 8;
  if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 8);
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
  // A barra com backdrop-filter pode ser o bloco de referência do painel fixo.
  if (mobileRouteScope()) {
    const bounds = panel.getBoundingClientRect();
    const offsetX = bounds.left - left, offsetY = bounds.top - top;
    panel.style.left = `${left - offsetX}px`;
    panel.style.top = `${top - offsetY}px`;
  }
}

function cancelNotificationPanelClose() {
  if (notificationCloseTimer != null) window.clearTimeout(notificationCloseTimer);
  notificationCloseTimer = null;
}

function scheduleNotificationPanelClose() {
  cancelNotificationPanelClose();
  notificationCloseTimer = window.setTimeout(() => {
    const shell = $("#notification-shell"), panel = $("#notification-panel");
    if (!shell?.matches(":hover") && !panel?.matches(":hover")) closeNotificationPanel();
    notificationCloseTimer = null;
  }, 180);
}

function closeNotificationPanel() {
  cancelNotificationPanelClose();
  const bell = $("#notification-bell"), panel = $("#notification-panel");
  if (!panel) return;
  panel.hidden = true;
  bell?.setAttribute("aria-expanded", "false");
}

function toggleNotificationPanel() {
  const panel = $("#notification-panel");
  if (!panel) return;
  if (panel.hidden) openNotificationPanel();
  else closeNotificationPanel();
}

function focusMain() {
  const app = $("#app");
  const heading = app?.querySelector("h1");
  if (heading) {
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}

function announce(message) {
  const live = $("#live-region");
  if (live) live.textContent = message;
}

function loadingPage() {
  return `<div class="loading-state" role="status" aria-label="Carregando">
    <span class="skeleton skeleton-eyebrow"></span>
    <span class="skeleton skeleton-title"></span>
    <div class="skeleton-grid">${'<span class="skeleton skeleton-card"></span>'.repeat(4)}</div>
    <span class="skeleton skeleton-line"></span>
    <span class="skeleton skeleton-line short"></span>
  </div>`;
}

async function logout() {
  forgetOfflineSession();
  responseCache.clear();
  inflightRequests.clear();
  try { await request("/api/v1/auth/logout", { method: "POST" }); } catch {}
  auth = null;
  clearLoginChallenge();
  closeAccountMenu();
  setNavOpen(false);
  location.hash = "entrar";
  render();
}

function initShell() {
  initMobileSearch();
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    if (typeof event.prompt !== "function") return;
    installEvent = event;
    syncInstallPrompt();
  });
  window.addEventListener("appinstalled", () => { installEvent = null; dismissInstallation(); });
  standaloneMedia.addEventListener("change", syncInstallPrompt);
  $("#now-install-action").onclick = promptInstallation;
  $("#now-install-dismiss").onclick = dismissInstallation;
  document.addEventListener("click", event => {
    if (event.target.closest("#profile-install-app")) void promptInstallation();
  });
  document.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.dataset.noReturn === "true" || form.closest(".auth-card")
            || ["login-form", "verify-form", "access-request-form", "reset-form"].includes(form.id)) {
      pendingFormView = null;
      lastFormView = null;
      return;
    }
    pendingFormView = {url: currentUrl(), scrollY: window.scrollY};
    clearTimeout(pendingFormTimer);
    pendingFormTimer = setTimeout(() => { pendingFormView = null; }, 30000);
  }, true);
  applyTheme(localStorage.getItem("asu-theme") || "system");
  setNavOpen(false);

  $("#theme-toggle")?.addEventListener("click", () => {
    const current = localStorage.getItem("asu-theme") || "system";
    const next = current === "system" ? "light" : current === "light" ? "dark" : "system";
    applyTheme(next, { announce: true });
  });
  themeMedia.addEventListener("change", () => {
    if ((localStorage.getItem("asu-theme") || "system") === "system") applyTheme("system");
  });

  $("#mobile-menu-button")?.addEventListener("click", () => setNavOpen(!document.body.classList.contains("nav-open")));
  $("#sidebar-backdrop")?.addEventListener("click", () => setNavOpen(false));
  window.addEventListener("scroll", hideNavFlyout, true);
  window.addEventListener("resize", hideNavFlyout);
  window.addEventListener("resize", syncHeadingActions);
  document.addEventListener("click", event=>{if(!event.target.closest(".nav-toggle")&&!event.target.closest("#nav-flyout"))hideNavFlyout();});
  $("#main-nav")?.addEventListener("click", event => { if (event.target.closest("a")) setNavOpen(false); });
  $("#account-button")?.addEventListener("click", event => { event.stopPropagation(); toggleAccountMenu(); });
  $("#account-logout")?.addEventListener("click", logout);
  const notificationShell = $("#notification-shell");
  const notificationPanel = $("#notification-panel");
  const notificationBell = $("#notification-bell");
  notificationShell?.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") { cancelNotificationPanelClose(); openNotificationPanel(); } });
  notificationShell?.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") scheduleNotificationPanelClose(); });
  notificationShell?.addEventListener("focusout", event => { if (!notificationShell.contains(event.relatedTarget)) closeNotificationPanel(); });
  notificationPanel?.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") cancelNotificationPanelClose(); });
  notificationPanel?.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") scheduleNotificationPanelClose(); });
  notificationBell?.addEventListener("focus", event => { if (window.matchMedia("(hover: hover)").matches) openNotificationPanel(); });
  notificationBell?.addEventListener("click", event => { event.stopPropagation(); if (window.matchMedia("(hover: hover)").matches) openNotificationPanel(); else toggleNotificationPanel(); });
  $("#notification-mark-viewed")?.addEventListener("click", event => { event.stopPropagation(); markNotificationsViewed(); });
  $("#notification-panel")?.addEventListener("click", event => { if (event.target.closest("a")) closeNotificationPanel(); });

  document.addEventListener("click", event => {
    if (event.target.closest('a[href^="#"]')) {
      pendingFormView = null;
      lastFormView = null;
    }
    if (!event.target.closest(".account-menu") && !event.target.closest("#account-menu")) closeAccountMenu();
    if (!event.target.closest(".notification-shell")) closeNotificationPanel();
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeNotificationPanel();
    if (event.key !== "Escape") return;
    if (document.body.classList.contains("nav-open")) {
      setNavOpen(false);
      $("#mobile-menu-button")?.focus();
    }
    if (!$("#account-menu")?.hidden) {
      closeAccountMenu();
      $("#account-button")?.focus();
    }
  });
  const syncSurface = () => {
    syncCompactControls();
    setNavOpen(false);
    const routeState = resolveRoute();
    const scope = mobileRouteScope();
    const wasGated = navGated;
    renderNav(routeState.route);
    if (Boolean(scope) === wasGated) return;
    renderMobileShell();
    setupPageSearch(routeState.route);
    const hasRouteTabs = ["inicio","perfil","aulas","diario","registros","calendario","eventos","galeria"].includes(routeState.route);
    if (hasRouteTabs || !allowsMobileRoute(mobileRouteKey(routeState), scope)) render();
  };
  mobileMedia.addEventListener("change", syncSurface);
  coarsePointer.addEventListener("change", syncSurface);
  document.addEventListener("click", event => {
    const dialog = event.target.closest("dialog");
    if (dialog && event.target === dialog) dialog.close();
  });
}

const navIcons = [
  '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  '<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2m2-16a3 3 0 0 1 0 6m2 10v-2a6 6 0 0 0-3-5"/>',
  '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2M9 10h6m-6 4h6m-6 4h3"/>',
  '<path d="m2 9 10-6 10 6-10 6zM6 12v6l6 3 6-3v-6m4-3v8"/>',
  '<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10M7 5l10 5"/>',
  '<path d="M12 8v8m-4-4h8M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>',
  '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/>'
];
let navState = null;
try { navState=JSON.parse(localStorage.getItem("asu-navigation")||"null"); } catch {}
function saveNavState() { try { localStorage.setItem("asu-navigation",JSON.stringify(navState)); } catch {} }
const navIconIndex = {"Início":0,"Pessoas e turmas":1,"Inscrições":2,"Pedagógico":3,"Almoxarifado":4,"Sistema e API":5,"Administração":6};
const navKeyRoute = key => key.split("?")[0];
const navTabDefaults = {calendario:"calendar",anos:"anos"};
const accessTabs = [{key:"usuarios",label:"Usuários"},{key:"convites",label:"Convites"},{key:"solicitacoes",label:"Solicitações"},{key:"perfis",label:"Perfis"},{key:"permissoes",label:"Permissões"},{key:"auditoria",label:"Auditoria"}];
const accessRouteKeys = new Set(accessTabs.map(item=>item.key));
const navHref = key => key.includes("?")?`/${navKeyRoute(key)}?${key.split("?")[1]}`:key.startsWith("almox-")?routePath("almoxarifado",new URLSearchParams({tab:key.slice(6)})):accessRouteKeys.has(key)?routePath("usuarios",new URLSearchParams({tab:key})):`/${key}${["alunos","uniformes","matriculas"].includes(key)&&params().get("student")?`?student=${Number(params().get("student"))}`:""}`;
const navKeyActive = key => (key.includes("?")||navTabDefaults[key])?(currentRouteKey()===navKeyRoute(key)&&(new URLSearchParams(key.split("?")[1]||"").get("tab")||navTabDefaults[navKeyRoute(key)])===(params().get("tab")||navTabDefaults[navKeyRoute(key)])):key.startsWith("almox-")?currentRouteKey()==="almoxarifado"&&(params().get("tab")||"estoque")===key.slice(6):accessRouteKeys.has(key)?currentRouteKey()==="usuarios"&&(params().get("tab")||"usuarios")===key:currentRouteKey()===key;
let navFlyoutGroups = [];
let navFlyoutTimer = null;
let navFlyoutGroup = null;
function hideNavFlyout() {
  clearTimeout(navFlyoutTimer);
  navFlyoutTimer = null;
  navFlyoutGroup = null;
  const flyout=$("#nav-flyout");
  if (flyout) flyout.hidden = true;
}
function scheduleNavFlyoutHide() {
  clearTimeout(navFlyoutTimer);
  navFlyoutTimer = setTimeout(hideNavFlyout, 140);
}
function showNavFlyout(button, index) {
  if (mobileMedia.matches) return;
  const flyout=$("#nav-flyout"), data=navFlyoutGroups[index];
  if (!flyout || !data) return;
  const [group, links]=data;
  clearTimeout(navFlyoutTimer);
  if (navFlyoutGroup !== index) {
    flyout.innerHTML=`<div class="nav-flyout-head">${esc(group)}</div>${links.map(([key,label])=>`<a href="${navHref(key)}" role="menuitem" ${navKeyActive(key)?'aria-current="page"':""}><span>${esc(label)}</span>${navKeyActive(key)?'<span class="nav-current-dot" aria-hidden="true"></span>':""}</a>`).join("")}`;
    navFlyoutGroup=index;
  }
  flyout.hidden=false;
  const rect=button.getBoundingClientRect();
  const sidebar=$("#sidebar")?.getBoundingClientRect();
  const width=flyout.offsetWidth, height=flyout.offsetHeight;
  let left=(sidebar?.right||rect.right)+8;
  if (left+width>window.innerWidth-12) left=Math.max(12,rect.left-width-8);
  let top=rect.top-6;
  if (top+height>window.innerHeight-12) top=Math.max(12,window.innerHeight-height-12);
  flyout.style.left=`${left}px`;
  flyout.style.top=`${top}px`;
}
const mobileNavLinks = {
  "Inscrições": ["historico-unidade"],
  "Pedagógico": ["diario", "registros", "revisao", "resultados", "eventos", "galeria"]
};

function visibleNavGroups(scope) {
  return Object.fromEntries(Object.entries(navGroups).map(([group, links]) => {
    const extra = scope ? (mobileNavLinks[group] || []).map(key => [key, routeTitles[key]]) : [];
    const visible = [...links, ...extra].filter(([key]) => {
      const route = navKeyRoute(key);
      const mobileRoute = key.startsWith("almox-") ? "almoxarifado" : route;
      return canShowRoute(mobileRoute, scope, route);
    });
    return [group, visible];
  }).filter(([, links]) => links.length));
}

let navGated = false;
function renderNav(route) {
  const scope = mobileRouteScope();
  if (Boolean(scope) !== navGated) navState = null;
  navGated = Boolean(scope);
  const groups = Object.entries(visibleNavGroups(scope));
  const activeGroup=groups.findIndex(([,links])=>links.some(([key])=>navKeyActive(key)));
  if(!navState || navState.route!==route)navState={route,expanded:activeGroup<0?0:activeGroup};
  const accordion=!mobileMedia.matches?false:true;
  const nav=$("#main-nav");
  const scrollTop=nav.scrollTop;
  navFlyoutGroups=groups;
  hideNavFlyout();
  nav.innerHTML=groups.map(([group,links],index)=>{
    const open=accordion&&navState.expanded===index;
    const icon=navIcons[navIconIndex[group]] || navIcons[0];
    return `<section class="nav-group ${index===activeGroup?"is-current-group":""}">
      <h2><button type="button" class="nav-toggle" id="nav-toggle-${index}" aria-expanded="${open}" aria-controls="nav-panel-${index}" aria-label="${esc(group)}" title="${esc(group)}">
        <span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icon}</svg></span>
        <span class="nav-group-name">${esc(group)}</span><svg class="nav-chevron" aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m7 5 5 5-5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button></h2>
      <div class="nav-panel ${open?"is-open":""}" id="nav-panel-${index}" role="region" aria-labelledby="nav-toggle-${index}" ${open?"":"inert"}><div class="nav-links">${links.map(([key,label])=>`<a href="${navHref(key)}" ${navKeyActive(key)?'aria-current="page"':""}><span>${esc(label)}</span>${navKeyActive(key)?'<span class="nav-current-dot" aria-hidden="true"></span>':""}</a>`).join("")}</div></div>
    </section>`;
  }).join("");
  nav.scrollTop=scrollTop;
  nav.querySelectorAll(".nav-toggle").forEach((button,index)=>{
    button.onclick=()=>{
      if(!mobileMedia.matches){
        showNavFlyout(button,index);
        $("#nav-flyout")?.querySelector("a")?.focus({preventScroll:true});
        return;
      }
      navState.expanded=navState.expanded===index?null:index;
      nav.querySelectorAll(".nav-toggle").forEach((toggle,position)=>{
        const open=navState.expanded===position;
        toggle.setAttribute("aria-expanded",String(open));
        const panel=$("#"+toggle.getAttribute("aria-controls"));panel.classList.toggle("is-open",open);panel.inert=!open;
      });
      saveNavState();
    };
    button.addEventListener("pointerenter",()=>showNavFlyout(button,index));
    button.addEventListener("pointerleave",scheduleNavFlyoutHide);
    button.addEventListener("focus",()=>showNavFlyout(button,index));
    button.addEventListener("blur",scheduleNavFlyoutHide);
  });
  const flyout=$("#nav-flyout");
  if (flyout && !flyout.dataset.bound) {
    flyout.dataset.bound="true";
    flyout.addEventListener("pointerenter",()=>clearTimeout(navFlyoutTimer));
    flyout.addEventListener("pointerleave",scheduleNavFlyoutHide);
    flyout.addEventListener("focusin",()=>clearTimeout(navFlyoutTimer));
    flyout.addEventListener("focusout",event=>{if(!flyout.contains(event.relatedTarget))scheduleNavFlyoutHide();});
    flyout.addEventListener("click",event=>{if(event.target.closest("a"))hideNavFlyout();});
  }
  saveNavState();
}

async function loadUnits(force = false) {
  if (!force && units.length && Date.now() - unitsLoadedAt < 300_000) {
    $("#unit-picker").innerHTML = units.map(unit=>`<option value="${unit.id}" ${unit.id===currentUnit?"selected":""}>${esc(unit.name)}</option>`).join("");
    return;
  }
  units = await request("/api/v1/units", {cache: force ? false : true});
  unitsLoadedAt = Date.now();
  if (!units.some(unit => unit.id === currentUnit)) currentUnit = units[0]?.id;
  $("#unit-picker").innerHTML = units.map(unit=>`<option value="${unit.id}" ${unit.id===currentUnit?"selected":""}>${esc(unit.name)}</option>`).join("");
  const unitPicker=$("#unit-picker");
  if(unitPicker) unitPicker.disabled = units.length===0;
}

async function mobileHome() {
  const primaryProfile = mobilePrimaryProfile();
  const scope = mobileRouteScope();
  const unitPath = `/api/v1/units/${currentUnit}`;
  const overview = primaryProfile === "NETWORK_ADMIN";
  const stock = primaryProfile === "STOCK";
  const can = key => canShowRoute(key, scope);
  const optional = path => request(path).catch(() => null);
  const notesRequested = params().get("view") === "notas";
  const canReadInsights = hasPermission("intelligence.read");
  const loadEvents = profile => profile === "STUDENT" && !notesRequested && can("eventos")
    ? optional(`${unitPath}/events`) : null;
  const loadInsights = profile => profile === "UNIT_DIRECTOR" && canReadInsights
    ? optional(`${unitPath}/intelligence/insights`) : [];
  const [portal, defaultEvents, stockItems, uniforms, summary, defaultInsights] = await Promise.all([
    overview || stock ? null : optional(`${unitPath}/portal`),
    loadEvents(primaryProfile),
    stock && can("almoxarifado") ? optional(`${unitPath}/stock/items`) : null,
    stock && can("uniformes") ? optional(`${unitPath}/uniforms`) : null,
    overview ? optional("/api/v1/dashboard") : null,
    loadInsights(primaryProfile)
  ]);
  const profile = portal?.kind || primaryProfile;
  const notes = profile === "STUDENT" && notesRequested;
  const [events, insights] = profile === primaryProfile
    ? [defaultEvents, defaultInsights]
    : await Promise.all([loadEvents(profile), loadInsights(profile)]);
  const unitName = portal?.unit?.name || units.find(unit => Number(unit.id) === currentUnit)?.name || "";
  const roleGreetings = {TEACHER:"Olá, Educador", SECRETARY:"Olá, Secretaria"};
  const greeting = roleGreetings[profile] || (auth.name ? `Olá, ${auth.name.split(/\s+/)[0]}` : "Olá");
  const today = new Date().toLocaleDateString("sv-SE");
  const greetingContext = profile === "TEACHER" ? formatDate(today) : unitName;
  const empty = (text, suggestion) => `<div class="mobile-home-empty">${mobileEmptyState(text, suggestion)}</div>`;
  const unavailable = () => empty("Não foi possível carregar estes dados.", "Atualize a página para tentar novamente.");
  const section = (title, html) => `<section class="mobile-home-section"><h2>${title}</h2>${html}</section>`;
  const list = (rows, fallback, suggestion) => rows.length ? `<ul class="mobile-home-list">${rows.map(([title, detail]) =>
    `<li><strong>${esc(title)}</strong>${detail ? `<small>${esc(detail)}</small>` : ""}</li>`).join("")}</ul>` : empty(fallback, suggestion);
  const metric = (title, value, key, detail = "", query = "") => {
    const content = `<span>${esc(title)}</span><strong>${esc(value ?? "—")}</strong>${detail ? `<small>${esc(detail)}</small>` : ""}`;
    return key && can(key) ? `<a class="mobile-home-metric" href="/${key}${esc(query)}">${content}</a>` : `<div class="mobile-home-metric">${content}</div>`;
  };
  const grid = html => `<div class="mobile-home-grid">${html}</div>`;
  const group = html => `<div class="mobile-home-group">${html}</div>`;
  const link = (key, label, query = "") => can(key) ? `<a class="mobile-home-link" href="/${key}${esc(query)}">${esc(label)}</a>` : "";
  let content = "";
  if (profile === "TEACHER" && portal) {
    const agenda = (portal.agenda || []).filter(item => item.date === today && item.status !== "CANCELADA")
      .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
    const plans = can("aulas") ? portal.pendingPlans?.length || 0 : 0;
    const diaries = can("diario") ? portal.counts?.overdueDiaries ?? 0 : 0;
    const total = plans + diaries;
    content = section("Agenda do dia", list(agenda.slice(0, 2).map(item => [
      item.subjectName || item.className || "Aula", [item.startsAt?.slice(0, 5), item.className].filter(Boolean).join(" · ")
    ]), "Nenhuma aula agendada para hoje.", "Confira a programação com a coordenação.") +
      link("diario", "Abrir diário") + (agenda.length > 2 ? link("aulas", "Ver agenda completa") : ""));
    if (can("aulas") || can("diario")) {
      content += section(`${total} ${total === 1 ? "pendência" : "pendências"}`, group(
        (can("aulas") ? metric("Planejamentos pendentes", plans, "aulas") : "") +
        (can("diario") ? metric("Diários atrasados", diaries, "diario") : "")
      ));
    }
  } else if (profile === "SECRETARY" && portal) {
    const counts = portal.counts || {};
    const documents = can("documentos-aluno");
    const enrollment = can("matriculas");
    if (documents) {
      content += metric("Documentos pendentes", counts.pendingDocuments, "documentos-aluno", "Ver fila", enrollment ? "?fila=pendentes" : "");
    }
    if (enrollment) {
      content += section("Matrículas e pré-matrículas", group(
        metric("Matrículas ativas", counts.activeEnrollments, "matriculas", "", "?status=Ativa") +
        metric("Pré-matrículas para revisão", counts.applications, "prematriculas", "Revisar", "?fila=pendentes")
      ));
    }
    if (hasPermission("people.create")) content += link("alunos", "Novo participante", "?new=1");
    if (!content) content = link("alunos", "Ver participantes") || empty("Nenhuma fila disponível.", "Confira seu acesso com a direção.");
  } else if (profile === "UNIT_DIRECTOR" && portal) {
    const counts = portal.counts || {};
    const severityLabels = {critical:"Crítico", warning:"Atenção", info:"Informativo"};
    const severityRank = {critical:0, warning:1, info:2};
    const attention = insights?.slice().sort((a,b) =>
      (severityRank[a.severity] ?? 2) - (severityRank[b.severity] ?? 2)
    ).slice(0, 2).map(item => {
      const severity = Object.hasOwn(severityLabels, item.severity) ? item.severity : "info";
      return `<a class="mobile-home-metric mobile-insight insight-${severity}" href="/inicio?attention=${encodeURIComponent(item.key)}">
        <small>${severityLabels[severity]}</small><span>${esc(item.title)}</span><strong>${esc(item.count)}</strong>
      </a>`;
    }).join("");
    if (canReadInsights) {
      content += section("Pontos de atenção", insights === null ? unavailable() :
        attention ? grid(attention) : empty("Nenhuma pendência apontada.", "Acompanhe os indicadores da unidade abaixo."));
    }
    if (can("revisao")) {
      const plan = portal.pendingPlans?.[0];
      content += section("Revisão pedagógica", group(
        metric("Planejamentos pendentes", counts.pendingPlans, "revisao") +
        (plan ? link("revisao", plan.title, `?plan=${Number(plan.id)}`) : "")
      ));
    }
    content += section("Resumo da unidade", `<div class="mobile-home-indicators">${metric("Alunos", counts.students) +
      metric("Turmas", counts.classes) + metric("Matrículas ativas", counts.activeEnrollments)}</div>`);
  } else if (profile === "STUDENT" && portal) {
    const subjects = portal.subjects || [];
    const selectedSubject = notes && subjects.find(item => String(item.id) === params().get("materia"));
    const marks = (portal.marks || []).filter(item => !selectedSubject || Number(item.subjectId) === Number(selectedSubject.id));
    const attendance = marks.filter(item => ["P","F"].includes(item.attendance));
    const frequency = attendance.length ? `${Math.round(100 * attendance.filter(item => item.attendance === "P").length / attendance.length)}%` : "—";
    const marksList = list((notes ? marks : marks.slice(0, 3)).map(item => [item.subjectName, [
      item.date && formatDate(item.date), item.grade == null ? "" : `Nota ${item.grade}`,
      item.attendance === "P" ? "Presente" : item.attendance === "F" ? "Falta" : ""
    ].filter(Boolean).join(" · ")]), "Nenhum lançamento disponível.", selectedSubject ? "Selecione outra matéria." : "Confira novamente após a próxima aula.");
    const filter = notes ? `<label>Matéria<select id="mobile-notes-subject" ${subjects.length ? "" : "disabled"}>
      <option value="">${subjects.length ? "Todas as matérias" : "Nenhuma matéria vinculada"}</option>${subjects.map(item =>
        `<option value="${Number(item.id)}" ${item === selectedSubject ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select></label>` : "";
    if (!notes && can("eventos")) {
      const upcoming = (events || []).filter(item => Date.parse(item.startsAt) >= Date.now() && item.status !== "CANCELADO")
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, 2);
      content += section("Próximos eventos", events === null ? unavailable() :
        list(upcoming.map(item => [item.title, formatDateTime(item.startsAt)]), "Nenhum evento agendado.", "Confira a lista de eventos.") +
        link("eventos", "Ver eventos"));
    }
    content += section(notes ? "Lançamentos" : "Notas recentes", filter + marksList +
      `<p class="mobile-home-frequency">Frequência <strong>${frequency}</strong></p>` +
      (notes ? "" : link("inicio", "Ver notas e frequência", "?view=notas")));
    if (!notes) {
      content += section("Minhas matérias", list(subjects.map(item => [
        item.name, [item.teacherName || "Sem educador", item.className || portal.student?.className || "Sem turma"].filter(Boolean).join(" · ")
      ]), "Nenhuma matéria vinculada.", "Confira sua turma com a secretaria."));
    }
  } else if (stock) {
    const zeroStock = (stockItems || []).filter(item => Number(item.balance) <= 0);
    content = section("Almoxarifado", grid(
      metric("Solicitações aguardando autorização", uniforms?.filter(item => item.status === "Solicitado").length, "uniformes") +
      metric("Materiais sem saldo", stockItems ? zeroStock.length : null, "almoxarifado", zeroStock[0]?.name)
    ) + (hasPermission("stock.manage") ? link("almoxarifado", "Novo movimento", "?tab=movimentos&modal=nova-movimentacao") : ""));
  } else if (overview) {
    content = '<p class="mobile-home-notice">Gestão completa disponível no desktop.</p>' +
      section("Resumo por unidade", summary ? (summary.units || []).map(unit =>
        `<article class="mobile-home-unit"><h3>${esc(unit.name)}</h3>${grid(
          metric("Participantes", unit.students) + metric("Turmas", unit.classes) +
          metric("Matrículas ativas", unit.active_enrollments) + metric("Matérias sem educador", unit.subjects_without_teacher)
        )}</article>`).join("") || empty("Nenhuma unidade disponível.") : unavailable());
  } else {
    content = unavailable();
  }
  return `<div class="mobile-home">${notes ? pageTitle("Notas e frequência") : `
    <h1 class="sr-only">Visão geral</h1>
    <header>
      <p class="mobile-home-greeting"><strong>${esc(greeting)}</strong><span>${esc(greetingContext)}</span></p>
      ${["SECRETARY","UNIT_DIRECTOR"].includes(profile) ? `<small class="mobile-home-scope">Todos os anos letivos · ${esc(formatDate(today))}</small>` : ""}
    </header>`}
    ${content}</div>`;
}

const accessDeniedPage = () => pageTitle("Acesso não autorizado")+`<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p><p><a class="button-secondary" href="#inicio">Voltar ao início</a></p>`;

function renderOfflinePage(app, sessionKey) {
  const message = sessionKey
    ? "Para acessar os dados da última sessão salva neste navegador, escolha Continuar offline."
    : "As telas visitadas recentemente ficam disponíveis quando há dados salvos. Os dados voltam a atualizar quando a conexão retornar.";
  app.innerHTML = pageTitle("Sem conexão agora") + `<p class="notice">${message}</p><div class="actions">
    ${sessionKey ? '<button type="button" id="continue-offline">Continuar offline</button>' : ''}
    <button type="button" id="retry-offline"${sessionKey ? ' class="button-secondary"' : ''}>Tentar novamente</button>
  </div>`;
  $("#retry-offline").onclick = retryConnection;
  if (sessionKey) $("#continue-offline").onclick = () => {
    if (authLoading) return;
    const saved = availableOfflineSession();
    if (saved?.key === sessionKey) {
      auth = saved.auth;
      clearLoginChallenge();
    }
    void render();
  };
  connectionState("Sem conexão agora", false);
}

async function dashboard() {
  const attentionKey=params().get("attention");
  if (mobileRouteScope() && !attentionKey) return mobileHome();
  if(attentionKey){
    if (!hasPermission("intelligence.read")) return accessDeniedPage();
    const report=await request(`/api/v1/units/${currentUnit}/intelligence/insights/${encodeURIComponent(attentionKey)}`);
    const cell=value=>{
      if(value==null||value==="")return "—";
      if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value))return formatDate(value);
      if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(value))return formatDateTime(value);
      return value;
    };
    const rows=report.rows.map(row=>`<tr>${row.map(value=>`<td>${esc(cell(value))}</td>`).join("")}</tr>`).join("");
    const actions=`<div class="actions page-heading-actions" data-heading-actions><a class="icon-action" href="#inicio" aria-label="Voltar à visão geral" title="Voltar à visão geral">${icons.back}</a><button type="button" class="icon-action" data-print-report data-print-landscape aria-label="Imprimir ${esc(report.title)}" title="Imprimir em paisagem">${icons.print}</button></div>`;
    return pageTitle(report.title,actions,"Relatório")+`<main class="dashboard-page attention-report-page"><p class="attention-report-description">${esc(report.description)}</p>${table(report.headers,rows)}</main>`;
  }
  const data = await request("/api/v1/dashboard");
  const unit = data.units.find(item => Number(item.id) === currentUnit) || {};
  data.totals = {students:unit.students||0, classes:unit.classes||0, activeEnrollments:unit.active_enrollments||0, subjectsWithoutTeacher:unit.subjects_without_teacher||0};
  const insights = hasPermission("intelligence.read") ? await request(`/api/v1/units/${currentUnit}/intelligence/insights`).catch(()=>[]) : [];
  const cards = [["Alunos cadastrados",data.totals.students,"alunos"],["Turmas",data.totals.classes,"turmas"],["Matrículas ativas",data.totals.activeEnrollments,"matriculas"],["Matérias sem professor",data.totals.subjectsWithoutTeacher,"disciplinas"]]
    .map(([label,value,route])=>`<a class="dash-card" href="#${route}" aria-label="${label}: ${value}. Consultar"><span class="dash-card-label">${label}</span><strong>${value}</strong><svg class="dash-card-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg></a>`).join("");
  const rows=data.units.map(unit=>`<tr class="dash-unit-row ${Number(unit.id)===currentUnit?"is-current":""}" data-switch-unit="${unit.id}" tabindex="0" role="button" aria-label="Alternar para ${esc(unit.name)}"><td>${esc(unit.name)}</td><td>${unit.students}</td><td>${unit.classes}</td><td>${unit.active_enrollments}</td><td>${unit.subjects_without_teacher}</td></tr>`).join("");
  const attentionLabels={
    photos:["Fotos pendentes","Sem foto na ficha"],
    documents:["Documentos pendentes","Documentação incompleta"],
    teachers:["Sem educador","Atividades sem vínculo"],
    events:["Próximos eventos","Eventos programados"],
  };
  const attentionCards=insights.map(item=>{
    const [title,caption]=attentionLabels[item.key]||[item.title,item.description];
    return `<a class="dash-card dash-insight insight-${esc(item.severity)}" href="#inicio?attention=${encodeURIComponent(item.key)}" aria-label="${esc(title)}: ${item.count} registros. ${esc(caption)}"><span class="dash-card-label">${esc(title)}</span><strong>${item.count}</strong><small>${esc(caption)}</small></a>`;
  }).join("");
  const alerts=attentionCards?`<section class="dash-section attention-block"><header class="dash-section-head"><h2>Pontos de atenção</h2><span>Pendências operacionais</span></header><div class="dash-grid">${attentionCards}</div></section>`:"";
  const portalData=await request(`/api/v1/units/${currentUnit}/portal`).catch(()=>null);
  const portalBlock=portalBlockFor(portalData);
  return pageTitle("Visão geral",`<span class="heading-unit">${esc(unit.name||"")}</span>`)+`<main class="dashboard-page dash">${previewMode?'<p class="notice preview-notice"><strong>Modo de visualização:</strong> os dados são demonstrativos e reiniciam ao atualizar a página.</p>':""}${portalBlock}<section class="dash-grid">${cards}</section>${alerts}<section class="dash-section dash-units"><header class="dash-section-head"><h2>Resumo por unidade</h2><span>Clique para alternar</span></header>${table(["Unidade","Alunos","Turmas","Matrículas ativas","Sem professor"],rows)}</section></main>`;
}

function portalBlockFor(data) {
  if(!data||data.kind==="NETWORK_ADMIN") return "";
  const kindLabels={STUDENT:"Área do aluno",TEACHER:"Área do educador",SECRETARY:"Área da secretaria",UNIT_DIRECTOR:"Área da direção"};
  const title=kindLabels[data.kind]||"Meu painel";
  if(data.kind==="STUDENT"){
    const subjects=(data.subjects||[]).map(item=>`<li>${esc(item.name)} · ${esc(item.teacherName||"Sem educador")}</li>`).join("");
    const marks=(data.marks||[]).slice(0,8).map(item=>`<tr><td>${esc(item.subjectName)}</td><td>${item.date?esc(formatDate(item.date)):"—"}</td><td>${item.grade??"—"}</td><td>${item.attendance??"—"}</td></tr>`).join("");
    return `<section class="dashboard-block dashboard-portal"><h2>${title}</h2><p><strong>${esc(data.student?.name||"")}</strong> · ${esc(data.student?.className||"Sem turma")} · ${esc(data.student?.yearName||"")}</p><div class="form-grid"><div><h3>Minhas matérias</h3><ul>${subjects||"<li>Nenhuma matéria.</li>"}</ul></div><div><h3>Notas e frequência</h3>${table(["Matéria","Data","Nota","Presença"],marks||`<tr><td colspan="4">Sem lançamentos.</td></tr>`)}</div></div></section>`;
  }
  if(data.kind==="TEACHER"){
    const agenda=(data.agenda||[]).slice(0,10).map(item=>`<tr><td>${item.date?esc(formatDate(item.date)):"—"}</td><td>${esc(item.startsAt||"")}</td><td>${esc(item.className)}</td><td>${esc(item.subjectName)}</td><td>${esc(item.planTitle||"Sem plano")}</td></tr>`).join("");
    return `<section class="dashboard-block dashboard-portal"><h2>${title}</h2><div class="form-grid"><div><h3>Minhas turmas</h3><ul>${(data.classes||[]).map(item=>`<li>${esc(item.name)}</li>`).join("")||"<li>Nenhuma turma vinculada.</li>"}</ul></div><div><h3>Pendências</h3><ul>${(data.pendingPlans||[]).map(item=>`<li>${esc(item.title)} · ${esc(item.status)}</li>`).join("")||"<li>Nenhuma pendência.</li>"}</ul></div></div><h3>Agenda</h3>${table(["Data","Início","Turma","Matéria","Planejamento"],agenda||`<tr><td colspan="5">Sem aulas programadas.</td></tr>`)}</section>`;
  }
  const counts=data.counts||{};
  const countLabels={students:"Alunos",activeEnrollments:"Matrículas ativas",applications:"Inscrições",pendingDocuments:"Documentos pendentes",classes:"Turmas",teachers:"Educadores",pendingPlans:"Planejamentos pendentes",approvedPlans:"Planejamentos aprovados"};
  const cards=Object.entries(counts).map(([key,value])=>`<article class="metric"><span>${esc(countLabels[key]||key)}</span><strong>${value}</strong></article>`).join("");
  const scope=mobileRouteScope();
  const planHref=item=>!scope?`#aulas?plan=${item.id}`:(scope.has("revisao")?`#revisao?plan=${item.id}`:"");
  const queue=(data.pendingPlans||[]).slice(0,8).map(item=>`<tr><td>${planHref(item)?`<a href="${planHref(item)}">${esc(item.title)}</a>`:esc(item.title)}</td><td>${esc(item.teacherName||"—")}</td><td>${esc(item.status)}</td></tr>`).join("");
  return `<section class="dashboard-block dashboard-portal"><h2>${title}</h2><section class="overview">${cards}</section>${queue?table(["Planejamento","Educador","Situação"],queue):""}</section>`;
}

async function unitsPage() {
  const selected=units.find(unit=>unit.id===Number(params().get("unit")));
  const rows=units.map(unit=>`<tr><td>${esc(unit.name)}</td><td>${esc(unit.address)}</td><td>${unit.logo?`<a href="${esc(unit.logo)}" target="_blank" rel="noopener">Abrir</a>`:"—"}</td><td class="row-actions"><button type="button" class="icon-action" data-edit-unit="${unit.id}" aria-label="Editar unidade ${esc(unit.name)}" title="Editar unidade">${icons.edit}</button></td></tr>`).join("");
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-open-unit aria-label="Cadastrar unidade" title="Cadastrar unidade">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir unidades" title="Imprimir unidades">${icons.print}</button></div>`;
  const dialog=`<dialog id="unit-dialog" class="settings-dialog" aria-labelledby="unit-dialog-title"><div class="enrollment-action-head"><div><strong id="unit-dialog-title">${selected?"Editar unidade":"Cadastrar unidade"}</strong></div></div><form class="stacked-form application-quick-form" id="unit-form" data-unit="${selected?.id||""}"><div class="form-grid">${input("name","Nome","text",true,value(selected?.name))}${input("address","Endereço","text",false,value(selected?.address))}${input("logo","URL da logomarca","url",false,value(selected?.logo))}</div><div class="actions"><button type="submit">${selected?"Salvar alterações":"Cadastrar unidade"}</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form></dialog>`;
  return pageTitle("Unidades", headingActions)+`${table(["Nome","Endereço","Logomarca","Ações"],rows)}${dialog}`;
}

async function peoplePage() {
  const people=await request(`/api/v1/units/${currentUnit}/people`);
  const selected=people.find(item=>item.id===Number(params().get("person")));
  const category=params().get("category")||"",contact=params().get("contact")||"",birth=params().get("birth")||"",email=params().get("email")||"",photo=params().get("photo")||"";
  const matchMissing=(filter,value)=>!filter||(filter==="com"?Boolean(value):!Boolean(value));
  const visible=people.filter(person=>{
    const hasContact=Boolean(person.phone||person.email);
    return (!category||person.category===category)&&matchMissing(contact,hasContact)&&matchMissing(birth,person.birth)&&matchMissing(email,person.email)&&matchMissing(photo,person.hasPhoto);
  });
  const rows=visible.map(person=>`<tr><td>${esc(person.category)}</td><td>${esc(person.name)}</td><td>${esc(person.phone||"—")}</td><td class="row-actions"><a class="icon-action" href="#${person.category==="Aluno"?`alunos?student=${person.id}`:`pessoas?person=${person.id}&edit=1`}" aria-label="Abrir ficha de ${esc(person.name)}" title="Abrir ficha">${icons.profile}</a><button type="button" class="icon-action" data-change-role="${person.id}" data-name="${esc(person.name)}" data-birth="${esc(person.birth||"")}" data-category="${esc(person.category||"Outro")}" aria-label="Alterar papel de ${esc(person.name)}" title="Alterar papel">${icons.roles}</button></td></tr>`).join("");
  const actions=`<div class="actions page-heading-actions people-heading-actions"><button type="button" class="icon-action" data-toggle-person-form aria-label="Cadastrar ou complementar pessoa" title="Cadastrar ou complementar" aria-expanded="false" aria-controls="person-form">${icons.plus}</button><button type="button" class="icon-action" data-print-people aria-label="Imprimir lista de pessoas e responsáveis" title="Imprimir">${icons.print}</button></div>`;
  const filterForm=`<form class="filter-panel" id="people-filter"><label>Categoria<select name="category"><option value="">Todas</option>${personRoleOptions.map(item=>`<option ${category===item?"selected":""}>${item}</option>`).join("")}</select></label><label>Contato<select name="contact"><option value="">Todos</option><option value="com" ${contact==="com"?"selected":""}>Com contato</option><option value="sem" ${contact==="sem"?"selected":""}>Sem contato</option></select></label><label>Nascimento<select name="birth"><option value="">Todos</option><option value="com" ${birth==="com"?"selected":""}>Informado</option><option value="sem" ${birth==="sem"?"selected":""}>Pendente</option></select></label><label>E-mail<select name="email"><option value="">Todos</option><option value="com" ${email==="com"?"selected":""}>Com e-mail</option><option value="sem" ${email==="sem"?"selected":""}>Sem e-mail</option></select></label><label>Foto<select name="photo"><option value="">Todas</option><option value="com" ${photo==="com"?"selected":""}>Com foto</option><option value="sem" ${photo==="sem"?"selected":""}>Sem foto</option></select></label></form>`;
  const dialog=`<dialog id="person-dialog" class="person-dialog${selected?"":" person-create-dialog"}" aria-labelledby="person-dialog-title"><header class="person-dialog-heading"><div><strong id="person-dialog-title">${selected?"Editar pessoa":"Cadastrar pessoa"}</strong><small>${selected?"Atualize os dados do vínculo.":"Responsável, educador ou outro vínculo"}</small></div><button type="button" class="icon-action" data-close-person aria-label="Fechar">${icons.close}</button></header><form class="stacked-form application-quick-form" id="person-form" data-person="${selected?.id||""}">${photoField("photo","Foto da pessoa",selected,currentUnit,selected?.hasPhoto?"Envie uma foto para substituir a atual.":"JPEG, PNG ou WebP · até 2 MB.")}<div class="form-grid"><label>Categoria *<select name="category" required>${personRoleOptions.filter(item=>item!=="Aluno").map(item=>`<option ${selected?.category===item?"selected":""}>${item}</option>`).join("")}</select></label>${input("name","Nome","text",true,`${value(selected?.name)} placeholder="Nome completo"`)}${input("phone","Contato","tel",true,`${value(selected?.phone)} placeholder="(00) 90000-0000"`)}${input("birth","Nascimento","date",true,`${value(selected?.birth)} placeholder="dd/mm/aaaa"`)}<small id="person-age-note" class="person-age-note" hidden>Professor ou educador só pode ter 16 anos ou mais.</small>${input("email","E-mail","email",false,`${value(selected?.email)} placeholder="nome@exemplo.org"`)}<label id="education-field">Formação do educador<input name="education" type="text" ${value(selected?.education)}></label></div><div class="actions person-dialog-actions"><span class="person-dialog-hints" aria-hidden="true"><kbd>Enter</kbd> ${selected?"salvar":"cadastrar"} <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel" data-close-person>Cancelar</button><button>${selected?"Salvar alterações":"Cadastrar pessoa"}</button></div></form></dialog>`;
  return `<div class="page-heading people-page-heading"><div><h1><span class="title-long">Pessoas e responsáveis</span><span class="title-short">Pessoas</span></h1></div>${filterForm}${actions}</div>`+table(["Categoria","Pessoa","Contato","Ações"],rows)+dialog;
}

function guardianFields(prefix, label, guardian = {}, relationshipField = "") {
  return `<fieldset><legend>${esc(label)}</legend>${photoField(`${prefix}Photo`,`Foto — ${label}`,guardian,currentUnit)}<div class="form-grid guardian-editor-fields">${relationshipField}
    ${input(`${prefix}Name`,"Nome completo","text",false,value(guardian.name))}
    ${input(`${prefix}Cpf`,"CPF","text",false,value(guardian.cpf))}
    ${input(`${prefix}RgNumber`,"RG","text",false,value(guardian.rgNumber))}
    ${input(`${prefix}Phone`,"Telefone","tel",false,value(guardian.phone))}
    ${input(`${prefix}Email`,"E-mail","email",false,value(guardian.email))}
    ${input(`${prefix}Occupation`,"Profissão","text",false,value(guardian.occupation))}
    ${input(`${prefix}Workplace`,"Local de trabalho","text",false,value(guardian.workplace))}
    <div class="guardian-editor-options"><label class="check-field"><input name="${prefix}Legal" type="checkbox" ${checked(guardian.legalResponsible)}> Responsável legal</label>
    <input type="hidden" name="${prefix}Financial" value="${guardian.financialResponsible?"on":""}">
    <label class="print-option guardian-pickup-switch"><input name="${prefix}Pickup" type="checkbox" role="switch" ${checked(guardian.authorizedPickup)}><span>Autorizado a buscar</span></label>
    <label class="check-field"><input name="${prefix}Lives" type="checkbox" ${checked(guardian.livesWithStudent)}> Mora com o aluno</label></div>
    <input type="hidden" name="${prefix}Priority" value="${guardian.priority||1}"><input type="hidden" name="${prefix}Notes" value="${esc(guardian.notes||'')}">
  </div></fieldset>`;
}

function healthField(name,label,stored="") {
  const states=["Não informado","Não perguntado","Não sabe informar","Não possui (declarado)","Descrição informada"];
  const state=!stored?"Não informado":states.includes(stored)?stored:"Descrição informada";
  return `<div class="student-health-field"><label>${esc(label)} — informação<select name="${name}State">${states.map(item=>`<option ${item===state?"selected":""}>${item}</option>`).join("")}</select></label>${input(name,"Descrição complementar","text",false,`${value(state==="Descrição informada"?stored:"")} aria-label="Descrição complementar — ${esc(label)}"`)}</div>`;
}
function healthValue(raw,name) { return !raw[name+"State"]||raw[name+"State"]==="Descrição informada" ? raw[name]||"" : raw[name+"State"]; }

function studentFields(detail = null) {
  const student=detail?.student||{};
  const mother=detail?.guardians?.find(item=>item.relationship==="Mãe")||{};
  const father=detail?.guardians?.find(item=>item.relationship==="Pai")||{};
  const other=detail?.guardians?.find(item=>!["Mãe","Pai"].includes(item.relationship))||{};
  return `<fieldset><legend>Identificação do aluno</legend>${photoField("photo","Foto do aluno",student,currentUnit)}<div class="form-grid">
    ${input("name","Nome completo","text",true,value(student.name))}
    ${input("birth","Data de nascimento","date",true,value(student.birth))}
    ${input("cpf","CPF","text",false,value(student.cpf))}
    ${input("rgNumber","Número do RG","text",false,value(student.rgNumber))}
    ${input("rgIssuer","Órgão emissor do RG","text",false,value(student.rgIssuer))}
    ${input("rgState","UF do RG","text",false,`${value(student.rgState)} maxlength="2"`)}
    ${input("rgIssuedOn","Emissão do RG","date",false,value(student.rgIssuedOn))}
    ${input("nationality","Nacionalidade","text",false,value(student.nationality||""))}
    ${input("birthPlace","Naturalidade","text",false,value(student.birthPlace))}
    <label>Gênero<select name="gender"><option value="">Selecione</option><option ${student.gender==="Masculino"?"selected":""}>Masculino</option><option ${student.gender==="Feminino"?"selected":""}>Feminino</option></select></label>
    <input type="hidden" name="raceColor" value="${esc(student.raceColor||"")}">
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
  <fieldset><legend>Saúde e emergência</legend><div class="form-grid student-emergency-fields">
    ${input("emergencyContactName","Contato de emergência","text",false,value(student.emergencyContactName))}
    ${input("emergencyContactPhone","Telefone de emergência","tel",false,value(student.emergencyContactPhone))}
    ${input("bloodType","Tipo sanguíneo","text",false,value(student.bloodType))}
  </div><div class="form-grid student-health-fields">
    ${healthField("allergies","Alergias",student.allergies)}
    ${healthField("medications","Medicamentos",student.medications)}
    ${healthField("disabilities","Deficiências",student.disabilities)}
    ${healthField("specialNeeds","Necessidades e adaptações",student.specialNeeds)}
  </div><label class="check-field"><input name="transportRequired" type="checkbox" ${checked(student.transportRequired)}> Necessita transporte escolar</label>${textarea("notes","Observações importantes",student.notes||"")}</fieldset>
  ${guardianFields("mother","Mãe",mother)}${guardianFields("father","Pai",father)}${guardianFields("other","Outro responsável",other,input("otherRelationship","Vínculo (ex.: avó, tutor)","text",false,`${value(other.relationship)} ${other.id?"readonly":""}`))}`;
}

function buildGuardian(raw,prefix) {
  return {name:raw[`${prefix}Name`]||"",cpf:raw[`${prefix}Cpf`]||"",rgNumber:raw[`${prefix}RgNumber`]||"",
    phone:raw[`${prefix}Phone`]||"",email:raw[`${prefix}Email`]||"",occupation:raw[`${prefix}Occupation`]||"",
    workplace:raw[`${prefix}Workplace`]||"",legalResponsible:raw[`${prefix}Legal`]==="on",
    financialResponsible:raw[`${prefix}Financial`]==="on",authorizedPickup:raw[`${prefix}Pickup`]==="on",
    livesWithStudent:raw[`${prefix}Lives`]==="on",priority:Number(raw[`${prefix}Priority`]||(prefix==="mother"?1:2)),notes:raw[`${prefix}Notes`]||""};
}

function buildStudentPayload(raw) {
  return {name:raw.name,email:raw.email||"",phone:raw.phone||"",birth:raw.birth||null,cpf:raw.cpf||"",
    rgNumber:raw.rgNumber||"",rgIssuer:raw.rgIssuer||"",rgState:raw.rgState||"",rgIssuedOn:raw.rgIssuedOn||null,
    nationality:raw.nationality||"",birthPlace:raw.birthPlace||"",gender:raw.gender||"",raceColor:raw.raceColor||"",
    currentSchool:raw.currentSchool||"",previousSchool:raw.previousSchool||"",postalCode:raw.postalCode||"",
    street:raw.street||"",houseNumber:raw.houseNumber||"",complement:raw.complement||"",district:raw.district||"",
    city:raw.city||"",state:raw.state||"",emergencyContactName:raw.emergencyContactName||"",
    emergencyContactPhone:raw.emergencyContactPhone||"",bloodType:raw.bloodType||"",allergies:healthValue(raw,"allergies"),
    medications:healthValue(raw,"medications"),disabilities:healthValue(raw,"disabilities"),specialNeeds:healthValue(raw,"specialNeeds"),
    transportRequired:raw.transportRequired==="on",notes:raw.notes||"",mother:buildGuardian(raw,"mother"),father:buildGuardian(raw,"father"),additionalGuardians:raw.otherName?[{relationship:raw.otherRelationship||"",person:buildGuardian(raw,"other")}]:[]};
}

function participantMatches(item,filters) {
  if(filters.age){
    const [min,max]=filters.age.split("-");
    if(item.age==null || item.age==="" || Number(item.age)<Number(min) || (max && Number(item.age)>Number(max)))return false;
  }
  if(filters.contact && item.contact!==filters.contact)return false;
  if(filters.photo && item.photo!==filters.photo)return false;
  if(filters.category && item.category!==filters.category)return false;
  return !filters.guardian || normalizeName(item.guardian).includes(normalizeName(filters.guardian));
}

function participantEnrollment(enrollments) {
  if(!enrollments)return "Matrículas indisponíveis";
  const active=enrollments.filter(entry=>entry.status==="Ativa");
  if(!active.length)return "Sem matrícula ativa";
  return active.map(entry=>`${entry.className} · ${entry.status}`).join(" / ");
}

async function studentsPage() {
  const studentId=Number(params().get("student")||0);
  const mobile=mobileRouteScope();
  const showClasses=mobile && hasPermission("enrollment.read");
  if(!studentId){
    const [students,enrollments]=await Promise.all([
      request(`/api/v1/units/${currentUnit}/students`),
      showClasses?request(`/api/v1/units/${currentUnit}/enrollments`).catch(()=>null):null
    ]);
    const byStudent=new Map();
    for(const entry of enrollments||[]){
      if(!byStudent.has(entry.student))byStudent.set(entry.student,[]);
      byStudent.get(entry.student).push(entry);
    }
    const filters=Object.fromEntries(params());
    const {age:ageFilter="",guardian:guardianFilter="",contact:contactFilter=""}=filters;
    const rows=students.map(item=>{
      const age=participantAge(item);
      const fields={age,guardian:`${item.motherName||""} ${item.fatherName||""}`,category:item.category||"Aluno",
        contact:item.phone||item.email?"com":"sem",photo:item.hasPhoto?"com":"sem"};
      if(!mobile && !participantMatches(fields,{age:ageFilter,contact:contactFilter,guardian:guardianFilter}))return "";
      const data=mobile?Object.entries(fields).map(([key,v])=>` data-${key}="${esc(v??"")}"`).join(""):"";
      const identity=mobile?`${avatar(item,currentUnit)}<strong class="participant-name">${esc(item.name)}</strong>`:esc(item.name);
      const classes=showClasses?`<td>${esc(participantEnrollment(enrollments && (byStudent.get(item.id)||[])))}</td>`:"";
      return `<tr${data}><td>${identity}</td>${classes}<td>${age??(item.birth?"Revisar nascimento":"—")}</td><td>${esc(item.phone||item.email||"—")}</td><td>${esc(item.motherName||item.fatherName||"—")}</td><td class="row-actions"><a class="icon-action" href="#alunos?student=${item.id}" aria-label="Abrir ficha de ${esc(item.name)}" title="Abrir ficha">${icons.profile}</a><button type="button" class="icon-action" data-change-role="${item.id}" data-name="${esc(item.name)}" data-birth="${esc(item.birth||"")}" data-category="${esc(fields.category)}" aria-label="Alterar papel de ${esc(item.name)}" title="Alterar papel">${icons.roles}</button></td></tr>`;
    }).join("");
    const ageOptions=[["","Todas"],["0-5","0 a 5 anos"],["6-10","6 a 10 anos"],["11-14","11 a 14 anos"],["15-17","15 a 17 anos"],["18-","18 anos ou mais"]];
    const contacts=[["","Todos"],["com","Com contato"],["sem","Sem contato"]];
    const chip=(field,value,label,type="radio")=>`<label class="participant-chip"><input type="${type}" name="${field}" value="${esc(value)}" ${(filters[field]||"")===value?"checked":""}><span>${esc(label)}</span></label>`;
    const categories=[...new Set(students.map(item=>item.category||"Aluno"))];
    const contactControls=mobile?`<fieldset class="participant-chips"><legend>Contato e foto</legend>
        ${contacts.map(([value,label])=>chip("contact",value,label)).join("")}${chip("photo","sem","Sem foto","checkbox")}</fieldset>
        <fieldset class="participant-chips"><legend>Categoria</legend>${chip("category","","Todas")}${categories.map(category=>chip("category",category,category)).join("")}</fieldset>`
      :`<label>Contato<select name="contact">${contacts.map(([value,label])=>`<option value="${value}" ${contactFilter===value?"selected":""}>${label}</option>`).join("")}</select></label>`;
    const filterForm=`<form class="panel filter-panel" id="student-filter"><label>Idade<select name="age">${ageOptions.map(([value,label])=>`<option value="${value}" ${ageFilter===value?"selected":""}>${label}</option>`).join("")}</select></label><label>Responsável<input name="guardian" value="${esc(guardianFilter)}" placeholder="Nome"></label>${contactControls}</form>`;
    const canCreate=hasPermission("people.create");
    const actions=`<div class="actions page-heading-actions participants-heading-actions"><button type="button" class="icon-action" data-print-participants aria-label="Imprimir lista de participantes" title="Imprimir">${icons.print}</button>${canCreate?`<button type="button" class="participant-new-button" data-open-student-create aria-label="Novo participante" title="Novo participante">${icons.plus}<span>Novo</span></button>`:""}</div>`;
    const createDialog=canCreate?`<dialog id="student-create-dialog" class="enrollment-modal participant-create-dialog" aria-labelledby="student-create-title" aria-describedby="student-create-description"><header class="participant-create-heading"><div><h2 id="student-create-title">Novo participante</h2><small id="student-create-description">Dados iniciais da ficha</small></div><button type="button" class="icon-action" data-close-student-create aria-label="Fechar cadastro">${icons.close}</button></header><form id="student-create-form" class="student-create-form"><div class="enrollment-create-fields"><label>Nome completo *<input name="name" type="text" placeholder="Ex.: Ana Kelly Silva" required></label>${input("birth","Data de nascimento","date",false,'placeholder="dd/mm/aaaa"')}${input("phone","Telefone","tel",false,'placeholder="(00) 90000-0000"')}</div><div class="actions enrollment-create-actions student-create-actions"><span class="participant-create-hints" aria-hidden="true"><kbd>Enter</kbd> cadastrar <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Cadastrar participante</button></div></form></dialog>`:"";
    const heading=`<div class="page-heading participants-page-heading"><div><h1>Participantes <span class="page-heading-count" aria-live="polite">${students.length}</span></h1></div>${actions}</div>`;
    return heading+`${filterForm}${table(["Participante",...(showClasses?["Turma e situação"]:[]),"Idade","Contato","Responsável","Ações"],rows,{wrapperClass:"participant-list"})}${createDialog}`;
  }
  const detail=await request(`/api/v1/units/${currentUnit}/students/${studentId}`);
  if(detail&&!params().has("edit")) {
    const optional=(permission,path,fallback=[])=>hasPermission(permission)?request(path).catch(()=>fallback):Promise.resolve(fallback);
    const [enrollments,documents,uniforms,people,applications]=await Promise.all([
      optional("enrollment.read",`/api/v1/units/${currentUnit}/enrollments`,null),
      optional("documents.read",`/api/v1/units/${currentUnit}/students/${studentId}/documents`),
      optional("stock.read",`/api/v1/units/${currentUnit}/uniforms?student=${studentId}`),
      request(`/api/v1/units/${currentUnit}/people`),
      optional("enrollment.read",`/api/v1/units/${currentUnit}/enrollment-applications`)
    ]);
    window.participantGuardians=detail.guardians;
    const student=detail.student;
    const studentEnrollments=(enrollments||[]).filter(item=>item.student===studentId);
    const studentApplications=applications.filter(item=>item.student===studentId);
    const stars=hasPermission("grades.read")?await request(`/api/v1/units/${currentUnit}/students/${studentId}/stars`).catch(()=>null):null;
    const activePreEnrollments=studentApplications.filter(item=>!["Cancelada","Indeferida"].includes(item.status));
    const age=participantAge(student);
    const phone=String(student.phone||"").replace(/\D/g,"");
    const contactLinks=mobile&&phone?`<div class="participant-contact"><a href="tel:${phone}">Ligar</a><a href="https://wa.me/${[10,11].includes(phone.length)?"55":""}${phone}" target="_blank" rel="noreferrer">WhatsApp</a></div>`:"";
    const display=value=>String(value??"").trim()||"Não informado";
    const dataBlock=(title,rows)=>`<section class="student-profile-data"><h3>${esc(title)}</h3><dl>${rows.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(display(value))}</dd></div>`).join("")}</dl></section>`;
    const action=(href,label,icon)=>`<a class="icon-action" href="${href}" aria-label="${esc(label)}" title="${esc(label)}">${icon}</a>`;
    const actions=`<div class="actions page-heading-actions student-profile-actions" data-heading-actions>
      ${action(`#alunos?student=${studentId}&edit=1`,"Editar ficha",icons.edit)}
      ${action(`#matriculas?student=${studentId}&new=1`,"Inscrever em atividade",icons.plus)}
      <button type="button" class="icon-action" data-print-report aria-label="Imprimir ficha do participante" title="Imprimir">${icons.print}</button>
      <button type="button" class="icon-action" data-open-student-guardian aria-label="Vincular responsável" title="Vincular responsável">${icons.profile}</button>
    </div>`;
    const enrollmentRows=studentEnrollments.map(item=>`<tr><td>${esc(item.yearName)}</td><td>${allowsMobileRoute("turmas",mobile)?`<a href="#turmas?class=${item.schoolClass}">${esc(item.className)}</a>`:esc(item.className)}</td><td>${esc(item.status)}</td></tr>`).join("");
    const applicationRows=activePreEnrollments.map(item=>`<tr><td>${esc(item.yearName)}</td><td>${esc(item.kind)}</td><td>${esc(item.status)}</td></tr>`).join("");
    const guardianCards=detail.guardians.length?detail.guardians.map(item=>`<article class="student-guardian">
      <div class="student-guardian-mark" aria-hidden="true">${esc(initials(item.name))}</div>
      <div class="student-guardian-main"><strong>${esc(item.name)}</strong><span>${esc(item.relationship||"Vínculo não informado")}</span><small>${esc(item.phone||item.email||"Contato não informado")}</small></div>
      <div class="student-guardian-meta"><span>${item.legalResponsible?"Responsável legal":"Sem registro legal"}</span><span>${item.authorizedPickup?"Autorizado a buscar":"Sem autorização para buscar"}</span></div>
      <button type="button" class="icon-action" data-edit-guardian="${item.id}" aria-label="Revisar vínculo de ${esc(item.name)}" title="Revisar vínculo">${icons.edit}</button>
    </article>`).join(""):`<p class="student-profile-empty">Nenhum responsável vinculado a este cadastro.</p>`;
    const shortcut=(href,label,count,detail,icon)=>`<a class="student-profile-shortcut" href="${href}"><span class="student-profile-shortcut-icon" aria-hidden="true">${icon}</span><span class="student-profile-shortcut-copy"><strong>${esc(label)}</strong><small>${esc(detail)}</small></span><span class="student-profile-shortcut-count">${esc(String(count))}</span></a>`;
    const profileLinks=`<section class="student-profile-links" aria-label="Acessos do participante">
      ${hasPermission("enrollment.read")?shortcut(`#prematriculas?student=${studentId}`,"Pré-matrículas",activePreEnrollments.length,activePreEnrollments.length?"Acompanhe as solicitações ativas.":"Nenhuma solicitação ativa.",icons.reenroll):""}
      ${hasPermission("documents.read")&&allowsMobileRoute("documentos-aluno",mobile)?shortcut(`#documentos-aluno?student=${studentId}`,"Documentos",documents.length,documents.length?"Arquivos vinculados ao cadastro.":"Nenhum arquivo vinculado.",icons.document):""}
      ${hasPermission("stock.read")&&allowsMobileRoute("uniformes",mobile)?shortcut(`#uniformes?student=${studentId}`,"Uniformes",uniforms.length,uniforms.length?"Solicitações vinculadas ao participante.":"Nenhuma solicitação registrada.",icons.layers):""}
    </section>`;
    const profileHeading=`<div class="page-heading student-profile-page-heading"><div><h1><span class="student-profile-heading-name">${esc(student.name)}</span>${student.birth?`<span class="student-profile-heading-birth"> · ${esc(formatDate(student.birth))}</span>`:""}</h1></div>${actions}</div>`;
    return profileHeading+`<main class="student-profile">
      <header class="student-profile-header">
        ${avatar(student,currentUnit,"avatar-large student-profile-avatar")}
        <div class="student-profile-identity"><p class="student-profile-kicker">Participante</p>${showClasses?`<strong>${esc(participantEnrollment(enrollments && studentEnrollments))}</strong>`:""}<p class="student-profile-contact">${esc(student.phone||"Contato não informado")} <span aria-hidden="true">·</span> ${esc(student.email||"E-mail não informado")}</p>${contactLinks}${starsView(stars)}</div>
        <div class="student-profile-basics">${stars?.averageGrade != null || stars?.attendance != null ? `<div class="student-profile-performance"><span>Desempenho</span><strong>${[stars.averageGrade != null ? `Média ${stars.averageGrade}` : "", stars.attendance != null ? `${stars.attendance}% freq.` : ""].filter(Boolean).map(esc).join(" · ")}</strong></div>` : ""}<div><span>Idade</span><strong>${age==null?(student.birth?"Revisar nascimento":"Não informada"):`${age} anos`}</strong></div><div><span>Vínculo</span><strong>${esc(student.category||"Aluno")}</strong></div></div>
      </header>
      ${profileLinks}
      <div class="student-profile-layout">
        <aside class="student-profile-rail" aria-label="Resumo do cadastro">
          <section class="student-profile-rail-block"><h3>Apoio</h3><dl><div><dt>Contato de emergência</dt><dd>${esc(display(student.emergencyContactName))}</dd></div><div><dt>Telefone de emergência</dt><dd>${esc(display(student.emergencyContactPhone))}</dd></div></dl></section>
          <section class="student-profile-rail-block"><h3>Endereço</h3><p>${esc([student.street,student.houseNumber,student.complement].filter(Boolean).join(", ")||"Endereço não informado")}</p><p>${esc([student.district,student.city,student.state].filter(Boolean).join(" · ")||"")}</p><small>${student.postalCode?`CEP ${esc(student.postalCode)}`:""}</small></section>
        </aside>
        <div class="student-profile-main">
          <section class="student-profile-section"><div class="student-profile-section-heading"><div><h2>Vida escolar</h2><p>Turmas e solicitações de ingresso vinculadas ao participante.</p></div></div><h3 class="student-profile-subheading">Histórico de matrículas</h3>${table(["Ano","Turma","Situação"],enrollmentRows)}
            ${hasPermission("enrollment.read")?`<h3 class="student-profile-subheading">Pré-matrículas</h3>${applicationRows?table(["Ano","Tipo","Situação"],applicationRows):`<p class="student-profile-empty">Nenhuma pré-matrícula ativa.</p>`}`:""}
          </section>
          <section class="student-profile-section student-profile-family"><div class="student-profile-section-heading"><div><h2>Responsáveis</h2><p>Vínculos declarados individualmente; não indicam composição ou convivência familiar.</p></div></div><div class="student-guardian-list">${guardianCards}</div></section>
        </div>
      </div>
      <section class="student-profile-record"><div class="student-profile-section-heading"><div><h2>Dados do cadastro</h2><p>Informações pessoais e de apoio registradas na ficha.</p></div></div><div class="student-profile-record-grid">
        ${dataBlock("Identificação",[["CPF",student.cpf],["RG",student.rgNumber],["Órgão emissor",student.rgIssuer],["UF do RG",student.rgState],["Emissão do RG",student.rgIssuedOn?formatDate(student.rgIssuedOn):""],["Nacionalidade",student.nationality],["Naturalidade",student.birthPlace],["Gênero",student.gender]])}
        ${dataBlock("Educação",[["Escola atual",student.currentSchool],["Escola anterior",student.previousSchool]])}
        ${dataBlock("Saúde e apoio",[["Tipo sanguíneo",student.bloodType],["Alergias",student.allergies],["Medicamentos",student.medications],["Deficiências",student.disabilities],["Necessidades e adaptações",student.specialNeeds],["Transporte escolar",student.transportRequired?"Necessita":"Não necessita"],["Observações",student.notes]])}
      </div></section>
    </main><dialog id="student-guardian-dialog" class="settings-dialog guardian-link-dialog" aria-labelledby="student-guardian-title"><header class="guardian-link-heading"><div><h2 id="student-guardian-title">Vincular responsável</h2><p>Relação com ${esc(student.name)}</p></div><button type="button" class="icon-action" data-close-guardian aria-label="Fechar">${icons.close}</button></header><form class="panel guardian-link-form" id="guardian-link-form" data-student="${studentId}"><fieldset class="guardian-link-section" aria-label="Pessoa, vínculo e prioridade"><div class="guardian-link-fields"><label class="guardian-link-person">Pessoa<select name="person" required>${personOptions(people.filter(item=>item.id!==studentId))}</select></label><label>Vínculo<input name="relationship" placeholder="Ex.: mãe, avó, tutor" required></label><label>Prioridade de contato<input name="priority" type="number" min="1" value="1" required></label></div></fieldset><fieldset class="guardian-link-section"><legend>Permissões e convivência</legend><div class="guardian-link-options"><label class="guardian-link-choice"><span><strong>Responsável legal</strong><small>Representação e autorização formal</small></span><input type="checkbox" name="legalResponsible"></label><label class="guardian-link-choice"><span><strong>Autorizado a buscar</strong><small>Retirada na unidade</small></span><input type="checkbox" name="authorizedPickup"></label><label class="guardian-link-choice"><span><strong>Mesmo domicílio</strong><small>Reside com o participante</small></span><input type="checkbox" name="livesWithStudent"></label></div></fieldset><div class="actions guardian-link-actions"><span class="guardian-link-hints" aria-hidden="true"><kbd>Enter</kbd> salvar <span>·</span> <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Salvar vínculo</button></div></form></dialog>`;
  }
  const editActions=`<div class="actions page-heading-actions student-editor-actions" data-heading-actions>
    ${studentId?`<button type="button" class="icon-action" data-print-report aria-label="Imprimir ficha do participante" title="Imprimir ficha">${icons.print}</button>`:`<a class="icon-action" href="#alunos" aria-label="Voltar aos participantes" title="Voltar aos participantes">${icons.back}</a>`}
  </div>`;
  const autosaveStatus=studentId?`<p class="student-autosave-status" id="student-autosave-status" role="status" aria-live="polite"><span>Salvo automaticamente</span></p>`:"";
  const formActions=studentId?"":`<div class="actions"><button type="submit">Salvar participante</button></div>`;
  return pageTitle(studentId?`Editar participante · ${personLabel(detail.student)}`:"Novo participante",editActions,studentId?"Editar participante":"Novo participante")+`<main class="student-editor">${autosaveStatus}<form class="stacked-form student-editor-form" id="student-form" data-student="${studentId||""}">${studentFields(detail)}${formActions}</form></main>`;
}


const onlyDigits = value => String(value ?? "").replace(/\D/g, "");
const searchKey = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const formatCpf = value => { const digits=onlyDigits(value); return digits.length===11?`${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6,9)}-${digits.slice(9)}`:String(value??""); };
const applicationField = (label,value) => `<div><dt>${esc(label)}</dt><dd>${esc(String(value??"").trim()||"—")}</dd></div>`;
const applicationBlock = (title,rows) => `<section class="application-detail-block"><h4>${esc(title)}</h4><dl>${rows.map(([label,value])=>applicationField(label,value)).join("")}</dl></section>`;
const applicationGuardianBlock = (title,guardian) => applicationBlock(title,guardian?[["Nome",guardian.name],["Vínculo",guardian.relationship],["CPF",guardian.cpf],["Telefone",guardian.phone],["E-mail",guardian.email],["Ocupação",guardian.occupation],["Local de trabalho",guardian.workplace]]:[["Nome",""]]);

function renderApplicationStudentPreview(detail) {
  const student=detail.student||{};
  const guardians=detail.guardians||[];
  const mother=guardians.find(item=>item.relationship==="Mãe");
  const father=guardians.find(item=>item.relationship==="Pai");
  const others=guardians.filter(item=>!["Mãe","Pai"].includes(item.relationship));
  const pending=[];
  const check=(label,value)=>{if(!String(value??"").trim())pending.push(label);};
  check("CPF",student.cpf);check("RG",student.rgNumber);check("Órgão emissor",student.rgIssuer);check("UF do RG",student.rgState);
  check("Emissão do RG",student.rgIssuedOn);check("Data de nascimento",student.birth);check("Nacionalidade",student.nationality);
  check("Naturalidade",student.birthPlace);check("Gênero",student.gender);check("E-mail",student.email);check("Telefone",student.phone);
  check("Escola atual",student.currentSchool);check("Escola anterior",student.previousSchool);
  if(!student.hasPhoto)pending.push("Foto");
  if(!student.postalCode&&!student.street&&!student.city)pending.push("Endereço");
  check("Contato de emergência",student.emergencyContactName);check("Telefone de emergência",student.emergencyContactPhone);
  if(!mother)pending.push("Mãe");if(!father)pending.push("Pai");if(!others.length)pending.push("Outro responsável");
  const warning=pending.length
    ? `<p class="notice application-pending" role="status"><strong>Informações pendentes:</strong> ${pending.map(esc).join(", ")}. Complete os dados na ficha do aluno.</p>`
    : `<p class="notice application-ok" role="status">Cadastro localizado com os dados consultados preenchidos.</p>`;
  return `<div class="application-match-head">${avatar(student,currentUnit,"avatar-large")}<div><strong>Cadastro localizado</strong><span>${esc(student.name)}${student.cpf?` · CPF ${esc(formatCpf(student.cpf))}`:""}</span><small>Dados vindos do cadastro existente. Os detalhes complementares são editados na ficha do aluno.</small></div></div>
    ${warning}
    <div class="application-detail-grid">
      ${applicationBlock("Aluno",[["Nome",student.name],["CPF",formatCpf(student.cpf)],["RG",student.rgNumber],["Órgão emissor",student.rgIssuer],["UF do RG",student.rgState],["Emissão do RG",student.rgIssuedOn?formatDate(student.rgIssuedOn):""],["Nascimento",student.birth?formatDate(student.birth):""],["Nacionalidade",student.nationality],["Naturalidade",student.birthPlace],["Gênero",student.gender],["E-mail",student.email],["Telefone",student.phone],["Escola atual",student.currentSchool],["Escola anterior",student.previousSchool]])}
      ${applicationBlock("Endereço",[["CEP",student.postalCode],["Rua",student.street],["Número",student.houseNumber],["Complemento",student.complement],["Bairro",student.district],["Cidade",student.city],["UF",student.state]])}
      ${applicationBlock("Saúde e emergência",[["Contato de emergência",student.emergencyContactName],["Telefone de emergência",student.emergencyContactPhone],["Tipo sanguíneo",student.bloodType],["Alergias",student.allergies],["Medicamentos",student.medications],["Deficiências",student.disabilities],["Necessidades específicas",student.specialNeeds]])}
      ${applicationGuardianBlock("Mãe",mother)}
      ${applicationGuardianBlock("Pai",father)}
      ${others.length?others.map(item=>applicationGuardianBlock(`Outro responsável · ${item.relationship}`,item)).join(""):applicationGuardianBlock("Outro responsável",null)}
    </div>`;
}

function clearApplicationStudent(form) {
  applicationLookupToken+=1;
  applicationSelectedStudent=null;
  if(form.elements.studentId)form.elements.studentId.value="";
  const match=form.querySelector("#application-match");
  if(match){match.hidden=true;match.innerHTML="";}
}

function renderApplicationStudentOptions(results,field="name") {
  const hosts={name:$("#application-student-results-name"),cpf:$("#application-student-results-cpf")};
  for(const [key,host] of Object.entries(hosts)){
    if(!host)continue;
    host.innerHTML=key===field?results.map(item=>`<button type="button" class="application-result" data-application-student="${item.id}" data-search-field="${key}">${esc(item.name)}${item.cpf?`<small>CPF ${esc(formatCpf(item.cpf))}</small>`:""}</button>`).join(""):"";
    host.hidden=key!==field||!results.length;
  }
  const status=document.querySelector("#application-search-status");
  if(status)status.textContent=results.length?`${results.length} cadastro(s) encontrado(s). Selecione o nome correto.`:"";
}

async function searchApplicationStudents(term) {
  if(!String(term??"").trim())return [];
  return request(`/api/v1/units/${currentUnit}/students?query=${encodeURIComponent(term)}`);
}

async function loadApplicationStudent(form,id,token,term,field,submit=false) {
  try{
    const detail=await request(`/api/v1/units/${currentUnit}/students/${id}`);
    if(token!==undefined&&token!==applicationLookupToken)return;
    if(!form.closest("dialog")?.open)return;
    if(field==="cpf"&&onlyDigits(form.elements.cpf.value)!==onlyDigits(term))return;
    if(field==="name"&&searchKey(form.elements.name.value)!==searchKey(term))return;
    applicationSelectedStudent=detail;
    form.elements.studentId.value=detail.student.id;
    form.elements.name.value=detail.student.name;
    form.elements.cpf.value=detail.student.cpf?formatCpf(detail.student.cpf):"";
    form.querySelectorAll(".application-results").forEach(host=>{host.hidden=true;host.innerHTML="";});
    const status=form.querySelector("#application-search-status");
    if(status)status.textContent="";
    if(submit)form.requestSubmit();
  }catch(error){reportError(error);}
}

async function lookupApplicationStudent(form,field) {
  if(!form.closest("dialog")?.open)return;
  const term=field==="cpf"?onlyDigits(form.elements.cpf.value):form.elements.name.value.trim();
  if(!term)return;
  const token=++applicationLookupToken;
  const results=await searchApplicationStudents(term);
  if(token!==applicationLookupToken||!form.closest("dialog")?.open)return;
  applicationStudentResults=results;
  renderApplicationStudentOptions(results,field);
}

function applicationGroupName(item) {
  return item.groupName||item.name;
}

function syncApplicationSections(form,preserve=false) {
  const year=Number(form.elements.year.value);
  const group=form.elements.desiredGroup?.value||"";
  const section=preserve?form.elements.desiredSection?.value||"":"";
  const list=(window.applicationClasses||[]).filter(item=>item.year===year&&applicationGroupName(item)===group);
  const sections=[...new Set(list.map(item=>item.section).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const field=form.elements.desiredSection;
  if(!field)return;
  field.innerHTML=`<option value="">Selecione</option>${sections.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
  field.required=sections.length>=2;
  field.disabled=!group;
  if(sections.length===1)field.value=sections[0];
  else if(section)field.value=section;
}

function updateApplicationClasses(form) {
  const year=Number(form.elements.year.value);
  const list=(window.applicationClasses||[]).filter(item=>item.year===year);
  const groups=[...new Set(list.map(applicationGroupName).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const groupSelect=form.elements.desiredGroup;
  if(groupSelect){
    groupSelect.innerHTML=`<option value="">Selecione</option>${groups.map(group=>`<option value="${esc(group)}">${esc(group)}</option>`).join("")}`;
    groupSelect.required=groups.length>0;
    if(!groupSelect.value&&groups.length===1)groupSelect.value=groups[0];
  }
  syncApplicationSections(form);
  const submit=form.querySelector('button[type="submit"]');
  if(submit)submit.disabled=!groups.length;
}

async function applicationsPage() {
  const [applications,years,classes]=await Promise.all([request(`/api/v1/units/${currentUnit}/enrollment-applications`),request(`/api/v1/units/${currentUnit}/academic/years`),request(`/api/v1/units/${currentUnit}/academic/classes`)]);
  window.applicationClasses=classes;
  const studentFilter=Number(params().get("student")||0);
  const statusFilter=params().get("status")||"";
  const mobile = mobileRouteScope();
  const scoped = applications.filter(item => !studentFilter || item.student === studentFilter);
  const origins = [...new Set(scoped.map(item => item.origin).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const originFilter = mobile && origins.includes(params().get("origin")) ? params().get("origin") : "";
  const matching = scoped.filter(item => !originFilter || item.origin === originFilter);
  const forReview = mobile && params().get("fila")==="pendentes" && !statusFilter;
  const visible = matching.filter(item => forReview ? ["Recebida", "Em análise"].includes(item.status)
    : statusFilter ? item.status === statusFilter : item.status !== "Indeferida");
  const applicationStatus=item=>item.status==="Indeferida"?"Arquivada":item.status;
  const applicationActions=item=>{
    const name=esc(item.studentName);
    const actions=hasPermission("documents.read")?[`<button type="button" class="icon-action" data-application-documents="${item.id}" aria-label="Documentos da inscrição de ${name}" title="Documentos">${icons.document}</button>`]:[];
    const canReview=!item.createdEnrollment&&hasPermission("enrollment.approve")&&!['Convertida','Cancelada'].includes(item.status);
    const reviewData=`data-open-application-review="${item.id}" data-year-name="${esc(item.yearName||"")}" data-guardian="${esc(item.guardianName||"")}" data-phone="${esc(item.guardianPhone||"")}" data-name="${name}" data-kind="${esc(item.kind)}" data-origin="${esc(item.origin)}" data-notes="${esc(item.reviewNotes||"")}"`;
    if(canReview)actions.push(`<button type="button" class="icon-action" ${reviewData} data-status="${esc(item.status)}" aria-label="Analisar inscrição de ${name}" title="Analisar inscrição">${icons.notes}</button>`);
    if(item.status==="Deferida"&&!item.createdEnrollment&&hasPermission("enrollment.approve"))actions.push(`<button type="button" class="icon-action" data-convert-application="${item.id}" data-year="${item.year}" data-class="${item.desiredClass||""}" aria-label="Escolher turma e inscrever ${name}" title="Escolher turma e inscrever">${icons.reenroll}</button>`);
    if(item.status==="Indeferida"&&!item.createdEnrollment&&hasPermission("enrollment.approve"))actions.push(`<button type="button" class="icon-action" ${reviewData} data-status="Deferida" aria-label="Tornar inscrição de ${name} deferida" title="Tornar deferida">${icons.undo}</button>`);
    return actions.join("");
  };
  const rows=visible.map(item=>`<tr><td>${item.student||item.createdStudent?`<a href="#alunos?student=${item.student||item.createdStudent}">${esc(item.studentName)}</a>`:esc(item.studentName)}</td><td>${esc(item.kind)}</td><td>${esc(item.yearName)}</td><td>${esc(item.guardianName)}</td><td>${esc(item.guardianPhone)}</td><td>${esc(item.origin)}</td><td>${mobileEnrollmentStatus(applicationStatus(item))}</td><td class="row-actions">${applicationActions(item)}</td></tr>`).join("");
  const canCreate=hasPermission("enrollment.create")&&!studentFilter;
  const actions=`<div class="actions page-heading-actions">${canCreate?`<button type="button" class="icon-action" data-new-application aria-label="Nova inscrição" title="Nova inscrição">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-applications aria-label="Imprimir pré-matrículas" title="Imprimir">${icons.print}</button></div>`;
  const currentYear=new Date().getFullYear();
  const defaultYear=years.find(item=>Number(item.name)===currentYear+1)||years.find(item=>Number(item.name)===currentYear)||years[0];
  const defaultYearId=defaultYear?.id||"";
  const defaultClasses=classes.filter(item=>item.year===defaultYearId);
  const statuses = ["Deferida","Indeferida","Recebida","Em análise","Convertida","Cancelada"];
  const originSelect = mobile ? `<label>Origem<select name="origin"><option value="">Todas</option>${origins.map(origin=>`<option ${origin===originFilter?"selected":""} value="${esc(origin)}">${esc(origin)}</option>`).join("")}</select></label>` : "";
  const totals = mobile ? `<ul class="application-totals" aria-label="Pré-matrículas por situação">${statuses.map(status=>`<li>${applicationStatus({status})} <strong>${matching.filter(item=>item.status===status).length}</strong></li>`).join("")}</ul>` : "";
  const filterForm=`<form class="panel filter-panel" id="application-filter">${studentFilter?`<input type="hidden" name="student" value="${studentFilter}">`:""}<label>Situação<select name="status">${mobile?`<option value="review" ${forReview?"selected":""}>Para revisão</option>`:""}<option value="" ${!forReview&&!statusFilter?"selected":""}>Todas (sem arquivadas)</option>${statuses.map(item=>`<option value="${item}" ${statusFilter===item?"selected":""}>${item==="Indeferida"?"Arquivadas / indeferidas":item==="Deferida"?"Deferidas":item}</option>`).join("")}</select></label>${originSelect}</form>${totals}`;
  const defaultGroups=[...new Set(defaultClasses.map(applicationGroupName).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const dialog=canCreate?`<dialog id="application-dialog" class="application-dialog" aria-labelledby="application-dialog-title"><header class="application-dialog-heading"><span class="application-dialog-mark" aria-hidden="true">${icons.reenroll}</span><div><strong id="application-dialog-title">Nova inscrição</strong><small>Dados iniciais da pré-matrícula</small></div><span class="application-dialog-context">Pré-matrícula</span><button class="icon-action application-dialog-close" type="button" data-close-application aria-label="Fechar">${icons.close}</button></header><form class="stacked-form application-quick-form" id="application-form">
      <div class="application-process-grid"><label>Ano letivo *<select name="year" required>${options(years,defaultYearId)}</select></label><label>Turma pretendida *<select name="desiredGroup" required><option value="">Selecione</option>${defaultGroups.map(group=>`<option value="${esc(group)}">${esc(group)}</option>`).join("")}</select></label><label>Classe<select name="desiredSection"><option value="">Selecione</option></select></label><label>Tipo *<select name="kind" required><option>Nova matrícula</option><option>Rematrícula</option></select></label>${input("origin","Origem","text",false,'value="Portal de pré-matrícula"')}</div>
      <div class="application-student-grid"><label class="application-student-lookup">Nome do aluno *<input name="name" required autocomplete="off" placeholder="Digite o nome ou parte dele" aria-describedby="application-search-status"><div class="application-results" id="application-student-results-name" role="listbox" aria-label="Alunos encontrados pelo nome" hidden></div></label><label class="application-student-lookup">CPF<input name="cpf" inputmode="numeric" autocomplete="off" placeholder="Digite parte do CPF" aria-describedby="application-search-status"><div class="application-results" id="application-student-results-cpf" role="listbox" aria-label="Alunos encontrados pelo CPF" hidden></div></label><input type="hidden" name="studentId"><p class="application-search-status" id="application-search-status" role="status" aria-live="polite"></p><div class="actions application-submit-actions"><span class="application-submit-hints" aria-hidden="true"><kbd>Enter</kbd> enviar · <kbd>Esc</kbd> cancelar</span><button type="submit">Enviar inscrição</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></div>
    </form></dialog>`:"";
  return pageTitle(studentFilter?"Pré-matrículas do aluno":"Pré-matrículas online", actions, "Pré-matrículas")+filterForm+table(["Aluno","Tipo","Ano","Responsável","Telefone","Origem","Situação","Ações"],rows,{sortable:["Aluno","Tipo","Ano","Responsável","Situação"]})+dialog;
}

async function unitHistoryPage() {
  const [years,enrollments,classes,students]=await Promise.all([
    request(`/api/v1/units/${currentUnit}/academic/years`),
    request(`/api/v1/units/${currentUnit}/enrollments`),
    request(`/api/v1/units/${currentUnit}/academic/classes`),
    request(`/api/v1/units/${currentUnit}/students`)]);
  const defaultYear=years.find(year=>enrollments.some(item=>item.year===year.id))||years[0];
  const yearId=Number(params().get("year")||defaultYear?.id||0);
  if(!yearId)return pageTitle("Histórico")+'<p class="notice">Cadastre um ano letivo primeiro.</p>';
  const selectedYear=years.find(item=>item.id===yearId);
  const groupFilter=params().get("group")||"";
  const sectionFilter=params().get("section")||"";
  const classById=new Map(classes.map(item=>[item.id,item]));
  const matchesClass=item=>{const schoolClass=classById.get(item.schoolClass);return (!groupFilter||(schoolClass?.groupName||schoolClass?.name)===groupFilter)&&(!sectionFilter||schoolClass?.section===sectionFilter);};
  const yearEnrollments=enrollments.filter(item=>item.year===yearId);
  const visibleEnrollments=yearEnrollments.filter(matchesClass);
  const enrolledStudents=new Set(yearEnrollments.map(item=>item.student));
  const availableStudents=students.filter(item=>item.category==="Aluno"&&!enrolledStudents.has(item.id));
  const yearClasses=classes.filter(item=>item.year===yearId);
  const rows=visibleEnrollments.map(item=>`<tr><td><a href="#alunos?student=${item.student}">${esc(item.studentName)}</a></td><td>${esc(item.className)}</td><td>${esc(item.origin)}</td><td>${mobileEnrollmentStatus(item.status)}</td><td>${esc(formatDate(item.enrolledOn))}</td></tr>`).join("");
  const bulkForm=yearClasses.length
    ? `<form class="history-bulk-form" id="history-bulk-form" data-year="${yearId}"><div class="history-bulk-fields"><label class="history-bulk-class">Turma do ano *<select name="schoolClass" required>${options(yearClasses)}</select><small>Turma em que o participante frequentou o ano.</small></label><fieldset class="history-bulk-selection"><legend>Participantes sem matrícula neste ano *</legend><div class="history-bulk-selection-head"><label class="history-bulk-search"><span class="sr-only">Buscar participante</span><input id="history-bulk-search" type="search" placeholder="Buscar pelo nome" autocomplete="off" ${availableStudents.length?"":"disabled"}></label><div class="history-bulk-count"><strong id="history-bulk-selected-count" aria-live="polite">0 selecionados</strong><small>de ${availableStudents.length} participantes</small></div></div><div class="history-bulk-student-list" id="history-bulk-student-list">${availableStudents.length?availableStudents.map(item=>`<label class="history-bulk-student"><input type="checkbox" name="students" value="${item.id}"><span>${esc(personLabel(item))}</span></label>`).join(""):`<p class="history-bulk-empty-list">Todos os participantes já têm matrícula neste ano.</p>`}</div><p class="history-bulk-selection-status" id="history-bulk-selection-status" role="status" aria-live="polite">Selecione um ou mais participantes.</p></fieldset></div><div class="actions history-bulk-actions"><button type="submit" ${availableStudents.length?"":"disabled"}>Registrar no histórico</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form>`
    : `<div class="history-bulk-empty"><span class="history-bulk-empty-mark" aria-hidden="true">${icons.unit}</span><strong>Não há turmas cadastradas em ${esc(selectedYear?.name||"")}.</strong>${allowsMobileRoute("turmas",mobileRouteScope())?'<p>Cadastre uma turma para escolher onde registrar os participantes.</p><a href="#turmas?new=1">Cadastrar turma</a>':'<p>O cadastro de turmas está disponível apenas no desktop. Acesse a gestão acadêmica para criar uma turma.</p>'}<div class="actions history-bulk-actions"><button type="button" class="button-secondary modal-cancel">Fechar</button></div></div>`;
  const bulkDialog=`<dialog id="history-bulk-dialog" class="history-bulk-dialog" aria-labelledby="history-bulk-title" aria-describedby="history-bulk-description"><header class="history-bulk-heading"><span class="history-bulk-mark" aria-hidden="true">${icons.history}</span><div><strong id="history-bulk-title">Lançar participantes no histórico de ${esc(selectedYear?.name||"")}</strong><small id="history-bulk-description">Inclua quem já frequentou o ano, mas ainda não aparece no histórico.</small></div></header><div class="history-bulk-outcome"><span aria-hidden="true">${icons.check}</span><p>O lançamento ficará como <strong>Concluída</strong> e não ocupará vaga.</p></div>${bulkForm}</dialog>`;
  const groups=[...new Set(yearClasses.map(item=>item.groupName||item.name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const sections=[...new Set(yearClasses.map(item=>item.section).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const historyFilter=`<form class="filter-panel heading-filters" id="history-filter"><label>Ano<select name="year">${options(years,yearId)}</select></label><label>Turma<select name="group"><option value="">Todas</option>${groups.map(group=>`<option ${groupFilter===group?"selected":""}>${esc(group)}</option>`).join("")}</select></label><label>Classe<select name="section"><option value="">Todas</option>${sections.map(section=>`<option ${sectionFilter===section?"selected":""}>${esc(section)}</option>`).join("")}</select></label></form>`;
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions>${historyFilter}${previewMode?"":`<button type="button" class="icon-action" data-print-report aria-label="Imprimir relatório do ano" title="Imprimir relatório do ano">${icons.print}</button>`}<button type="button" class="icon-action" data-open-history-bulk aria-label="Lançar participantes no histórico de ${esc(selectedYear?.name||"")}" title="Lançar participantes no histórico">${icons.plus}</button></div>`;
  return pageTitle("Histórico", headingActions)+`
    ${table(["Participante","Turma","Origem","Situação","Data"],rows)}
    ${bulkDialog}`;
}

// A lista e o detalhe usam a mesma prioridade e a mesma ordem dos anexos
// (o serviço devolve o mais recente primeiro). Um arquivo arquivado não conta.
function documentStatusIndex(documents, expectations, studentId) {
  const statusByType = new Map();
  for (const doc of documents) {
    const key = `${doc.student}:${normalizeName(doc.documentType)}`;
    if (doc.status !== "Arquivado" && !statusByType.has(key)) statusByType.set(key, doc.status);
  }
  const waived = new Set(expectations.filter(item => item.status === "Dispensado")
    .map(item => `${item.student ?? studentId}:${item.requirement}`));
  return (student, requirement) => waived.has(`${student}:${requirement.id}`) ? "Dispensado"
    : statusByType.get(`${student}:${normalizeName(requirement.name)}`) || "Não entregue";
}

function bindDocumentEditor(form) {
  const dialog = form.closest("dialog");
  const file = form.elements.replacement;
  const title = dialog.querySelector("#document-swap-title");
  const submit = form.querySelector('[type="submit"]');
  const notice = form.querySelector("[data-replacement-notice]");
  let original;
  for (const button of $("#app").querySelectorAll("[data-document-swap]")) {
    const {documentSwap:id, student, type, name, status} = button.dataset;
    function edit(replacing) {
      form.reset();
      original = {documentType:type, displayName:name, status};
      for (const [key, value] of Object.entries(original)) form.elements[key].value = value;
      form.dataset.document = id;
      form.dataset.student = student;
      title.textContent = replacing ? "Substituir arquivo" : "Alternar documento";
      if (file) {
        file.required = replacing;
        form.querySelector("[data-file-label]").textContent = replacing ? "Substituir arquivo *" : "Substituir arquivo";
        file.dispatchEvent(new Event("change",{bubbles:true}));
        notice.hidden = true;
        submit.textContent = "Salvar alterações";
      }
      showRoutedDialog(dialog,"modal",`editar-documento-${id}`);
      form.elements.documentType.focus({preventScroll:true});
    }
    button.onclick = () => edit(false);
    if (file) {
      const actions = button.closest(".row-actions");
      actions.querySelector("[data-replace-document]").onclick = () => edit(true);
      actions.querySelector("[data-edit-document]").onclick = () => edit(false);
    }
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const path = `/api/v1/units/${currentUnit}/students/${form.dataset.student}/documents/${form.dataset.document}`;
    const values = new FormData(form);
    const {documentType, displayName, status} = Object.fromEntries(values);
    const replacement = file?.files[0];
    submit.disabled = true;
    try {
      if (replacement) {
        if (replacement.size > 10*1024*1024) throw new Error("O limite é 10 MB por arquivo.");
        const body = new FormData();
        body.append("file",replacement);
        await request(path+"/file",{method:"PUT",body});
        // Operações distintas na API. Não duplique a versão se só os dados precisarem de nova tentativa.
        file.required = false;
        file.value = "";
        file.dispatchEvent(new Event("change",{bubbles:true}));
        notice.hidden = false;
      }
      if (Object.keys(original).some(key => original[key] !== values.get(key))) {
        await request(path,{method:"PUT",body:JSON.stringify({documentType,displayName,status,
          returnedOn:status==="Devolvido"?localIsoDate():null})});
      }
      dialog.close();
      toast(replacement ? "Arquivo substituído. Versão anterior preservada." : "Documento alternado.");
      await render();
    } catch(error) { reportError(error); }
    finally { submit.disabled = false; }
  };
}

async function studentDocumentsPage() {
  const queryParams=params();
  const mobile=mobileRouteScope();
  const studentId=Number(queryParams.get("student")||0);
  const queue=mobile && queryParams.get("fila")==="pendentes" && hasPermission("enrollment.read");
  const base=`/api/v1/units/${currentUnit}`;
  const scope=studentId ? `${base}/students/${studentId}` : base;
  const [students,required,files,expectations,enrollments]=await Promise.all([
    request(`${base}/students`),
    request(`${base}/required-documents`),
    request(`${scope}/documents`),
    studentId || mobile ? request(`${scope}/document-expectations`) : [],
    queue && !studentId ? request(`${base}/enrollments`) : []
  ]);
  const documents=studentId ? files : [];
  const requirements=required.filter(item=>item.active);
  const documentTypes=[...new Set(requirements.map(item=>item.name))];
  const statusOf=documentStatusIndex(files, expectations, studentId);
  const preview = doc => mobile && doc.mimeType === "application/pdf"
    ? `<button type="button" class="button-secondary" data-preview-pdf="${doc.id}">Visualizar PDF</button>`
    : mobile && /^image\/(jpeg|png|webp)$/.test(doc.mimeType)
    ? `<img class="document-thumbnail" loading="lazy" alt="Prévia de ${esc(doc.displayName)}" src="${apiBase}/api/v1/units/${currentUnit}/students/${studentId}/documents/${doc.id}/download">` : "";
  const rows=documents.map(doc=>`<tr><td>${esc(doc.documentType)}</td><td>${esc(doc.displayName)}</td><td>${preview(doc)}${esc(doc.fileName)}</td><td>v${doc.version}</td><td>${Math.ceil(doc.sizeBytes/1024)} KB</td><td>${esc(doc.status)}</td><td class="row-actions"><a class="icon-action" href="${apiBase}/api/v1/units/${currentUnit}/students/${studentId}/documents/${doc.id}/download" aria-label="Baixar ${esc(doc.fileName)}" title="Baixar">${icons.download}</a><button type="button" class="icon-action" data-edit-document="${doc.id}" data-name="${esc(doc.displayName)}" data-type="${esc(doc.documentType)}" data-status="${esc(doc.status)}" aria-label="Alterar ${esc(doc.displayName)}" title="Alterar">${icons.edit}</button><button type="button" class="icon-action" data-replace-document="${doc.id}" aria-label="Substituir arquivo de ${esc(doc.displayName)}" title="Substituir arquivo">${icons.upload}</button><button type="button" class="icon-action" data-document-history="${doc.id}" data-student="${studentId}" aria-label="Histórico de ${esc(doc.displayName)}" title="Histórico">${icons.history}</button><button type="button" class="icon-action danger" data-document-delete="${doc.id}" data-student="${studentId}" data-name="${esc(doc.displayName)}" aria-label="Excluir ${esc(doc.displayName)}" title="Excluir">${icons.trash}</button><button type="button" class="icon-action" data-document-swap="${doc.id}" data-student="${studentId}" data-type="${esc(doc.documentType)}" data-name="${esc(doc.displayName)}" data-status="${esc(doc.status)}" aria-label="Alternar ${esc(doc.displayName)}" title="Alternar">${icons.swap}</button></td></tr>`).join("");
  const selected=students.find(item=>item.id===studentId);
  const checklist=requirements.map(item=>{const status=statusOf(studentId,item);return `<tr><td>${esc(item.name)}</td><td>${item.required?"Obrigatório":"Opcional"} · ${esc(item.appliesTo)}</td><td>${mobileEnrollmentStatus(status)}</td><td class="row-actions"><button type="button" class="icon-action" data-expectation="${item.id}" data-student="${studentId}" data-status="Não entregue" aria-label="Registrar pendência de ${esc(item.name)}" title="Registrar pendência">${icons.notes}</button><button type="button" class="icon-action" data-expectation="${item.id}" data-student="${studentId}" data-status="Dispensado" aria-label="Registrar dispensa de ${esc(item.name)}" title="Registrar dispensa">${icons.block}</button></td></tr>`;}).join("");
  const printLabel=studentId?"Imprimir documentos":"Imprimir lista de alunos";
  const documentForm=`<form class="panel document-attachment-form" id="document-form" data-student="${studentId}">
    <div class="document-attachment-layout">
      <div class="document-attachment-fields">
        <label>Participante *<select name="student" required><option value="">Selecione</option>${students.map(student=>`<option value="${student.id}" ${student.id===studentId?"selected":""}>${esc(personLabel(student))}</option>`).join("")}</select></label>
        <label>Tipo *<input name="documentType" list="document-type-options" required autocomplete="off" placeholder="Digite ou selecione o tipo"><datalist id="document-type-options">${documentTypes.map(name=>`<option value="${esc(name)}"></option>`).join("")}<option value="Outro"></option></datalist></label>
        ${input("displayName","Nome do documento")}
        <label>Situação<select name="status"><option>Entregue</option><option>Validado</option><option>Pendente</option><option>Devolvido</option><option>Rejeitado</option></select></label>
        ${input("notes","Observações","text",false)}
      </div>
      <section class="document-attachment-file" aria-label="Arquivo do documento">
        <div class="document-upload-heading"><span class="document-upload-mark" aria-hidden="true">${icons.upload}</span><div><strong>Adicionar arquivo</strong><small>PDF, imagem ou documento · até 10 MB.</small></div></div>
        ${fileField("file","Arquivo",{accept:".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"})}
        ${mobileRouteScope()?fileField("cameraFile","Foto do documento",{required:false,accept:"image/*",capture:"environment"}):""}
      </section>
    </div>
    <div class="actions document-attachment-actions"><button type="submit">Salvar arquivo</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div>
  </form>`;
  const documentDialog=`<dialog id="document-dialog" class="document-dialog document-attachment-dialog" aria-labelledby="document-dialog-title" aria-describedby="document-dialog-description"><header class="document-attachment-heading"><span class="document-attachment-mark" aria-hidden="true">${icons.document}</span><div><strong id="document-dialog-title">Anexar documento</strong><small id="document-dialog-description">Vincule o arquivo ao participante e registre sua situação.</small></div></header>${documentForm}</dialog>`;
  const documentSwapDialog=studentId?`<dialog id="document-swap-dialog" class="document-dialog" aria-labelledby="document-swap-title"><div class="enrollment-action-head"><div><strong id="document-swap-title">Alternar documento</strong></div></div><form class="panel" id="document-swap-form" data-student="${studentId}"><label>Tipo *<input name="documentType" list="document-swap-type-options" required autocomplete="off" placeholder="Digite ou selecione o tipo"><datalist id="document-swap-type-options">${documentTypes.map(name=>`<option value="${esc(name)}"></option>`).join("")}<option value="Outro"></option></datalist></label>${input("displayName","Nome do documento")}<label>Situação<select name="status"><option>Entregue</option><option>Validado</option><option>Pendente</option><option>Devolvido</option><option>Rejeitado</option><option>Arquivado</option></select></label>
    ${mobile ? `${fileField("replacement","Substituir arquivo",{required:false,accept:".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx",help:"Até 10 MB. A versão anterior será preservada."})}
    <p data-replacement-notice role="status" hidden>Arquivo substituído. Salve os dados restantes sem escolher o arquivo novamente.</p>` : ""}
    <div class="actions"><button type="submit">Alternar documento</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form></dialog>`:"";
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-open-document aria-label="Anexar novo documento" title="Anexar novo documento">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="${printLabel}" title="${printLabel}">${icons.print}</button></div>`;
  if (mobile && !studentId) {
    // Na fila, a contagem é de matrículas. Um aluno pode ter mais de uma.
    const participants = queue
      ? enrollments.filter(item => item.status === "Ativa" && ["Pendente", "Incompleto"].includes(item.documentStatus))
        .map(item => ({id:item.student, name:item.studentName, context:`${item.className} · ${item.yearName} · ${item.documentStatus}`}))
      : students;
    const list = participants.map(student=>{
      const cells=requirements.map(item=>`<td>${mobileEnrollmentStatus(statusOf(student.id,item))}</td>`).join("");
      return `<tr><td>${esc(student.name)}</td>${queue?`<td>${esc(student.context)}</td>`:""}${cells}
        <td class="row-actions"><a class="icon-action" href="#documentos-aluno?student=${student.id}${queue?"&amp;fila=pendentes":""}" aria-label="Abrir documentos de ${esc(student.name)}" title="Abrir documentos">${icons.document}</a></td></tr>`;
    }).join("");
    const context = queue ? `<div class="mobile-queue"><p>Matrículas ativas com documentação pendente ou incompleta (${participants.length})</p><a href="#documentos-aluno">Ver todos os participantes</a></div>` : "";
    const headers=["Participante",...(queue?["Matrícula"]:[]),...requirements.map(item=>item.name),"Ações"];
    const search = participants.length ? `<label>Buscar participante<input type="search" id="document-student-search" placeholder="Nome"></label>
      <p id="document-empty-search" role="status" hidden>Nenhum participante encontrado. Revise o nome.</p>` : "";
    return pageTitle("Documentos",headingActions,"Documentos")+context+search+table(headers,list,{wrapperClass:"document-participants"})+documentDialog;
  }
  if(!studentId){
    const studentRows=students.map(student=>{
      const own=files.filter(entry=>entry.student===student.id);
      const documentCells=documentTypes.map(type=>{
        const attachment=own.find(entry=>normalizeName(entry.documentType)===normalizeName(type)&&entry.fileName);
        return attachment?`<td class="row-actions"><a class="icon-action" href="${apiBase}/api/v1/units/${currentUnit}/students/${student.id}/documents/${attachment.id}/download" aria-label="Baixar ${esc(attachment.displayName||attachment.fileName)} de ${esc(student.name)}" title="${esc(attachment.fileName)}">${icons.download}</a></td>`:"<td>—</td>";
      }).join("");
      return `<tr><td>${esc(student.name)}</td>${documentCells}<td class="row-actions"><a class="icon-action" href="#documentos-aluno?student=${student.id}" aria-label="Abrir documentos de ${esc(student.name)}" title="Abrir documentos">${icons.document}</a></td></tr>`;
    }).join("");
    return pageTitle("Documentos", headingActions, "Documentos")+`${table(["Participante",...documentTypes,"Ações"],studentRows)}${documentDialog}`;
  }
  const documentsTable=rows?table(["Tipo","Nome","Arquivo","Revisão atual","Tamanho","Situação","Ações"],rows):"";
  return pageTitle(selected?`Documentos - ${selected.name}`:"Documentos", headingActions, "Documentos")+`
    ${mobile?`<h2 class="mobile-document-owner">${esc(selected?.name)}</h2><a class="mobile-switch-student" href="#documentos-aluno${queue?"?fila=pendentes":""}">Trocar aluno</a>`:""}
    ${table(["Documento esperado","Aplicação","Situação","Ações"],checklist)}${documentsTable}
    ${documentDialog}${documentSwapDialog}`;
}

async function uniformsPanel(materialRequest = false) {
  const [students,requests,allItems]=await Promise.all([request(`/api/v1/units/${currentUnit}/students`),request(`/api/v1/units/${currentUnit}/uniforms`),request(`/api/v1/units/${currentUnit}/stock/items`)]);
  const items=allItems.filter(item=>(item.audience||"Para alunos")==="Para alunos");
  const rows=requests.filter(item=>!params().get("student")||item.student===Number(params().get("student"))).map(item=>`<tr><td>${esc(item.studentName)}</td><td>${esc(item.item)}</td><td>${esc(item.size)}</td><td>${item.quantity}</td><td><time datetime="${esc(item.requestedOn)}">${esc(formatDate(item.requestedOn))}</time></td><td>${item.deliveredOn?`<time datetime="${esc(item.deliveredOn)}">${esc(formatDate(item.deliveredOn))}</time>`:"Pendente"}</td><td>${item.returnedOn?`<time datetime="${esc(item.returnedOn)}">${esc(formatDate(item.returnedOn))}</time>`:"Não devolvido"}</td><td><span class="uniform-status">${esc(item.status==="Solicitado"?"Aguardando autorização":item.status)}</span></td><td class="row-actions">${item.status!=="Entregue"&&item.status!=="Devolvido"?`<button type="button" class="icon-action" data-uniform-status="${item.id}" data-status="Entregue" aria-label="Entregar uniforme de ${esc(item.studentName)}" title="Entregar">${icons.check}</button>`:""}${item.status==="Entregue"?`<button type="button" class="icon-action" data-uniform-status="${item.id}" data-status="Devolvido" data-name="${esc(item.studentName)}" data-item="${esc(item.item)}" data-size="${esc(item.size)}" data-quantity="${item.quantity}" aria-label="Registrar devolução do uniforme de ${esc(item.studentName)}" title="Devolver">${icons.undo}</button>`:""}<button type="button" class="icon-action danger" data-uniform-delete="${item.id}" data-name="${esc(item.studentName)}" data-item="${esc(item.item)}" data-size="${esc(item.size)}" data-quantity="${item.quantity}" aria-label="Excluir uniforme de ${esc(item.studentName)}" title="Excluir">${icons.trash}</button><button type="button" class="icon-action" data-uniform-swap="${item.id}" data-name="${esc(item.studentName)}" data-item="${esc(item.item)}" data-size="${esc(item.size)}" data-quantity="${item.quantity}" aria-label="Alternar uniforme de ${esc(item.studentName)}" title="Alternar" ${['Devolvido','Cancelado'].includes(item.status)?'disabled':''}>${icons.swap}</button></td></tr>`).join("");
  const itemNames=[...new Set(items.map(item=>item.name).filter(Boolean))];
  const initialSizes=[...new Set(items.flatMap(item=>item.variations||[]))];
  const selectedStudent=students.find(student=>student.id===Number(params().get("student")));
  const stockData=items.map(({name,variations})=>({name,variations:variations||[]}));
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-open-uniform aria-label="Registrar solicitação" title="Registrar solicitação">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir uniformes" title="Imprimir uniformes">${icons.print}</button></div>`;
  const headers=["Aluno","Item","Tamanho","Qtd.","Solicitado","Entregue","Devolvido","Situação","Ações"];
  const requestDetails = materialRequest
    ? textarea("notes","Justificativa","",true)
    : '<label>Observações<input name="notes" placeholder="Observações adicionais"></label>';
  const form=`<form class="panel" id="uniform-form" data-stock-items="${esc(JSON.stringify(stockData))}"><label>Aluno *<div class="picker-with-list"><input name="student" list="uniform-student-options" required autocomplete="off" placeholder="Digite ou selecione o aluno" value="${esc(selectedStudent?.name||"")}"><select data-uniform-pick="student" aria-label="Selecionar aluno"><option value="">...</option>${students.map(student=>`<option value="${esc(student.name)}">${esc(student.name)}</option>`).join("")}</select></div><datalist id="uniform-student-options">${students.map(student=>`<option value="${esc(student.name)}" data-id="${student.id}"></option>`).join("")}</datalist></label><label>${materialRequest ? "Material" : "Item"} *<div class="picker-with-list"><input name="item" list="uniform-item-options" required autocomplete="off" placeholder="Digite ou selecione o item"><select data-uniform-pick="item" aria-label="Selecionar item"><option value="">...</option>${itemNames.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join("")}</select></div><datalist id="uniform-item-options">${itemNames.map(name=>`<option value="${esc(name)}"></option>`).join("")}</datalist></label><label>${materialRequest ? "Variação" : "Tamanho"} *<div class="picker-with-list"><input name="size" list="uniform-size-options" required autocomplete="off" placeholder="Digite ou selecione o tamanho"><select data-uniform-pick="size" aria-label="Selecionar tamanho"><option value="">...</option>${initialSizes.map(size=>`<option value="${esc(size)}">${esc(size)}</option>`).join("")}</select></div><datalist id="uniform-size-options">${initialSizes.map(size=>`<option value="${esc(size)}"></option>`).join("")}</datalist></label>${input("quantity","Quantidade","number",true,'min="1" max="20" value="1"')}${requestDetails}<div class="actions uniform-form-actions"><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit" class="uniform-submit" aria-label="Solicitar"><span>Solicitar</span></button></div></form>`;
  const dialog=`<dialog id="uniform-dialog" class="uniform-dialog" aria-labelledby="uniform-dialog-title"><header class="uniform-dialog-heading"><div><strong id="uniform-dialog-title">${materialRequest ? "Solicitar material para aluno" : "Registrar solicitação"}</strong><small>${mobileRouteScope() ? "Ao solicitar, a quantidade será descontada automaticamente do saldo do material." : "Solicite uniforme ou item para um participante da unidade."}</small></div><button type="button" class="icon-action" data-close-uniform aria-label="Fechar">${icons.close}</button></header>${form}</dialog>`;
  const swapDialog=`<dialog id="uniform-swap-dialog" class="uniform-dialog" aria-labelledby="uniform-swap-title"><header class="uniform-dialog-heading"><div><strong id="uniform-swap-title">Alternar uniforme</strong><small>Ajuste o item, tamanho ou quantidade da solicitação.</small></div><button type="button" class="icon-action" data-close-uniform-swap aria-label="Fechar">${icons.close}</button></header><form class="panel" id="uniform-swap-form" data-stock-items="${esc(JSON.stringify(stockData))}"><label>Item *<input name="item" list="uniform-swap-item-options" required autocomplete="off" placeholder="Digite ou selecione o item"><datalist id="uniform-swap-item-options">${itemNames.map(name=>`<option value="${esc(name)}"></option>`).join("")}</datalist></label><label>Tamanho *<input name="size" list="uniform-swap-size-options" required autocomplete="off" placeholder="Digite ou selecione o tamanho"><datalist id="uniform-swap-size-options">${initialSizes.map(size=>`<option value="${esc(size)}"></option>`).join("")}</datalist></label>${input("quantity","Quantidade","number",true,'min="1" max="20" value="1"')}<div class="actions uniform-form-actions"><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit" class="uniform-submit" aria-label="Alterar">Alterar</button></div></form></dialog>`;
  const returnDialog=`<dialog id="uniform-return-dialog" class="uniform-return-dialog" aria-labelledby="uniform-return-title"><header class="uniform-dialog-heading"><div><strong id="uniform-return-title">Registrar devolução</strong><small id="uniform-return-summary"></small></div><button type="button" class="icon-action" data-close-uniform-return aria-label="Fechar">${icons.close}</button></header><form id="uniform-return-form" data-uniform=""><label>Estado do item<select name="conditionOnReturn"><option>Bom estado</option><option>Com avaria</option><option>Danificado</option></select></label><label>Condição na devolução<textarea name="notes" rows="3" placeholder="Descreva o estado de conservação ou observações da devolução."></textarea></label><div class="actions uniform-form-actions"><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit" class="uniform-submit">Confirmar devolução</button></div></form></dialog>`;
  return {content:rows?table(headers,rows):'<div class="success-card">Tudo certo por aqui!</div>',actions:headingActions,dialogs:`${dialog}${swapDialog}${returnDialog}`};
}

async function uniformsPage() {
  const panel=await uniformsPanel();
  return pageTitle("Uniformes",panel.actions,"Uniformes")+panel.content+panel.dialogs;
}

async function enrollmentSettingsPage() {
  const years=await request(`/api/v1/units/${currentUnit}/academic/years`);
  const queryParams=params(); const yearId=Number(queryParams.get("year")||years[0]?.id||0);
  if(!yearId)return pageTitle("Configuração de matrículas")+'<section class="settings-page"><div class="settings-empty-state">Cadastre um ano letivo primeiro para configurar o processo de matrícula.</div></section>';
  const [settings,phases,required]=await Promise.all([request(`/api/v1/units/${currentUnit}/enrollment-settings/${yearId}`),request(`/api/v1/units/${currentUnit}/enrollment-settings/${yearId}/phases`),request(`/api/v1/units/${currentUnit}/required-documents`)]);
  const config=settings||{};
  const visiblePhases=phases.filter(item=>item.phaseType!=="Financeiro").sort((a,b)=>a.position-b.position);
  const nextPhase=visiblePhases.reduce((max,item)=>Math.max(max,item.position),0)+1;
  const switchRow=(name,title,description,isChecked)=>`<label class="settings-switch-row"><span class="settings-switch-copy"><strong>${title}</strong><small>${description}</small></span><input type="checkbox" name="${name}" ${checked(isChecked)}><span class="settings-switch-track" aria-hidden="true"></span></label>`;
  const phaseRows=visiblePhases.map(item=>`<article class="settings-phase ${item.active?"":"is-inactive"}"><span class="settings-phase-order">${String(item.position).padStart(2,"0")}</span><div class="settings-phase-copy"><strong>${esc(item.name)}</strong><span>${esc(item.phaseType)}${item.required?" · obrigatória":""}</span></div><span class="settings-chip ${item.required?"is-required":"is-muted"}">${item.required?"Obrigatória":"Opcional"}</span><button type="button" class="icon-action ${item.active?"is-active":""}" data-phase-active="${item.id}" data-year="${yearId}" data-name="${esc(item.name)}" data-type="${esc(item.phaseType)}" data-position="${item.position}" data-required="${item.required}" data-active="${item.active}" aria-label="${item.active?"Desativar fase":"Ativar fase"} ${esc(item.name)}" title="${item.active?"Desativar fase":"Ativar fase"}">${item.active?icons.check:icons.undo}</button><button type="button" class="icon-action danger" data-delete-phase="${item.id}" aria-label="Excluir fase ${esc(item.name)}" title="Excluir fase">${icons.close}</button></article>`).join("");
  const documentRows=required.map(item=>`<article class="settings-document ${item.active?"":"is-inactive"}"><span class="settings-doc-icon">${icons.document}</span><div class="settings-doc-copy"><strong>${esc(item.name)}</strong><span>${esc(item.appliesTo)}${item.notes?` · ${esc(item.notes)}`:""}</span></div><div class="settings-doc-actions"><button type="button" class="icon-action" data-requirement-required="${item.id}" data-name="${esc(item.name)}" data-applies="${esc(item.appliesTo)}" data-required="${item.required}" data-active="${item.active}" data-notes="${esc(item.notes)}" aria-label="${item.required?"Tornar documento opcional":"Tornar documento obrigatório"}" title="${item.required?"Tornar opcional":"Tornar obrigatório"}">${item.required?icons.minus:icons.check}</button><button type="button" class="icon-action ${item.active?"danger":""}" data-requirement-active="${item.id}" data-name="${esc(item.name)}" data-applies="${esc(item.appliesTo)}" data-required="${item.required}" data-active="${item.active}" data-notes="${esc(item.notes)}" aria-label="${item.active?"Desativar documento":"Ativar documento"}" title="${item.active?"Desativar":"Ativar"}">${item.active?icons.block:icons.check}</button></div></article>`).join("");
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><form class="heading-year-filter filter-panel" id="settings-year-filter" data-secondary-action><select name="year" aria-label="Ano letivo">${options(years,yearId)}</select></form><button type="button" class="icon-action" data-open-phase-modal aria-label="Adicionar fase" title="Adicionar fase">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir configuração de matrículas" title="Imprimir configuração de matrículas">${icons.print}</button></div>`;
  const phaseDialog=`<dialog id="phase-dialog" class="settings-dialog" aria-labelledby="phase-dialog-title"><div class="enrollment-action-head"><div><strong id="phase-dialog-title">Nova fase</strong></div></div><form class="settings-inline-form" id="phase-form" data-year="${yearId}"><div class="settings-inline-grid"><label class="settings-field"><span>Nome da fase *</span><input name="name" required autocomplete="off" placeholder="Ex.: Análise de documentos"></label><label class="settings-field"><span>Tipo</span><select name="phaseType"><option>Cadastro</option><option>Documentos</option><option>Análise</option><option>Enturmação</option><option>Conclusão</option></select></label><label class="settings-field"><span>Ordem *</span><input name="position" type="number" required min="1" max="99" value="${nextPhase}"></label></div><label class="settings-switch-row settings-switch-row--compact"><span class="settings-switch-copy"><strong>Obrigatória</strong><small>Precisa ser concluída para avançar.</small></span><input name="required" type="checkbox" checked><span class="settings-switch-track" aria-hidden="true"></span></label><input type="hidden" name="active" value="true"><div class="settings-inline-actions"><button type="button" class="settings-secondary modal-cancel">Cancelar</button><button type="submit" class="settings-primary">Adicionar fase</button></div></form></dialog>`;
  const requiredDocumentDialog=`<dialog id="required-document-dialog" class="settings-dialog" aria-labelledby="required-document-dialog-title"><div class="enrollment-action-head"><div><strong id="required-document-dialog-title">Novo documento</strong></div></div><form class="settings-inline-form" id="required-document-form"><div class="settings-inline-grid"><label class="settings-field"><span>Documento *</span><input name="name" required autocomplete="off" placeholder="Ex.: Certidão de nascimento"></label><label class="settings-field"><span>Aplica-se a</span><select name="appliesTo"><option>Aluno</option><option>Responsável</option><option>Matrícula</option></select></label><label class="settings-field"><span>Observações</span><input name="notes" autocomplete="off" placeholder="Opcional"></label></div><label class="settings-switch-row settings-switch-row--compact"><span class="settings-switch-copy"><strong>Obrigatório</strong><small>Impede o deferimento enquanto estiver pendente.</small></span><input name="required" type="checkbox" checked><span class="settings-switch-track" aria-hidden="true"></span></label><input type="hidden" name="active" value="true"><div class="settings-inline-actions"><button type="button" class="settings-secondary modal-cancel">Cancelar</button><button type="submit" class="settings-primary">Adicionar documento</button></div></form></dialog>`;
  return pageTitle("Configuração de matrículas", headingActions, "Configuração")+`<div class="settings-page"><div class="settings-layout"><div class="settings-main"><form class="settings-card settings-card--process" id="enrollment-settings-form" data-settings-section="settings-process" data-year="${yearId}"><header class="settings-card-head"><span class="settings-card-icon">${icons.globe}</span><div><h2>Portal e processo</h2></div></header><div class="settings-card-body"><div class="settings-switch-list">${switchRow("portalEnabled","Portal de pré-matrícula","Permite novas inscrições pelo formulário público.",config.portalEnabled)}${switchRow("reenrollmentEnabled","Rematrícula online","Libera o link de rematrícula para os responsáveis.",config.reenrollmentEnabled)}${switchRow("documentsRequiredBeforeApproval","Documentos antes do deferimento","Bloqueia o deferimento até os documentos obrigatórios serem entregues ou dispensados.",config.documentsRequiredBeforeApproval)}</div><div class="settings-field-grid"><label class="settings-field settings-field--wide"><span>Instruções para o responsável</span><textarea name="instructions" rows="3" placeholder="Explique o passo a passo, prazos e o que levar no dia da matrícula.">${esc(config.instructions||"")}</textarea><small>Texto exibido no portal de pré-matrícula.</small></label><label class="settings-field settings-field--wide"><span>Termos e autorizações</span><textarea name="terms" rows="3" placeholder="Descreva os termos aceitos no envio da inscrição.">${esc(config.terms||"")}</textarea><small>O responsável confirma este texto ao enviar.</small></label></div></div><footer class="settings-card-foot"><button type="submit" class="settings-primary">Salvar configurações</button></footer></form><section class="settings-card" id="settings-phases"><header class="settings-card-head"><span class="settings-card-icon">${icons.layers}</span><div><h2>Fases do processo</h2></div><div class="settings-card-tools"><button type="button" class="icon-action" data-open-phase-modal aria-label="Nova fase" title="Nova fase">${icons.plus}</button></div></header><div class="settings-card-body">${phaseRows?`<div class="settings-phase-list">${phaseRows}</div>`:`<div class="settings-empty-state"><strong>Nenhuma fase cadastrada</strong><span>Adicione a primeira fase do processo.</span></div>`}</div></section><section class="settings-card" id="settings-documents"><header class="settings-card-head"><span class="settings-card-icon">${icons.document}</span><div><h2>Documentos exigidos</h2></div><div class="settings-card-tools"><button type="button" class="icon-action" data-open-required-document aria-label="Novo documento" title="Novo documento">${icons.plus}</button></div></header><div class="settings-card-body">${documentRows?`<div class="settings-document-list">${documentRows}</div>`:`<div class="settings-empty-state"><strong>Nenhum documento exigido</strong><span>Cadastre os documentos do processo.</span></div>`}</div></section></div></div></div>${phaseDialog}${requiredDocumentDialog}`;
}

async function reenrollmentPortalPage() {
  const token=resolveRoute().query.get("token");
  if(!token)return pageTitle("Rematrícula online")+'<p class="notice">Link de rematrícula inválido.</p>';
  const invitation=await request(`/api/v1/reenrollment/${encodeURIComponent(token)}`);
  const classes=await request(`/api/v1/units/${invitation.unit}/academic/classes`);
  const selected=invitation.destinationClass||"";
  return pageTitle("Rematrícula online")+`<section class="dashboard-block"><h2>${esc(invitation.studentName)}</h2><p>Responsável: ${esc(invitation.guardianName||"não informado")}</p><p>Validade: ${new Date(invitation.expiresAt).toLocaleString("pt-BR")}</p><form class="panel" id="reenrollment-accept-form" data-token="${esc(token)}"><label>Turma de destino<select name="destinationClass" required ${invitation.destinationClass?"disabled":""}>${options(classes,selected)}</select></label>${invitation.destinationClass?`<input type="hidden" name="destinationClass" value="${invitation.destinationClass}">`:""}<button>Confirmar rematrícula</button></form></section>`;
}

async function yearsPage() {
  return academicYearsPage();
}


async function classesPanel() {
  const [classes,years]=await Promise.all([request(`/api/v1/units/${currentUnit}/academic/classes`),request(`/api/v1/units/${currentUnit}/academic/years`)]);
  const canManage=hasPermission("academic.manage");
  window.academicRows=classes;
  const rows=classes.map(item=>`<tr><td><a href="#turmas?class=${item.id}">${esc(item.groupName||item.name)}</a></td><td>${esc(item.section||"—")}</td><td>${esc(item.yearName)}</td><td>${esc(item.shift)}</td><td class="row-actions">${canManage?`<button type="button" class="icon-action" data-edit-academic="${item.id}" data-resource="classes" aria-label="Editar turma ${esc(item.name)}" title="Editar turma">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-class="${item.id}" data-name="${esc(item.name)}" aria-label="Excluir turma ${esc(item.name)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
  const selected=classes.find(item=>item.id===Number(params().get("class")));
  if(selected){
    const [enrollments,subjects,teachers]=await Promise.all([request(`/api/v1/units/${currentUnit}/enrollments`),request(`/api/v1/units/${currentUnit}/academic/subjects?classId=${selected.id}`),request(`/api/v1/units/${currentUnit}/people?category=Professor`)]);
    window.academicRows=subjects;
    const subjectRows=subjects.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.teacherName||"Sem educador")}</td><td>${esc(item.evaluationMode||"Não definido")}</td><td class="row-actions"><a class="icon-action" href="#diario?class=${selected.id}&subject=${item.id}" aria-label="Notas de ${esc(item.name)}" title="Notas">${icons.notes}</a><a class="icon-action" href="#resultados?class=${selected.id}&subject=${item.id}" aria-label="Resultados de ${esc(item.name)}" title="Resultados">${icons.results}</a>${canManage?`<button type="button" class="icon-action" data-edit-academic="${item.id}" data-resource="subjects" aria-label="Editar ${esc(item.name)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-subject="${item.id}" data-name="${esc(item.name)}" aria-label="Excluir ${esc(item.name)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
    const subjectForm=canManage?`<form class="panel" id="class-subject-form" data-class="${selected.id}"><label>Matéria / aula *<input name="name" required placeholder="Ex.: Matemática"></label><label>Educador<select name="teacher">${options(teachers)}</select></label>${evaluationModeField(selected.evaluationModes||selected.evaluationMode,"Formato de acompanhamento",true)}<button>Adicionar matéria</button></form>`:"";
    const deleteAction=canManage?`<button type="button" class="icon-action danger" data-delete-class="${selected.id}" data-name="${esc(selected.name)}" aria-label="Excluir turma ${esc(selected.name)}" title="Excluir turma">${icons.trash}</button>`:"";
    const headingActions=`<div class="actions page-heading-actions" data-heading-actions><a class="icon-action" href="#matriculas?class=${selected.id}&new=1" aria-label="Novo participante" title="Novo participante">${icons.plus}</a>${deleteAction}</div>`;
    return {content:`<p>${esc(selected.yearName)} · ${selected.occupied}/${selected.capacity} inscritos · ${selected.available} vagas</p><h2>Matérias e educadores</h2>${subjectRows?table(["Matéria","Educador","Formato","Ações"],subjectRows):'<p class="notice">Esta turma ainda não tem matérias. Adicione a primeira abaixo.</p>'}${subjectForm}<h2>Participantes</h2>${table(["Pessoa","Situação"],enrollments.filter(item=>item.schoolClass===selected.id).map(item=>`<tr><td><a href="#alunos?student=${item.student}">${esc(item.studentName)}</a></td><td>${esc(item.status)}</td></tr>`).join(""))}<a href="#anos?tab=turmas">Voltar às turmas</a>`,actions:headingActions,dialog:""};
  }
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-open-class aria-label="Cadastrar turma" title="Cadastrar turma">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir turmas" title="Imprimir turmas">${icons.print}</button></div>`;
  const dialog=`<dialog id="class-dialog" class="settings-dialog" aria-labelledby="class-dialog-title"><div class="enrollment-action-head"><div><strong id="class-dialog-title">Cadastrar turma</strong></div></div><form class="stacked-form application-quick-form" id="class-form"><div class="form-grid"><label>Ano letivo *<select name="year" required>${options(years)}</select></label>${input("name","Turma","text",true)}${input("shift","Turno")}${input("capacity","Vagas","number",true,'min="1"')}${evaluationModeField("","Acompanhamento padrão",true)}</div><label>Classes / variações<input name="variations" placeholder="A, B" autocomplete="off"><small>Separe por vírgula. Ex.: A, B cria Esmeralda A e Esmeralda B. Deixe vazio para uma turma sem classe.</small></label><div class="actions"><button type="submit">Cadastrar turma</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form></dialog>`;
  return {content:table(["Turma","Classe","Ano","Turno","Ações"],rows),actions:headingActions,dialog};
}

async function classesPage() {
  return academicYearsPage("turmas");
}

async function subjectsPage() {
  return academicYearsPage("materias");
}

function yearsPanel(years) {
  const canManage=hasPermission("academic.manage");
  window.academicRows=years;
  const rows=years.map(year=>`<tr><td>${esc(year.name)}</td><td>${year.minGrade.toFixed(1)}</td><td>${year.minAttendance.toFixed(1)}%</td><td class="row-actions">${canManage?`<button type="button" class="icon-action" data-edit-academic="${year.id}" data-resource="years" aria-label="Editar período ${esc(year.name)}" title="Editar período">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-year="${year.id}" data-name="${esc(year.name)}" aria-label="Excluir ano letivo ${esc(year.name)}" title="Excluir">${icons.trash}</button>`:""}${hasPermission("enrollment.update")?`<button type="button" class="icon-action" data-close-year="${year.id}" data-year-name="${esc(year.name)}" aria-label="Encerrar ano letivo ${esc(year.name)}" title="Encerrar ano letivo">${icons.check}</button>`:""}</td></tr>`).join("");
  const actions=`<div class="actions page-heading-actions" data-heading-actions>${canManage?`<button type="button" class="icon-action" data-open-year aria-label="Cadastrar ano letivo" title="Cadastrar ano letivo">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir anos letivos" title="Imprimir anos letivos">${icons.print}</button></div>`;
  const dialog=canManage?`<dialog id="year-dialog" class="settings-dialog year-create-dialog" aria-labelledby="year-dialog-title"><header class="year-dialog-heading"><div><strong id="year-dialog-title">Cadastrar ano letivo</strong><small>Parâmetros de aprovação</small></div><button type="button" class="icon-action" data-close-year-dialog aria-label="Fechar">${icons.close}</button></header><form class="stacked-form application-quick-form" id="year-form"><div class="form-grid">${input("name","Ano letivo","text",true)}${input("minGrade","Média mínima","number",true,'min="0" max="10" step="0.1"')}${input("minAttendance","Frequência mínima (%)","number",true,'min="0" max="100" step="0.1"')}</div><div class="actions year-dialog-actions"><span class="year-dialog-hints" aria-hidden="true"><kbd>Enter</kbd> salvar <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Cadastrar ano letivo</button></div></form></dialog>`:"";
  return {content:table(["Ano","Média mínima","Frequência mínima","Ações"],rows),actions,dialog};
}

function subjectsPanel(subjects,classes,teachers) {
  const canManage=hasPermission("academic.manage");
  window.academicRows=subjects;
  const classFilter=params().get("class")||"";
  const teacherFilter=params().get("teacher")||"";
  const formatFilter=params().get("format")||"";
  const visible=subjects.filter(item=>(!classFilter||String(item.schoolClass)===classFilter)&&(!teacherFilter||(teacherFilter==="none"?!item.teacher:String(item.teacher)===teacherFilter))&&(!formatFilter||evaluationModeValues(item.evaluationModes||item.evaluationMode).includes(formatFilter)));
  const formats=[...new Set([...evaluationModes,...subjects.flatMap(item=>evaluationModeValues(item.evaluationModes||item.evaluationMode))])];
  const filterForm=`<form class="subject-heading-filter" id="subject-filter" data-secondary-action><label class="subject-filter-class">Turma<select name="class" aria-label="Turma">${options(classes.map(item=>({...item,name:`${item.yearName} / ${item.name}`})),classFilter,"Todas")}</select></label><label class="subject-filter-teacher">Educador<select name="teacher" aria-label="Educador"><option value="">Todos</option><option value="none" ${teacherFilter==="none"?"selected":""}>Sem educador</option>${teachers.map(item=>`<option value="${item.id}" ${teacherFilter===String(item.id)?"selected":""}>${esc(item.name)}</option>`).join("")}</select></label><label class="subject-filter-format">Formato<select name="format" aria-label="Formato"><option value="">Todos</option>${formats.map(item=>`<option ${formatFilter===item?"selected":""}>${esc(item)}</option>`).join("")}</select></label></form>`;
  const rows=visible.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.className)}</td><td>${esc(item.teacherName||"Sem educador")}</td><td>${esc(item.evaluationMode||"Não definido")}</td><td class="row-actions"><a class="icon-action" href="#diario?class=${item.schoolClass}&subject=${item.id}" aria-label="Notas de ${esc(item.name)}" title="Notas">${icons.notes}</a><a class="icon-action" href="#resultados?class=${item.schoolClass}&subject=${item.id}" aria-label="Resultados de ${esc(item.name)}" title="Resultados">${icons.results}</a>${canManage?`<button type="button" class="icon-action" data-edit-academic="${item.id}" data-resource="subjects" aria-label="Editar ${esc(item.name)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-subject="${item.id}" data-name="${esc(`${item.name} (${item.className})`)}" aria-label="Excluir ${esc(item.name)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
  const form=canManage?`<form class="subject-form" id="subject-form"><div class="subject-form-fields"><label class="subject-name-field">Matéria / aula *<input name="name" required placeholder="Ex.: Matemática"></label><label class="subject-class-field">Turma *<select name="schoolClass" required>${options(classes)}</select></label><label class="subject-teacher-field">Educador<select name="teacher">${options(teachers)}</select></label><div class="subject-format-field">${evaluationModeField("","Formato de acompanhamento",true,evaluationModes.slice(0,3))}</div></div><div class="actions subject-form-actions"><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Cadastrar matéria</button></div></form>`:"";
  const dialog=canManage?`<dialog id="subject-dialog" class="settings-dialog subject-create-dialog" aria-labelledby="subject-dialog-title" aria-describedby="subject-dialog-description"><header class="subject-form-heading"><div><strong id="subject-dialog-title">Nova matéria</strong><small id="subject-dialog-description">Defina a turma, o educador e o acompanhamento.</small></div><button type="button" class="icon-action" data-close-subject-dialog aria-label="Fechar">${icons.close}</button></header>${form}</dialog>`:"";
  const actions=`<div class="actions page-heading-actions subject-heading-actions" data-heading-actions>${filterForm}${canManage?`<button type="button" class="icon-action" data-open-subject-dialog aria-label="Cadastrar matéria" title="Cadastrar matéria">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir matérias" title="Imprimir matérias">${icons.print}</button></div>`;
  return {content:table(["Matéria","Turma","Educador","Formato","Ações"],rows),actions,dialog};
}

function vacanciesPanel(classes) {
  const rows=classes.map(item=>`<tr><td>${esc(item.groupName||item.name)}</td><td>${esc(item.section||"—")}</td><td>${esc(item.yearName)}</td><td>${esc(item.shift)}</td><td>${item.capacity}</td><td>${item.occupied}</td><td>${item.available}</td><td class="row-actions"><a class="icon-action" href="#turmas?class=${item.id}" aria-label="Abrir turma ${esc(item.name)}" title="Abrir turma">${icons.open}</a></td></tr>`).join("");
  return {content:table(["Turma","Classe","Ano","Turno","Capacidade","Ocupação","Disponíveis","Ações"],rows),actions:`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-print-report aria-label="Imprimir vagas" title="Imprimir vagas">${icons.print}</button></div>`,dialog:""};
}

function educatorsPanel(people) {
  const canManage=hasPermission("people.update");
  const educators=people.filter(item=>["Professor","Voluntário","Outro"].includes(item.category));
  const educatorKey=params().get("educator");
  if(educatorKey&&educatorKey!=="new"){
    const educator=educators.find(item=>String(item.id)===educatorKey);
    const back=`<a class="icon-action" href="/anos?tab=educadores" aria-label="Voltar aos educadores" title="Voltar aos educadores">${icons.back}</a>`;
    if(!educator)return {title:"Educador não encontrado",content:'<p class="notice">Este educador não está disponível na unidade selecionada.</p>',actions:back};
    const fields=[["Categoria",educator.category],["Telefone",educator.phone],["E-mail",educator.email],["Formação",educator.education]];
    const rows=fields.map(([label,value])=>`<tr><td>${label}</td><td>${esc(value||"—")}</td></tr>`).join("");
    const edit=canManage?`<a class="icon-action" href="/pessoas?person=${educator.id}&edit=1" aria-label="Editar pessoa" title="Editar pessoa">${icons.edit}</a>`:"";
    const print=`<button type="button" class="icon-action" data-print-report aria-label="Imprimir ficha de ${esc(educator.name)}" title="Imprimir ficha">${icons.print}</button>`;
    return {title:educator.name,content:table(["Dados do educador","Informação"],rows),actions:`<div class="actions page-heading-actions" data-heading-actions>${back}${edit}${print}</div>`};
  }
  const eligible=people.filter(item=>!["Aluno","Fornecedor"].includes(item.category)&&(ageFromBirth(item.birth)??-1)>=16);
  const rows=educators.map(item=>`<tr><td>${esc(item.name)}</td><td>${esc(item.category)}</td><td>${esc(item.phone||item.email||"—")}</td><td class="row-actions"><a class="icon-action" href="/anos?tab=educadores&educator=${item.id}" aria-label="Abrir ficha de ${esc(item.name)}" title="Abrir ficha">${icons.open}</a></td></tr>`).join("");
  const form=canManage?`<form class="stacked-form application-quick-form educator-create-form" id="educator-form"><div class="educator-create-layout"><label>Pessoa existente *<select name="person" required ${eligible.length?"":"disabled"}><option value="">Selecione uma pessoa</option>${eligible.map(item=>`<option value="${item.id}" data-name="${esc(item.name)}" data-category="${esc(item.category)}" data-contact="${esc(item.phone||item.email||"")}">${esc(item.name)}</option>`).join("")}</select><small>Para atuar como educador, a pessoa precisa ter 16 anos ou mais.</small></label><section class="educator-person-preview" aria-live="polite"><span class="educator-preview-label">Dados da pessoa</span><strong data-educator-name>Nenhuma pessoa selecionada</strong><span data-educator-category>Os dados aparecem após a seleção.</span><small data-educator-contact></small></section></div><div class="actions educator-create-actions"><button type="button" class="button-secondary modal-cancel" data-close-educator>Cancelar</button><button type="submit" ${eligible.length?"":"disabled"}>Tornar educador</button></div></form>`:"";
  const dialog=canManage?`<dialog id="educator-dialog" class="settings-dialog educator-dialog" aria-labelledby="educator-dialog-title" aria-describedby="educator-dialog-description"><header class="educator-dialog-heading"><div><strong id="educator-dialog-title">Novo educador</strong><small id="educator-dialog-description">Vincule uma pessoa cadastrada para atuar nas matérias.</small></div><button type="button" class="icon-action" data-close-educator aria-label="Fechar">${icons.close}</button></header>${form}</dialog>`:"";
  return {content:table(["Educador","Categoria","Contato","Ações"],rows),actions:`<div class="actions page-heading-actions" data-heading-actions>${canManage?`<button type="button" class="icon-action" data-open-educator aria-label="Cadastrar educador" title="Cadastrar educador">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir educadores" title="Imprimir educadores">${icons.print}</button></div>`,dialog};
}

async function academicYearsPage(forcedTab) {
  const [years,classes,subjects,people]=await Promise.all([
    request(`/api/v1/units/${currentUnit}/academic/years`),
    request(`/api/v1/units/${currentUnit}/academic/classes`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/subjects`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/people`).catch(()=>[])
  ]);
  const allowed=["anos","turmas","vagas","materias","educadores"];
  const requested=forcedTab||params().get("tab")||"anos";
  const tab=allowed.includes(requested)?requested:"anos";
  const teachers=people.filter(item=>item.category==="Professor");
  const panel=tab==="turmas"?await classesPanel():tab==="vagas"?vacanciesPanel(classes):tab==="materias"?subjectsPanel(subjects,classes,teachers):tab==="educadores"?educatorsPanel(people):yearsPanel(years);
  const titles={anos:"Anos letivos",turmas:"Turmas",vagas:"Vagas",materias:"Matérias",educadores:"Educadores"};
  const tabs=moduleTabs(allowed.map(key=>({key,label:titles[key],href:`#anos?tab=${key}`})),tab,"Seções de anos letivos");
  return pageTitle(panel.title||titles[tab],panel.actions,tab==="materias"?"Matérias":tab==="educadores"?"Educadores":tab==="turmas"?"Turmas":"")+`${tabs}${panel.content}${panel.dialog||""}`;
}


// A API já devolve a lista completa. Reutilizar as linhas mantém os handlers e
// evita que uma resposta atrasada desfaça uma seleção feita logo em seguida.
function bindMobileEnrollmentFilter() {
  const form = $("#enrollment-history-filter");
  const body = $("#app .enrollments-list tbody");
  if (!body || !form) return;
  const rows = [...body.rows].filter(row => row.hasAttribute("data-group"));
  if (!rows.length) return;
  const empty = document.createElement("tr");
  empty.innerHTML = `<td colspan="7" class="empty-state">${mobileEmptyState("Nenhuma matrícula encontrada.","Ajuste os filtros para procurar outros registros.")}<button type="button" class="button-secondary">Limpar filtros</button></td>`;
  const apply = () => {
    const {year,group,section,status} = form.elements;
    const visible = rows.filter(row => {
      const record = row.querySelector("[data-enrollment-actions]").dataset;
      return (!year.value || record.year === year.value) && (!status.value || record.status === status.value)
        && (!group.value || row.dataset.group === group.value) && (!section.value || row.dataset.section === section.value);
    });
    body.replaceChildren(...(visible.length ? visible : [empty]));
    const search = $("#page-search-input");
    if (search?.value) search.dispatchEvent(new Event("input"));
    updatePrintMeta();
  };
  form.onchange = () => {
    if (form.elements.link.value === "sem") return form.requestSubmit();
    const query = new URLSearchParams([...new FormData(form)].filter(([,value]) => value));
    activeUrl = routePath("matriculas",query);
    history.replaceState(history.state,"",activeUrl);
    apply();
  };
  empty.querySelector("button").onclick = () => {
    form.querySelectorAll("select").forEach(select => {select.value = "";});
    form.onchange();
    form.elements.year.focus({preventScroll:true});
  };
  apply();
}

async function enrollmentsPage() {
  const [enrollments,students,classes,unitClasses]=await Promise.all([
    request(`/api/v1/units/${currentUnit}/enrollments`),request(`/api/v1/units/${currentUnit}/students`),
    request(`/api/v1/units/${currentUnit}/academic/classes`),Promise.all(units.map(async unit=>({unit,classes:await request(`/api/v1/units/${unit.id}/academic/classes`)})))
  ]);
  const selectedStudent=Number(params().get("student")||0);
  const yearFilter=params().get("year")||"";
  const statusFilter=params().get("status")||"";
  const linkFilter=params().get("link")||"";
  const groupFilter=params().get("group")||"";
  const sectionFilter=params().get("section")||"";
  const historyYears=[...new Set(enrollments.map(item=>item.yearName))].filter(Boolean).sort();
  const classById=new Map(classes.map(item=>[item.id,item]));
  const classGroup=item=>classById.get(item.schoolClass)?.groupName||classById.get(item.schoolClass)?.name||"";
  const classSection=item=>classById.get(item.schoolClass)?.section||"";
  const active=enrollments.filter(item=>item.status==="Ativa"&&(!selectedStudent||item.student===selectedStudent));
  const allDestinationClasses=unitClasses.flatMap(group=>group.classes.map(item=>({...item,name:`${group.unit.name} — ${item.yearName} / ${item.name}`,unit:group.unit.id})));
  const studentPeople=students.filter(person=>person.category==="Aluno");
  window.enrollmentContext={active,classes,allDestinationClasses,units,students:studentPeople};
  const showUnlinked=linkFilter==="sem";
  const activeStudentIds=new Set(enrollments.filter(item=>item.status==="Ativa").map(item=>item.student));
  const unlinkedStudents=studentPeople.filter(student=>!activeStudentIds.has(student.id));
  const mobile = mobileRouteScope();
  const scoped = showUnlinked ? [] : enrollments.filter(item => !selectedStudent || item.student === selectedStudent);
  const visible = mobile ? scoped : scoped.filter(item => (!yearFilter || item.yearName === yearFilter)
    && (!statusFilter || item.status === statusFilter) && (!groupFilter || classGroup(item) === groupFilter)
    && (!sectionFilter || classSection(item) === sectionFilter));
  const enrollmentAttributes=item=>`data-enrollment="${item.id}" data-student="${item.student}" data-class="${item.schoolClass}" data-year="${esc(item.yearName)}" data-class-name="${esc(item.className)}" data-name="${esc(item.studentName)}" data-origin="${esc(item.origin)}" data-status="${esc(item.status)}" data-documents="${esc(item.documentStatus)}"`;
  const enrollmentActions=item=>`<button type="button" class="icon-action" data-enrollment-actions="${item.id}" ${enrollmentAttributes(item)} ${item.status!=="Ativa"?"disabled":""} aria-label="Operações desta inscrição" title="Operações desta inscrição">${icons.actions}</button><button type="button" class="icon-action danger" data-enrollment-status="${item.id}" data-status="Cancelada" ${item.status!=="Ativa"?"disabled":""} aria-label="Cancelar matrícula" title="Cancelar matrícula">${icons.close}</button>${item.previous?`<button type="button" class="icon-action danger" data-undo-reenrollment="${item.id}" aria-label="Desfazer rematrícula" title="Desfazer rematrícula">${icons.undo}</button>`:""}`;
  const rows=visible.map(item=>`<tr${mobile?` data-group="${esc(classGroup(item))}" data-section="${esc(classSection(item))}"`:""}><td>${esc(item.studentName)}</td><td>${esc(item.yearName)}</td><td>${esc(item.className)}</td><td>${esc(item.origin)}</td><td>${esc(item.documentStatus)}</td><td>${mobileEnrollmentStatus(item.status)}</td><td class="row-actions enrollment-actions">${enrollmentActions(item)}</td></tr>`).join("");
  const unlinkedRows=unlinkedStudents.map(student=>`<tr><td><a href="#alunos?student=${student.id}">${esc(student.name)}</a></td><td>${esc(formatDate(student.birth))}</td><td>${esc(student.phone||"—")}</td><td>${esc(student.email||"—")}</td><td class="row-actions"><a class="icon-action" href="#matriculas?student=${student.id}&new=1" aria-label="Matricular ${esc(student.name)}" title="Matricular">${icons.reenroll}</a></td></tr>`).join("");
  const linkOptions=`<option value="" ${linkFilter!=="sem"?"selected":""}>Todas</option><option value="sem" ${showUnlinked?"selected":""}>Sem matrícula ativa</option>`;
  const groups=[...new Set(classes.map(item=>item.groupName||item.name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const sections=[...new Set(classes.map(item=>item.section).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const historyFilter=showUnlinked
    ? `<label>Vínculo<select name="link">${linkOptions}</select></label>`
    : `<label>Ano<select name="year"><option value="">Todos</option>${historyYears.map(year=>`<option ${yearFilter===year?"selected":""}>${esc(year)}</option>`).join("")}</select></label><label>Turma<select name="group"><option value="">Todas</option>${groups.map(group=>`<option ${groupFilter===group?"selected":""}>${esc(group)}</option>`).join("")}</select></label><label>Classe<select name="section"><option value="">Todas</option>${sections.map(section=>`<option ${sectionFilter===section?"selected":""}>${esc(section)}</option>`).join("")}</select></label><label>Situação<select name="status"><option value="">Todas</option>${["Ativa","Cancelada","Transferida"].map(status=>`<option ${statusFilter===status?"selected":""}>${status}</option>`).join("")}</select></label><label>Vínculo<select name="link">${linkOptions}</select></label>`;
  const unlinkedSection=showUnlinked
    ? `<h2>Cadastros sem matrícula ativa (${unlinkedStudents.length})</h2>${table(["Participante","Nascimento","Contato","E-mail","Ações"],unlinkedRows)}`
    : "";
  return pageTitle("Matrículas e histórico", `<div class="actions page-heading-actions" data-heading-actions><form class="filter-panel heading-filters" id="enrollment-history-filter">${selectedStudent?`<input type="hidden" name="student" value="${selectedStudent}">`:""}${historyFilter}</form><button type="button" class="icon-action" data-new-enrollment aria-label="Nova matrícula" title="Nova matrícula">${icons.plus}</button><button type="button" class="icon-action" data-secondary-action data-print-report aria-label="Imprimir relatório" title="Imprimir relatório">${icons.print}</button><a class="icon-action" data-secondary-action href="#historico-unidade" aria-label="Histórico" title="Histórico">${icons.history}</a></div>`, "Matrículas")+`${unlinkedSection || table(["Aluno","Ano","Turma","Origem","Documentos","Situação","Ações"],rows,{wrapperClass:"enrollments-list"})}`;
}

let dismissedDiarySubject="";
const lastDiaryKey=()=>auth?.userId?`now:last-diary:${auth.userId}:${currentUnit}`:null;
function readLastDiary(){
  const key=lastDiaryKey();
  try{return key?JSON.parse(localStorage.getItem(key)):null;}catch{return null;}
}

function mobileDiaryContexts(classes, subjects, date) {
  const cards = subjects.map(subject => {
    const group = classes.find(item => Number(item.id) === Number(subject.schoolClass));
    if (!group) return "";
    const query = new URLSearchParams({class:group.id, subject:subject.id, date});
    const context = [group.name, group.shift, group.yearName].filter(Boolean).join(" · ");
    return `<a class="mobile-lesson-card" href="#diario?${esc(query.toString())}">
      <strong>${esc(subject.name)}</strong><span>${esc(context)}</span>
    </a>`;
  }).join("");
  return `<section class="mobile-lessons"><h2>Escolha a turma e a matéria</h2>
    <label>Data da aula<input type="date" id="diary-context-date" value="${esc(date)}"></label>
    ${cards || mobileEmptyState("Nenhuma matéria vinculada.", "Peça à coordenação para conferir suas turmas.")}
  </section>`;
}

async function diaryPage({embedded=false}={}) {
  const [allClasses,portal]=await Promise.all([
    request(`/api/v1/units/${currentUnit}/academic/classes`),
    request(`/api/v1/units/${currentUnit}/portal`).catch(()=>null)
  ]);
  const teacherDiary=portal?.kind==="TEACHER";
  const teacherClassIds=new Set((portal?.classes||[]).map(item=>Number(item.id)));
  const teacherSubjectIds=new Set((portal?.subjects||[]).map(item=>Number(item.id)));
  const classes=teacherDiary?allClasses.filter(item=>teacherClassIds.has(Number(item.id))):allClasses;
  const params=resolveRoute().query;
  const date=params.get("date")||localIsoDate();
  if (mobileRouteScope() && teacherDiary && !params.get("class") && !params.get("subject")) {
    const content = mobileDiaryContexts(classes, portal.subjects || [], date);
    return embedded ? {content,actions:""} : pageTitle("Diário de classe")+content;
  }
  const last=readLastDiary();
  const requestedClass=Number(params.get("class")||0);
  const previousClass=classes.find(item=>Number(item.id)===Number(last?.classId));
  const classId=Number((classes.some(item=>Number(item.id)===requestedClass)?requestedClass:previousClass?.id)||classes[0]?.id||0);
  const selectedClass=classes.find(item=>item.id===classId);
  const availableSubjects=classId?await request(`/api/v1/units/${currentUnit}/academic/subjects?classId=${classId}`):[];
  const subjects=teacherDiary?availableSubjects.filter(item=>teacherSubjectIds.has(Number(item.id))):availableSubjects;
  const requestedSubject=Number(params.get("subject")||0);
  const subjectId=Number((subjects.some(item=>Number(item.id)===requestedSubject)?requestedSubject:subjects.find(item=>classId===Number(last?.classId)&&Number(item.id)===Number(last?.subjectId))?.id)||subjects.find(item=>evaluationModeValues(item.evaluationModes||item.evaluationMode).includes("Notas"))?.id||subjects[0]?.id||0);
  const selectedSubject=subjects.find(item=>item.id===subjectId);
  const evaluationMode=selectedSubject?.evaluationMode;
  const evaluationModeList=evaluationModeValues(selectedSubject?.evaluationModes||selectedSubject?.evaluationMode);
  if(evaluationModeList.length && !evaluationModeList.includes("Notas")){const body=`<p>Modalidade: ${esc(evaluationMode)}. O diário com notas não se aplica a esta matéria.</p>`;return embedded?{content:body,actions:""}:pageTitle("Acompanhamento da matéria")+body;}
  const tabs=[["diario","Diário de classe"],["ocorrencias","Ocorrências"],["advertencia","Advertência"],["registro","Registro (aula)"]];
  const tab=tabs.some(([key])=>key===params.get("tab"))?params.get("tab"):"diario";
  const loadedDay=classId&&subjectId?await request(`/api/v1/units/${currentUnit}/classes/${classId}/diary?subject=${subjectId}&date=${date}`):{date,hadClass:false,students:[]};
  const day={...loadedDay,hadClass:params.has("hadClass")?params.get("hadClass")==="true":Boolean(loadedDay.hadClass)};
  const [plans,records,enrollments]=classId&&subjectId?await Promise.all([
    request(`/api/v1/units/${currentUnit}/lesson-plans?classId=${classId}`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/lesson-records?classId=${classId}&subjectId=${subjectId}&from=${date}&to=${date}`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/enrollments`).catch(()=>[])
  ]):[[],[],[]];
  window.diaryRecords=records;
  const record=records.find(item=>Number(item.subjectId||0)===subjectId)||records[0]||null;
  const planTitle=plans.filter(item=>Number(item.subjectId)===subjectId&&item.scheduledOn===date).map(item=>item.title).join(" · ");
  const complete=Boolean(day.hadClass&&day.students.length&&day.students.every(student=>student.attendance&&(student.attendance==="F"||student.grade!=null)));
  const closedKey=`asu-diary-closed:${currentUnit}:${classId}:${subjectId}:${date}`;
  let closed=false;try{closed=localStorage.getItem(closedKey)==="1"}catch{}
  closed=Boolean(closed&&day.hadClass);
  const query=extra=>{const value=new URLSearchParams({class:String(classId),subject:String(subjectId),date,tab,hadClass:String(Boolean(day.hadClass)),...extra});return value.toString();};
  const tabNav=`<nav class="diary-tabs" aria-label="Seções do diário de classe">${tabs.map(([key,label])=>`<a class="diary-tab ${tab===key?"is-active":""}" href="#diario?${query({tab:key})}" ${tab===key?'aria-current="page"':""}>${label}</a>`).join("")}</nav>`;
  const activeOccurrences=records.flatMap(item=>(item.occurrences||[]).map(occurrence=>({...occurrence,recordId:item.id})));
  const occurrenceRows=kind=>activeOccurrences.filter(item=>(item.kind||"OCORRENCIA")===kind).map(item=>`<tr><td>${esc(item.studentName||"—")}</td><td>${esc(item.severity||"BAIXA")}</td><td>${esc(item.description)}</td><td>${item.createdAt?esc(formatDateTime(item.createdAt)):"—"}</td><td class="row-actions"><button type="button" class="icon-action" data-edit-diary-occurrence="${item.id}" data-record="${item.recordId}" data-student="${item.studentId||""}" data-severity="${esc(item.severity||"BAIXA")}" data-kind="${esc(item.kind||"OCORRENCIA")}" data-description="${esc(item.description)}" aria-label="Editar ${kind==="ADVERTENCIA"?"advertência":"ocorrência"}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-diary-occurrence="${item.id}" data-record="${item.recordId}" aria-label="Excluir ${kind==="ADVERTENCIA"?"advertência":"ocorrência"}" title="Excluir">${icons.trash}</button></td></tr>`).join("");
  const summaryRows=day.students.map(student=>{
    const grade=student.grade==null?"—":Number(student.grade).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1});
    const attendance=student.attendance==="P"?"Presente":student.attendance==="F"?"Falta":"—";
    return `<tr data-enrollment="${student.enrollment}"><td>${esc(student.studentName)}</td><td>${grade}</td><td>${attendance}</td><td class="row-actions"><button type="button" class="icon-action" data-edit-diary-entry="${student.enrollment}" data-name="${esc(student.studentName)}" data-grade="${student.grade??""}" data-attendance="${student.attendance||""}" aria-label="Editar nota e presença de ${esc(student.studentName)}" title="Editar nota e presença">${icons.edit}</button><button type="button" class="icon-action danger" data-remove-diary-entry="${student.enrollment}" aria-label="Remover nota e presença de ${esc(student.studentName)}" title="Remover nota e presença">${icons.trash}</button></td></tr>`;
  }).join("");
  const editableRows=day.students.map(student=>`<tr data-enrollment="${student.enrollment}"><td>${esc(student.studentName)}</td><td class="diary-note"><input form="marks-form" name="grade_${student.enrollment}" aria-label="Nota de ${esc(student.studentName)}" data-diary-grade type="number" inputmode="decimal" min="0" max="10" step="0.1" value="${student.grade??""}" ${day.hadClass?"":"disabled hidden"}><span data-diary-dash ${day.hadClass?"hidden":""}>-</span></td><td class="diary-attendance"><label class="attendance-option"><input form="marks-form" type="checkbox" name="present_${student.enrollment}" aria-label="Presença de ${esc(student.studentName)}" data-diary-p ${student.attendance==="P"?"checked":""} ${day.hadClass?"":"disabled hidden"}><span>${mobileRouteScope()?"Presente":"P"}</span></label><label class="attendance-option"><input form="marks-form" type="checkbox" name="absent_${student.enrollment}" aria-label="Falta de ${esc(student.studentName)}" data-diary-f ${student.attendance==="F"?"checked":""} ${day.hadClass?"":"disabled hidden"}><span>${mobileRouteScope()?"Falta":"F"}</span></label><span data-diary-dash ${day.hadClass?"hidden":""}>-</span></td><td class="diary-print-col">${esc(planTitle||"—")}</td><td class="row-actions"><button type="button" class="icon-action" data-edit-diary-entry="${student.enrollment}" data-name="${esc(student.studentName)}" data-grade="${student.grade??""}" data-attendance="${student.attendance||""}" aria-label="Editar nota e presença de ${esc(student.studentName)}" title="Editar nota e presença">${icons.edit}</button><button type="button" class="icon-action danger" data-remove-diary-entry="${student.enrollment}" aria-label="Remover nota e presença de ${esc(student.studentName)}" title="Remover nota e presença">${icons.trash}</button></td></tr>`).join("");
  const marksBlock=closed
    ? `<section class="diary-closed"><h2>Lançamento concluído</h2>${table(["Aluno","Nota","Presença","Ações"],summaryRows)}</section>`
    : `<form id="marks-form" data-class="${classId}" data-subject="${subjectId}" data-date="${date}">${mobileRouteScope()&&day.students.length?'<div class="mobile-diary-actions"><button type="button" class="button-secondary" data-diary-all-present>Marcar todos como presentes</button><span data-diary-counts role="status"></span></div>':""}<div class="diary-table">${table(["Aluno","Nota","Presença","Aula (planejamento)","Ações"],editableRows,{headerClasses:["","","","diary-print-col",""]})}</div><p class="field-hint">Alunos com falta não exigem nota. O lançamento é salvo automaticamente.</p>${mobileRouteScope()&&day.students.length?'<div class="mobile-diary-save"><span role="status"></span><button type="button" data-save-marks disabled>Salvar</button></div>':""}</form>`;
  const recordRows=records.map(item=>`<tr><td>${item.date?esc(formatDate(item.date)):"—"}</td><td>${esc(item.planTitle||"—")}</td><td>${esc(item.content||"—")}</td><td>${esc(item.homeworkText||"—")}</td><td class="row-actions"><button type="button" class="icon-action" data-edit-diary-record="${item.id}" aria-label="Editar registro da aula" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-diary-record="${item.id}" aria-label="Excluir registro da aula" title="Excluir">${icons.trash}</button></td></tr>`).join("");
  const recordTable=`<h2>Registros da aula</h2>${table(["Data","Planejamento","Conteúdo","Tarefa","Ações"],recordRows)}`;
  const recordForm=`<form id="diary-record-form" data-record="${record?.id||""}" data-class="${classId}" data-subject="${subjectId}" data-date="${date}" data-teacher="${record?.teacherId||""}"><div class="form-grid"><label>Planejamento<select name="planId"><option value="">Sem planejamento</option>${plans.filter(item=>Number(item.subjectId)===subjectId).map(item=>`<option value="${item.id}" ${Number(record?.planId)===item.id?"selected":""}>${esc(item.title)}</option>`).join("")}</select></label>${textarea("content","Conteúdo realizado",record?.content||"",false,"","Descreva o conteúdo trabalhado...")}${textarea("activities","Atividades",record?.activities||"",false,"","Dinâmicas ou exercícios...")}${textarea("homework","Tarefa de casa",record?.homeworkText||"",false,"","Atividade para casa...")}${textarea("notes","Observações",record?.notes||"",false,"","Notas adicionais da turma...")}</div><div class="actions"><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Salvar registro</button></div></form>`;
  const recordDialog=`<dialog id="diary-record-dialog" class="settings-dialog" aria-labelledby="diary-record-title"><div class="enrollment-action-head"><div><strong id="diary-record-title">Registro da aula</strong><small>Preencha o que aconteceu nesta aula.</small></div><button type="button" class="icon-action" aria-label="Fechar" data-close-diary-record>${icons.close}</button></div>${recordForm}</dialog>`;
  const entryDialog=`<dialog id="diary-entry-dialog" class="settings-dialog" aria-labelledby="diary-entry-title"><div class="enrollment-action-head"><div><strong id="diary-entry-title">Editar nota e presença</strong><small id="diary-entry-name"></small></div></div><form id="diary-entry-form" data-enrollment=""><label>Nota<input name="grade" type="number" min="0" max="10" step="0.1" placeholder="Não exigida em caso de falta"></label><label>Presença<select name="attendance" required><option value="P">Presente</option><option value="F">Falta</option></select></label><div class="actions"><button type="submit">Salvar</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form></dialog>`;
  const occurrenceDialog=`<dialog id="diary-occurrence-dialog" class="diary-occurrence-dialog" aria-labelledby="diary-occurrence-title"><header class="diary-occurrence-heading"><div><strong id="diary-occurrence-title">Lançar ocorrência</strong><small>Registre uma ocorrência vinculada à aula.</small></div><button type="button" class="icon-action" data-close-diary-occurrence aria-label="Fechar">${icons.close}</button></header><form id="diary-occurrence-form" data-occurrence="" data-record="" data-kind="OCORRENCIA"><input type="hidden" name="kind" value="OCORRENCIA"><div class="diary-occurrence-fields"><label>Participante<select name="studentId"><option value="">Sem participante</option>${enrollments.filter(item=>Number(item.schoolClass)===classId&&item.status==="Ativa").map(item=>`<option value="${item.student}">${esc(item.studentName)}</option>`).join("")}</select></label><label>Gravidade<select name="severity"><option value="BAIXA">Baixa</option><option value="MEDIA">Média</option><option value="ALTA">Alta</option></select></label><label class="diary-occurrence-description">Descrição<textarea name="description" required placeholder="Descreva a ocorrência..."></textarea></label></div><div class="actions diary-occurrence-actions"><button type="button" class="button-secondary modal-cancel">Cancelar</button><button type="submit">Salvar</button></div></form></dialog>`;
  const plusKind=tab==="advertencia"?"ADVERTENCIA":"OCORRENCIA";
  const plusLabel=tab==="advertencia"?"Nova advertência":tab==="registro"?"Novo registro da aula":tab==="ocorrencias"?"Nova ocorrência":"Lançar ocorrência";
  const plusAction=tab==="registro"
    ? `<button type="button" class="icon-action" data-open-diary-record aria-label="${plusLabel}" title="${plusLabel}">${icons.plus}</button>`
    : `<button type="button" class="icon-action" data-open-diary-occurrence data-kind="${plusKind}" ${classId&&subjectId?"":"disabled"} aria-label="${plusLabel}" title="${plusLabel}">${icons.plus}</button>`;
  const filter=`<form class="filter-panel heading-filters diary-filter" id="diary-filter"><input type="hidden" name="tab" value="${tab}"><label class="diary-class-field">Turma<select name="class">${options(classes,classId)}</select></label><label class="diary-subject-field">Matéria<select name="subject">${options(subjects,subjectId)}</select></label><label class="diary-status-field">Aula realizada<select name="hadClass" id="diary-had-class"><option value="true" ${day.hadClass?"selected":""}>Sim</option><option value="false" ${day.hadClass?"":"selected"}>Não</option></select></label><label>Data<input name="date" type="date" value="${esc(date)}"></label></form>`;
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions>${filter}${plusAction}<button type="button" class="icon-action" data-print-report aria-label="Imprimir diário de classe" title="Imprimir">${icons.print}</button><span id="diary-autosave" class="autosave-indicator" hidden aria-live="polite">${icons.save}<span>Salvo</span></span></div>`;
  const needsSubject=Boolean(classId&&!subjects.length);
  const subjectDialog=needsSubject?`<dialog id="diary-subject-dialog" data-class="${classId}" class="settings-dialog compact-notice-dialog" aria-labelledby="diary-subject-title">
    <div data-missing-subject><p id="diary-subject-title">Esta turma não possui matéria cadastrada.</p>${hasPermission("academic.manage")?'<button type="button" data-create-diary-subject>Adicionar matéria</button>':""}</div>
    ${hasPermission("academic.manage")?`<div data-diary-subject-create hidden><header><div><strong id="diary-subject-form-title">Adicionar matéria</strong><small>Cadastre o nome agora; você poderá completar os detalhes depois.</small></div><button type="button" class="icon-action" data-cancel-diary-subject aria-label="Fechar">${icons.close}</button></header><form id="diary-subject-form" data-class="${classId}"><label>Nome da matéria *<input name="name" required maxlength="120" placeholder="Ex.: Matemática"></label><div class="actions"><button type="button" class="button-secondary" data-cancel-diary-subject>Cancelar</button><button type="submit">Adicionar matéria</button></div></form></div>`:""}
   </dialog>`:"";
  const notice=!classId?"Cadastre ou selecione uma turma.":needsSubject?"":!subjectId?"Selecione uma matéria para abrir o diário de classe.":!day.students.length?"Esta turma não possui inscrições ativas. Abra Inscrições para incluir participantes.":"";
  const content=tab==="ocorrencias"
    ? table(["Participante","Gravidade","Descrição","Registrada em","Ações"],occurrenceRows("OCORRENCIA"))
    : tab==="advertencia"
    ? table(["Participante","Gravidade","Descrição","Registrada em","Ações"],occurrenceRows("ADVERTENCIA"))
    : tab==="registro"
    ? recordTable
    : marksBlock;
  const switchContext=mobileRouteScope()&&teacherDiary?`<a class="mobile-diary-switch" href="#diario?date=${encodeURIComponent(date)}">Trocar turma ou matéria</a>`:"";
  const body=`${tabNav}${switchContext}${notice?`<p class="notice">${esc(notice)}</p>`:""}<section id="diary-workspace" data-closed="${closed}" data-complete="${complete}" data-closed-key="${esc(closedKey)}" data-class="${classId}" data-subject="${subjectId}" data-date="${date}" data-tab="${tab}">${content}</section>${entryDialog}${recordDialog}${occurrenceDialog}${subjectDialog}`;
  return embedded?{content:body,actions:headingActions}:pageTitle("Diário de classe", headingActions)+body;
}

async function resultsPanel() {
  const classes=await request(`/api/v1/units/${currentUnit}/academic/classes`);
  const params=resolveRoute().query;
  const classId=Number(params.get("class")||classes[0]?.id||0);
  const subjects=classId?await request(`/api/v1/units/${currentUnit}/academic/subjects?classId=${classId}`):[];
  const selectedClass=classes.find(item=>item.id===classId);
  const requestedSubject=Number(params.get("subject")||0);
  const subjectId=subjects.some(item=>Number(item.id)===requestedSubject)?requestedSubject:Number(subjects[0]?.id||0);
  const selectedSubject=subjects.find(item=>Number(item.id)===subjectId);
  const mode=evaluationModeValues(selectedSubject?.evaluationModes||selectedSubject?.evaluationMode);
  const descriptive=mode.includes("Descritivo")||mode.includes("Descritivo e Frequência")||(mode.includes("Frequência")&&!mode.includes("Notas"));
  const month=params.get("month")||localIsoDate().slice(0,7);
  const monthOptions=Array.from({length:12},(_,index)=>{const date=new Date();date.setDate(1);date.setMonth(date.getMonth()-11+index);const value=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`;return `<option value="${value}" ${month===value?"selected":""}>${new Intl.DateTimeFormat("pt-BR",{month:"long",year:"numeric"}).format(date)}</option>`;}).join("");
  const subjectOptions=subjects.map(item=>`<option value="${item.id}" ${subjectId===Number(item.id)?"selected":""}>${esc(item.name)}</option>`).join("");
  const monthFilter=descriptive?`<label>Mês<select name="month">${monthOptions}</select></label>`:"";
  const actions=`<div class="actions page-heading-actions" data-heading-actions><form class="results-heading-filter filter-panel" id="results-filter"><label>Turma<select name="class">${options(classes,classId)}</select></label><label>Matéria<select name="subject">${subjectOptions||'<option value="">Nenhuma matéria</option>'}</select></label>${monthFilter}</form><button type="button" class="icon-action" data-print-report aria-label="Imprimir resultados" title="Imprimir resultados">${icons.print}</button><button type="button" class="results-export-button" data-export-results>${icons.download}<span>Exportar relatório</span></button></div>`;
  const results=classId&&subjectId?await request(`/api/v1/units/${currentUnit}/classes/${classId}/results?${new URLSearchParams({subject:String(subjectId),month})}`):[];
  if(descriptive){
    const attended=results.map(item=>item.attendance==null?Number.NaN:Number(item.attendance)).filter(Number.isFinite);
    const averageAttendance=attended.length?Math.round(attended.reduce((sum,value)=>sum+value,0)/attended.length):null;
    const completed=results.filter(item=>item.feedback_status==="Concluído").length;
    const feedbackDialog=`<dialog id="results-feedback-dialog" class="settings-dialog results-feedback-dialog"><header><div><strong id="results-feedback-title">Parecer descritivo</strong><small data-results-feedback-name></small></div><button type="button" class="icon-action" data-close-results-feedback aria-label="Fechar">${icons.close}</button></header><div class="results-feedback-copy" data-results-feedback-copy></div><div class="actions"><button type="button" class="button-secondary" data-close-results-feedback>Fechar</button></div></dialog>`;
    const rows=results.map(item=>`<tr><td>${esc(item.student_name)}</td><td>${Number(item.presences)||0}</td><td>${Number(item.absences)||0}</td><td>${item.attendance==null?"—":`${Number(item.attendance)}%`}</td><td>${esc(item.descriptive_feedback||"Aguardando registro descritivo.")}</td><td><span class="status-chip">${esc(item.feedback_status||"Pendente")}</span></td><td><button type="button" class="button-secondary results-feedback-button" data-view-feedback data-name="${esc(item.student_name)}" data-feedback="${esc(item.descriptive_feedback||"")}">Parecer</button></td></tr>`).join("");
    const summary=`<section class="results-summary"><div><strong>Modalidade: Descritivo e Frequência</strong><small>Não há resultado classificatório por notas nesta matéria.</small></div><dl><div><dt>Aulas registradas</dt><dd>${Number(results[0]?.registered_days)||0}</dd></div><div><dt>Frequência média</dt><dd>${averageAttendance==null?"—":`${averageAttendance}%`}</dd></div><div><dt>Pareceres concluídos</dt><dd>${completed}/${results.length}</dd></div></dl></section>`;
    return {content:`${summary}${results.length?table(["Participante","Presenças","Faltas","Frequência","Parecer descritivo","Status","Ações"],rows):'<p class="notice">Não há inscrições ativas para esta turma.</p>'}${feedbackDialog}`,actions};
  }
  const notesMode=mode.includes("Notas");
  if(!notesMode)return {content:`<p class="notice">Modalidade: ${esc(mode.join(" e ")||"Não definida")}. Não há relatório disponível para esta matéria.</p>`,actions};
  const numericResults=await request(`/api/v1/units/${currentUnit}/classes/${classId}/results`);
  const visible=numericResults.filter(item=>Number(item.subject)===subjectId);
  const means = visible.filter(item => item.mean != null && item.mean !== "").map(item => Number(item.mean)).filter(Number.isFinite);
  const groupMean = means.length
    ? (means.reduce((total, mean) => total + mean, 0) / means.length).toLocaleString("pt-BR", {minimumFractionDigits:2, maximumFractionDigits:2})
    : "—";
  const summary = mobileRouteScope() && visible.length
    ? `<p class="mobile-class-mean">Média da turma <strong>${groupMean}</strong></p>`
    : "";
  const rows=visible.map(item=>`<tr><td>${esc(item.student_name)}</td><td>${esc(item.subject_name)}</td><td>${item.mean??"—"}</td><td>${item.attendance==null?"—":item.attendance+"%"}</td><td>${esc(item.status)}</td></tr>`).join("");
  return {content:`${summary}${visible.length?table(["Participante","Matéria","Média","Frequência","Resultado"],rows):'<p class="notice">Não há resultados para esta seleção. Os lançamentos são feitos no diário da matéria.</p>'}`,actions};
}

async function resultsPage() {
  return lessonPlansPage("resultados");
}


const measureUnits=["Unidade","Par","Dúzia","Resma","Caixa","Pacote","Fardo","Peça","Jogo","Kit","Rolo","Folha","Metro","Centímetro","Litro","Mililitro","Quilograma","Grama","Tonelada"];

const stockTabs=[["materiais","Materiais"],["movimentos","Movimentos"],["solicitacoes","Solicitações"],["estoque","Estoque"]];
const movementHeaders = withActions => ["Data","Horário","Material","Movimento","Quantidade","Observação","Finalidade","Destinatário",...(withActions?["Ações"]:[])];

function stockVariationsEditor(values = [], hidden = false) {
  return `<div class="variation-field" data-variations-field ${hidden?"hidden":""}>${tagField("variations","Variações",values,{multiline:true,max:50})}<small>Adicione cada tamanho ou variação com Enter.</small></div>`;
}

function stockItemDialog(items) {
  const selected=items.find(item=>item.id===Number(params().get("item")));
  const variations=selected?.variations||[];
  const audience=selected?.audience||"Para alunos";
  const measures=[...new Set([...measureUnits,selected?.measure].filter(Boolean))];
  const form=`<form class="stacked-form application-quick-form stock-item-form" id="item-form" data-item="${selected?.id||""}"><div class="form-grid stock-item-fields">${input("code","Código","text",false,`readonly placeholder="Gerado automaticamente" value="${esc(selected?.code||"")}"`)}${input("name","Material","text",true,`placeholder="Ex.: Caderno 96 folhas" ${value(selected?.name)}`)}<label>Unidade de medida *<select name="measure" required>${measures.map(unit=>`<option ${selected?.measure===unit?"selected":""}>${esc(unit)}</option>`).join("")}</select></label><label>Destinação<select name="audience">${["Para alunos","Uso interno","Geral"].map(option=>`<option ${audience===option?"selected":""}>${option}</option>`).join("")}</select></label></div><label class="stock-variation-toggle"><input type="checkbox" name="hasVariations" data-variations-toggle ${variations.length?"checked":""}><span class="stock-variation-switch" aria-hidden="true"></span><span class="stock-variation-copy"><strong>Este material possui variações</strong><small>Ative para cadastrar tamanhos ou modelos disponíveis no estoque.</small></span></label>${stockVariationsEditor(variations,!variations.length)}<div class="actions stock-item-actions"><button type="button" class="button-secondary modal-cancel" data-close-item>Cancelar</button><button type="submit">${selected?"Salvar material":"Cadastrar material"}</button></div></form>`;
  return `<dialog id="item-dialog" class="settings-dialog stock-item-dialog" aria-labelledby="item-dialog-title"><header class="stock-item-heading"><div><strong id="item-dialog-title">${selected?"Editar material":"Cadastrar material"}</strong><small>${selected?esc(selected.name):"Adicione um novo item ao catálogo da unidade."}</small></div><button type="button" class="icon-action" data-close-item aria-label="Fechar">${icons.close}</button></header>${form}</dialog>`;
}

function stockMaterialsPanel(items) {
  const rows=items.map(item=>`<tr><td>${esc(item.code)}</td><td>${esc(item.name)}</td><td>${esc(item.measure)}</td><td>${esc(item.audience||"Para alunos")}</td><td>${esc((item.variations||[]).join(", ")||"—")}</td><td>${item.balance}</td><td class="row-actions"><a class="icon-action" href="#almoxarifado?tab=materiais&item=${item.id}" aria-label="Editar material ${esc(item.name)}" title="Editar">${icons.edit}</a><button type="button" class="icon-action danger" data-delete-item="${item.id}" data-name="${esc(item.name)}" data-code="${esc(item.code)}" data-balance="${esc(item.balance)}" data-measure="${esc(item.measure)}" aria-label="Excluir material ${esc(item.name)}" title="Excluir">${icons.trash}</button></td></tr>`).join("");
  const headers=["Código","Material","Unidade","Destinação","Variações","Saldo","Ações"];
  const emptyRow=`<tr>${headers.map(()=>"<td>—</td>").join("")}</tr>`;
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-open-item aria-label="Cadastrar material" title="Cadastrar material">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir materiais" title="Imprimir materiais">${icons.print}</button></div>`;
  return {content:`<div class="stock-data-table">${table(headers,rows||emptyRow)}</div>`,actions:headingActions,dialogs:stockItemDialog(items)};
}

function bindMobileMovement(form) {
  const select = form.elements.namedItem("item");
  const search = form.querySelector("[data-search-material]");
  const variation = form.querySelector("[data-variation]");
  function refreshVariations() {
    const item = window.stockItems.find(entry => String(entry.id) === select.value);
    const choices = item?.variations || [];
    variation.replaceChildren(new Option("Selecione", ""), ...choices.map(name => new Option(name, name)));
    variation.closest("label").hidden = !choices.length;
    variation.required = Boolean(choices.length);
  }
  search.oninput = () => {
    const term = normalizeName(search.value);
    for (const option of select.options) {
      option.hidden = Boolean(option.value && !normalizeName(option.text).includes(term));
    }
    if (select.selectedOptions[0]?.hidden) {
      select.value = "";
      refreshVariations();
    }
  };
  select.addEventListener("change", refreshVariations);
  refreshVariations();
}

async function saveStockMovement(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const raw = Object.fromEntries(new FormData(form));
  const editing = form.dataset.movement;
  const payload = {...raw, item:Number(raw.item), quantity:Number(raw.quantity), person:raw.person ? Number(raw.person) : null};
  const variation = form.querySelector("[data-variation]")?.value;
  // O serviço de movimentos registra saldo por material e aceita a variação na observação.
  if (variation) payload.note = [`Variação: ${variation}`, raw.note].filter(Boolean).join("\n");
  if (mobileRouteScope()) {
    const destination = raw.purpose === "Distribuição"
      ? raw.recipientType === "Pessoa" ? form.elements.person.selectedOptions[0]?.text : raw.recipientReference
      : "";
    const summary = [form.elements.namedItem("item").selectedOptions[0]?.text, variation, raw.direction,
      payload.quantity.toLocaleString("pt-BR",{maximumFractionDigits:6}),raw.purpose,destination];
    if (!await confirmActionDialog({title:"Confirmar movimentação", message:esc(summary.filter(Boolean).join(" · ")),
      confirmLabel:editing ? "Salvar" : "Registrar",primary:true})) return;
  }
  try {
    const path = `/api/v1/units/${currentUnit}/stock/movements`;
    await request(editing ? `${path}/${editing}` : path, {method:editing?"PUT":"POST",body:JSON.stringify(payload)});
    saved(form);
    $("#stock-movement-dialog")?.close();
    toast(editing?"Movimentação atualizada.":"Movimento registrado.");
    await render();
  } catch(error) { reportError(error); }
}

function stockMovementDialog(items,people) {
  const search = mobileRouteScope() ? '<label>Buscar material<input type="search" data-search-material placeholder="Nome ou código"></label>' : "";
  const variation = mobileRouteScope() ? '<label hidden>Variação *<select data-variation></select><small>Registrada na observação. O saldo é do material.</small></label>' : "";
  const movementForm=`<form class="stock-movement-form" id="movement-form"><div class="stock-movement-fields">${search}<div class="stock-movement-material"><label>Material<select name="item" required>${options(items.map(item=>({...item,name:`${item.name} (${item.measure})${mobileRouteScope() && item.code ? " · "+item.code : ""}`})))}</select></label><button type="button" id="inline-item">Cadastrar material</button></div>${variation}<label>Movimento<select name="direction"><option>Entrada</option><option>Saída</option></select></label>${input("quantity","Quantidade","number",true,'min="0.001" step="0.001" placeholder="0"')}<label>Finalidade<select name="purpose"><option>Movimento</option><option>Consumo interno</option><option>Ajuste</option><option>Distribuição</option></select></label><span id="movement-measure" hidden></span></div><fieldset id="distribution-fields" hidden><legend>Destinatário da entrega</legend><label>Tipo<select name="recipientType"><option>Pessoa</option><option>Família</option><option>Grupo</option><option>Evento</option><option>Outro</option></select></label><label id="distribution-person">Pessoa<select name="person">${personOptions(people)}</select></label><label id="distribution-reference">Identificação da família, grupo ou evento<input name="recipientReference"></label></fieldset><label class="stock-movement-note">Finalidade ou observação<input name="note" placeholder="Ex.: Reposição de estoque ou número da solicitação"></label><div class="actions stock-movement-actions"><button type="button" class="button-secondary modal-cancel" data-close-stock-movement>Cancelar</button><button type="submit">Registrar movimento</button></div></form>`;
  return `<dialog id="stock-movement-dialog" class="stock-movement-dialog" aria-labelledby="stock-movement-title"><header class="stock-movement-heading"><div><strong id="stock-movement-title">Registrar movimentação</strong><small>Entrada, saída, consumo interno ou distribuição.</small></div><button type="button" class="icon-action" data-close-stock-movement aria-label="Fechar">${icons.close}</button></header>${movementForm}</dialog>`;
}

function stockMovementsPanel(movements,items,people) {
  const headers=movementHeaders(true);
  const rows=stockMovementRows(movements,items,people,true);
  const emptyRow=`<tr>${headers.map(()=>"<td>—</td>").join("")}</tr>`;
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-open-stock-movement aria-label="Registrar movimentação" title="Registrar movimentação">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir movimentos" title="Imprimir movimentos">${icons.print}</button></div>`;
  return {content:`<div class="stock-data-table">${table(headers,rows||emptyRow)}</div>`,actions:headingActions,dialogs:stockMovementDialog(items,people)};
}

function stockOverviewPanel(movements,items,people,uniforms) {
  const requestCount=item=>uniforms.filter(entry=>entry.stockItem===item.id).reduce((sum,entry)=>sum+(Number(entry.quantity)||1),0);
  const ranked=[...items].sort((a,b)=>(requestCount(b)-requestCount(a))||(b.balance-a.balance));
  const pool=ranked.slice(0,Math.min(8,ranked.length));
  const offset=pool.length?Math.floor(Date.now()/3600000)%pool.length:0;
  const topItems=(pool.length?[...pool.slice(offset),...pool.slice(0,offset)]:[]).slice(0,4);
  const mobile = mobileRouteScope();
  const cards=(mobile ? ranked : topItems).map(item => {
    const minimum = Number(item.minimum);
    const alert = Number(item.balance) <= 0 ? "Sem saldo" : minimum > 0 && item.balance <= minimum ? "Estoque baixo" : "";
    const detail = mobile ? `
      ${item.variations?.length ? `<small>Variações · ${esc(item.variations.join(", "))}</small>` : ""}
      ${minimum > 0 ? `<small>Mínimo · ${minimum.toLocaleString("pt-BR")}</small>` : ""}
      ${alert ? `<span class="stock-notice">${alert}</span>` : ""}` : "";
    return `<article class="metric"><span>${esc(item.name)}</span><strong>${esc(new Intl.NumberFormat("pt-BR",{maximumFractionDigits:6}).format(item.balance))}</strong><small>${esc(item.measure)}</small>${detail}</article>`;
  }).join("");
  const headers=movementHeaders(false);
  const rows=stockMovementRows(filterStockMovements(movements,params().get("from")||"",params().get("to")||"",""),items,people,false);
  const emptyRow=`<tr>${headers.map(()=>"<td>—</td>").join("")}</tr>`;
  const headingActions=`<div class="actions page-heading-actions stock-heading-actions" data-heading-actions><form class="filter-panel stock-live-filter" id="stock-heading-filter" data-secondary-action><label><input type="date" name="from" aria-label="Desde" value="${esc(params().get("from")||"")}"><span>Desde</span></label><label><input type="date" name="to" aria-label="Até" value="${esc(params().get("to")||"")}"><span>Até</span></label></form><button type="button" class="icon-action" data-open-item aria-label="Cadastrar material" title="Cadastrar material">${icons.plus}</button><button type="button" class="icon-action" data-print-report aria-label="Imprimir estoque" title="Imprimir estoque">${icons.print}</button></div>`;
  return {content:`${cards?`<section class="overview stock-summary">${cards}</section>`:""}<div class="stock-data-table">${table(headers,rows||emptyRow)}</div>`,actions:headingActions,dialogs:stockItemDialog(items)};
}

function localIsoDate(date=new Date()) {
  const pad=number=>String(number).padStart(2,"0");
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
}

function filterStockMovements(movements, from, to, direction) {
  const upper=to||localIsoDate();
  return movements.filter(move => {
    const date = String(move.createdAt||"").slice(0, 10);
    return (!from || date >= from) && (!upper || date <= upper) && (!direction || (move.delta > 0 ? "Entrada" : "Saída") === direction);
  });
}

function stockMovementRows(movements, items, people, withActions=false) {
  const headers = movementHeaders(withActions);
  const rows = movements.map(move => {
    const date=new Date(move.createdAt);
    const day=Number.isNaN(date.getTime())?String(move.createdAt||"").slice(0,10):date.toLocaleDateString("pt-BR");
    const time=Number.isNaN(date.getTime())?"—":date.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
    const name=move.itemName||"Material";
    const moveType=move.delta>0?"Entrada":"Saída";const quantity=Math.abs(move.delta);const measure=items.find(item=>item.id===move.item)?.measure||"";
    const actions=withActions?`<td class="row-actions"><button type="button" class="icon-action" data-edit-movement="${move.id}" aria-label="Editar movimento de ${esc(name)}" title="Editar movimento">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-movement="${move.id}" data-name="${esc(name)}" data-direction="${moveType}" data-quantity="${quantity}" data-measure="${esc(measure)}" aria-label="Excluir movimento de ${esc(name)}" title="Excluir movimento">${icons.trash}</button></td>`:"";
    return `<tr><td>${esc(day)}</td><td>${esc(time)}</td><td>${esc(name)}</td><td>${moveType}</td><td>${quantity} ${esc(measure)}</td><td>${esc(move.note||"—")}</td><td>${esc(move.purpose||"Movimento")}</td><td>${esc(move.person?personLabel(people.find(person=>person.id===move.person)||{id:move.person,name:"Pessoa"}):move.recipientReference||"—")}</td>${actions}</tr>`;
  }).join("");
  if (!rows && mobileRouteScope()) {
    return `<tr><td class="empty-state" colspan="${headers.length}">${mobileEmptyState("Nenhuma movimentação encontrada.", withActions ? "Use o botão + para registrar um movimento." : "Confira o período ou abra a aba Movimentos.")}</td></tr>`;
  }
  return rows || `<tr>${headers.map(() => "<td>—</td>").join("")}</tr>`;
}

async function stockPage(forcedTab) {
  const allowed=stockTabs.map(([key])=>key);
  const requested=forcedTab||params().get("tab")||"estoque";
  const tab=allowed.includes(requested)?requested:"estoque";
  const [items,movements,people,uniforms]=await Promise.all([request(`/api/v1/units/${currentUnit}/stock/items`),request(`/api/v1/units/${currentUnit}/stock/movements`),request(`/api/v1/units/${currentUnit}/people`),request(`/api/v1/units/${currentUnit}/uniforms`).catch(()=>[])]);
  window.stockMovements=movements;
  window.stockItems=items;
  window.stockPeople=people;
  let panel;
  if(tab==="materiais")panel=stockMaterialsPanel(items);
  else if(tab==="movimentos")panel=stockMovementsPanel(movements,items,people);
  else if(tab==="solicitacoes")panel=await uniformsPanel(Boolean(mobileRouteScope()));
  else panel=stockOverviewPanel(movements,items,people,uniforms);
  const titles=Object.fromEntries(stockTabs);
  const href=key=>{const query=new URLSearchParams();query.set("tab",key);for(const name of ["from","to","direction"]){const value=params().get(name);if(value)query.set(name,value);}return routePath("almoxarifado",query);};
  const tabs=moduleTabs(stockTabs.map(([key,label])=>({key,label,href:href(key)})),tab,"Seções do estoque");
  return pageTitle(titles[tab],panel.actions)+tabs+panel.content+(panel.dialogs||"");
}

async function profilePage() {
  const sessions=await request("/api/v1/auth/me/sessions",{cache:false}).then(value=>Array.isArray(value)?value:null).catch(()=>null);
  const deviceLabel=agent=>{
    const platform=/Android/i.test(agent)?"Android":/iPhone/i.test(agent)?"iPhone":/iPad/i.test(agent)?"iPad":/Windows/i.test(agent)?"Windows":/Macintosh/i.test(agent)?"Mac":/Linux/i.test(agent)?"Linux":"Dispositivo";
    const browser=/Edg/i.test(agent)?"Edge":/Firefox|FxiOS/i.test(agent)?"Firefox":/Chrome|CriOS/i.test(agent)?"Chrome":/Safari/i.test(agent)?"Safari":"";
    return [browser,platform].filter(Boolean).join(" · ");
  };
  const photo = auth?.hasPhoto ? `<span class="avatar avatar-large"><img src="${esc(myPhotoUrl(Date.now()))}" alt=""></span>` : `<span class="avatar avatar-large" aria-hidden="true">${esc(initials(auth?.name))}</span>`;
  const removePhoto=auth?.hasPhoto?`<button type="button" class="icon-action danger" id="remove-profile-photo" aria-label="Remover foto do perfil" title="Remover foto do perfil">${icons.trash}</button>`:"";
  const roles=[...new Set((auth?.profiles||[]).map(item=>item.name).filter(Boolean))];
  const classes=auth?.classes||[];
  const classCopy=classes.length?classes.map(item=>`${item.name} · ${item.unitName}`).join(", "):"sem turmas vinculadas";
  return pageTitle("Meu perfil")+`<section class="my-profile">
    <header class="my-profile-identity"><div class="my-profile-avatar-wrap"><button type="button" class="my-profile-avatar-button" id="profile-photo-trigger" aria-label="Alterar foto do perfil" title="Alterar foto do perfil">${photo}<span class="my-profile-avatar-edit" aria-hidden="true">${icons.edit}</span></button><input type="file" id="profile-photo-input" accept="image/png,image/jpeg,image/webp" aria-label="Selecionar foto do perfil" hidden>${removePhoto}</div><div><h2>${esc(auth?.name||"Usuário")}</h2><p>${esc(auth?.email||"")}</p></div></header>
    <section class="my-profile-section"><h2>Acesso à plataforma</h2><p><strong>${esc(roles.join(", ")||"Usuário")}</strong> · ${esc(classCopy)}</p></section>
    <div class="my-profile-edit-grid">
      <section class="my-profile-section"><h2>Suas informações</h2><p class="my-profile-section-note">Mantenha seus dados de contato atualizados.</p><form class="my-profile-form" id="profile-form"><label>Nome completo *<input name="name" required value="${esc(auth?.name||"")}" maxlength="120"></label><label>Telefone<input name="phone" type="tel" value="${esc(auth?.phone||"")}" maxlength="30" autocomplete="tel"></label><label>Data de nascimento<input name="birth" type="date" value="${esc(auth?.birth||"")}" autocomplete="bday"></label><label>E-mail<input value="${esc(auth?.email||"")}" disabled></label><small class="my-profile-field-note">O e-mail é gerenciado pela autenticação.</small><small id="profile-save-status" role="status"></small></form></section>
    </div>
    ${mobileProfileOptions()}
    <section class="my-profile-section profile-sessions">
      <h2>Sessões ativas</h2>
      ${sessions===null?'<p>Não foi possível consultar as sessões. Atualize a página para tentar novamente.</p>':!sessions.length?'<p>Nenhuma sessão registrada.</p>':`<ul>${sessions.map(session=>`<li><div><strong>${esc(deviceLabel(session.userAgent||""))}</strong><small>${session.current?"Este dispositivo":`Última renovação em ${esc(formatDateTime(session.lastSeenAt||session.createdAt))}`}</small></div><button type="button" class="icon-action" data-end-profile-session="${esc(session.id)}" data-session-current="${session.current}" aria-label="Encerrar sessão de ${esc(deviceLabel(session.userAgent||""))}" title="Encerrar sessão">${icons.close}</button></li>`).join("")}</ul>`}
    </section>
    ${mobileRouteScope() && appVersion ? `<footer class="mobile-profile-version">Versão ${esc(appVersion)}</footer>` : ""}
  </section>`;
}

const localDateTime = value => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16);
  const pad = number => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const galleryMediaUrl = item => item.hasFile ? `${apiBase}/api/v1/units/${currentUnit}/gallery/${item.id}/file` : item.url;

function mobileLessonsAgenda(portal, date) {
  if (portal?.kind !== "TEACHER") return "";
  const canReadDiary = canShowRoute("diario", mobileRouteScope());
  const cards = (portal.agenda || []).filter(lesson => lesson.date === date).map(lesson => {
    const status = planStatusLabels[lesson.planStatus] || (lesson.planId ? "Com plano" : "Sem plano");
    const time = [lesson.startsAt, lesson.endsAt].filter(Boolean).map(value => value.slice(0,5)).join(" – ");
    const context = [lesson.className, lesson.subjectName].filter(Boolean).join(" · ");
    const linked = (portal.subjects || []).some(subject => subject.id === lesson.subjectId && subject.schoolClass === lesson.classId);
    const query = new URLSearchParams({class:lesson.classId, subject:lesson.subjectId, date});
    const link = canReadDiary && linked && lesson.status !== "CANCELADA"
      ? `<a href="#diario?${esc(query.toString())}">Abrir diário</a>` : "";
    return `<article class="mobile-lesson-card"><strong>${esc(time)}</strong>
      <span>${esc(context)}</span><small>${esc(lesson.status === "CANCELADA" ? "Aula cancelada" : status)}</small>${link}</article>`;
  }).join("");
  return `<section class="mobile-lessons"><h2>Minhas aulas · ${esc(formatDate(date))}</h2>
    ${cards || mobileEmptyState("Nenhuma aula agendada para esta data.", "Selecione outra data para consultar a agenda.")}</section><h2>Planejamentos</h2>`;
}

async function lessonPlansPanel() {
  const teacherFromSubject = mobileRouteScope()?.has("aulas") && !hasPermission("people.read");
  const showAgenda = mobileRouteScope()?.has("aulas") && (params().get("tab") || "plans") === "plans" && currentRouteKey() === "aulas";
  const [plans, allClasses, people, allSubjects, materialList, portal] = await Promise.all([
    request(`/api/v1/units/${currentUnit}/lesson-plans`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/classes`).catch(()=>[]),
    teacherFromSubject ? [] : request(`/api/v1/units/${currentUnit}/people`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/subjects`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/lesson-materials`).catch(()=>[]),
    showAgenda || teacherFromSubject ? request(`/api/v1/units/${currentUnit}/portal`) : null
  ]);
  const assigned = teacherFromSubject && portal?.kind === "TEACHER"
    ? new Set((portal.subjects || []).map(subject=>subject.id)) : null;
  const subjectList = assigned ? allSubjects.filter(subject=>assigned.has(subject.id)) : allSubjects;
  const classes = assigned ? allClasses.filter(group=>subjectList.some(subject=>subject.schoolClass===group.id)) : allClasses;
  const selected = plans.find(item => String(item.id) === params().get("plan"));
  const dateFilter = params().get("date") || "";
  const visiblePlans = dateFilter ? plans.filter(item => item.scheduledOn === dateFilter) : plans;
  window.lessonPlans = plans;
  const attachments = selected ? await request(`/api/v1/units/${currentUnit}/lesson-plans/${selected.id}/attachments`).catch(()=>[]) : [];
  const versionList = selected ? await request(`/api/v1/units/${currentUnit}/lesson-plans/${selected.id}/versions`).catch(()=>[]) : [];
  const reviewList = selected ? await request(`/api/v1/units/${currentUnit}/lesson-plans/${selected.id}/reviews`).catch(()=>[]) : [];
  const canManage = hasPermission("lessons.manage");
  const classOptions = options(classes, selected?.classId, "Selecione a turma");
  // O perfil de professor pode consultar a matéria sem consultar o cadastro de pessoas.
  const teacherOptions = teacherFromSubject
    ? '<option value="">Selecione a matéria primeiro</option>'
    : options(people.filter(item => ["Professor", "Voluntário", "Outro"].includes(item.category)).map(item => ({id:item.id, name:`${item.name} — ${item.category}`})), selected?.teacherId, "Selecione o educador");
  const subjectOptions = `<option value="">Selecione a matéria</option>`+subjectList.map(item=>`<option value="${item.id}" data-class="${item.schoolClass}" ${teacherFromSubject ? `data-teacher="${esc(item.teacher || "")}" data-teacher-name="${esc(item.teacherName || "")}"` : ""} ${Number(selected?.subjectId)===item.id?"selected":""}>${esc(`${item.className || classes.find(group => Number(group.id) === Number(item.schoolClass))?.name || "Sem turma"} — ${item.name}`)}</option>`).join("");
  const parentOptions = options(plans.filter(item=>item.id!==selected?.id).map(item=>({id:item.id,name:`${planLevelLabels[item.level]||item.level} — ${item.title}`})), selected?.parentId, "Sem planejamento superior");
  const rows = visiblePlans.map(item => `<tr><td>${esc(item.title)}</td><td>${esc(planLevelLabels[item.level]||item.level||"Aula")}</td><td>${esc(item.className||"—")}</td><td>${esc(item.section||"—")}</td><td>${esc(item.subjectName||"—")}</td><td>${esc(item.teacherName||"—")}</td><td>${item.scheduledOn?esc(formatDate(item.scheduledOn)):"—"}</td><td>${item.referenceStart||item.referenceEnd?`${item.referenceStart?esc(formatDate(item.referenceStart)):"—"} – ${item.referenceEnd?esc(formatDate(item.referenceEnd)):"—"}`:"—"}</td><td>${esc(planStatusLabels[item.status]||item.status)}</td><td>v${item.currentVersion||1}${item.approvedVersion?` · aprovada v${item.approvedVersion}`:""}</td><td class="plan-objective" title="${esc(item.objective||"")}">${esc(item.objective||"—")}</td><td class="row-actions"><button type="button" class="icon-action" data-print-plan="${item.id}" aria-label="Imprimir planejamento ${esc(item.title)}" title="Imprimir">${icons.print}</button><button type="button" class="icon-action" data-edit-plan="${item.id}" aria-label="Editar planejamento ${esc(item.title)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action" data-reuse-plan="${item.id}" aria-label="Reutilizar planejamento ${esc(item.title)}" title="Reutilizar">${icons.swap}</button>${canManage?`<button type="button" class="icon-action danger" data-delete-plan="${item.id}" aria-label="Excluir planejamento ${esc(item.title)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
  const attachmentRows = attachments.map(item=>`<tr><td>${esc(item.fileName)}</td><td>${Math.max(1,Math.round(item.sizeBytes/1024))} KB</td><td class="row-actions"><a class="icon-action" href="${apiBase}/api/v1/units/${currentUnit}/lesson-plans/${selected.id}/attachments/${item.id}/download" aria-label="Baixar ${esc(item.fileName)}" title="Baixar">${icons.download||icons.open}</a>${canManage?`<button type="button" class="icon-action danger" data-delete-plan-attachment="${item.id}" data-plan="${selected.id}" data-name="${esc(item.fileName)}" aria-label="Excluir ${esc(item.fileName)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
  const attachmentBlock = `<section class="dashboard-block lesson-attachments">
    <div class="lesson-attachments-head"><h2>Arquivos do planejamento</h2><span class="attachment-counter" data-attachment-counter>${attachments.length}/5</span></div>
    ${canManage ? fileField("attachments","Anexar arquivos",{required:false,multiple:true,accept:".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt",help:"Até 5 arquivos de 50 MB cada."}) : ""}
    ${attachments.length?table(["Arquivo","Tamanho","Ações"],attachmentRows):'<p class="notice">Nenhum arquivo anexado.</p>'}
  </section>`;
  const form = canManage ? `<form class="lesson-plan-editor-form" id="lesson-plan-form" data-plan="${selected?.id||""}" data-attachments="${attachments.length}">
    <section class="lesson-plan-editor-card" data-lesson-identity><header><strong>Identificação e vínculo</strong><small>Defina o nível, a turma, a matéria e o período de referência.</small></header>${input("title","Título do planejamento","text",false,value(selected?.title))}<div class="form-grid"><label>Nível *<select name="level" required>${Object.entries(planLevelLabels).map(([key,label])=>`<option value="${key}" ${selected?.level===key?"selected":""}>${label}</option>`).join("")}</select></label><label>Planejamento superior<select name="parentId">${parentOptions}</select></label><label>Turma *<select name="classId" required>${classOptions}</select></label><label>Matéria *<select name="subjectId" required>${subjectOptions}</select></label><label>Educador *<select name="teacherId" ${teacherFromSubject ? "data-from-subject" : ""} required>${teacherOptions}</select></label><label>Data da aula *<input name="scheduledOn" type="date" required value="${esc(selected?.scheduledOn||"")}"></label><label>Início da referência<input name="referenceStart" type="date" value="${esc(selected?.referenceStart||selected?.startsOn||"")}"></label><label>Fim da referência<input name="referenceEnd" type="date" value="${esc(selected?.referenceEnd||selected?.endsOn||"")}"></label></div></section>
    <section class="lesson-plan-editor-card" data-lesson-pedagogy><header><strong>Estrutura pedagógica</strong><small>Descreva o objetivo central e adicione itens pressionando Enter.</small></header>${textarea("objective","Objetivo da aula",selected?.objective||"",true)}${tagField("bnccSkills","Habilidades",selected?.bnccSkills||[],{required:true,max:15})}${tagField("methodology","Metodologia",selected?.methodology||"",{multiline:true,required:true,max:5})}${tagField("activities","Atividades",selected?.activities||"",{multiline:true,required:true,max:10})}${resourceField(materialList,(selected?.materialIds||[]).map(Number))}${textarea("notes","Observações sobre o recurso",selected?.notes||"",true,"field-full")}</section>
    ${["warmup","creation","sharing","resources","referencesText","provocation","evaluation"].map(name=>`<input type="hidden" name="${name}" value="${esc(selected?.[name]||"")}">`).join("")}${attachmentBlock}<div class="actions lesson-plan-editor-actions">${selected?"":'<button type="button" class="button-secondary modal-cancel mobile-step-cancel">Cancelar</button>'}<button type="submit">${selected?"Salvar alterações":"Criar planejamento"}</button></div>
  </form>` : "";
  const dialog = "";
  const versionBlock = selected && Array.isArray(versionList) && versionList.length ? `<section class="dashboard-block"><h2>Versões</h2>${table(["Versão","Situação","Criada em"],versionList.map(item=>`<tr><td>v${item.version}</td><td>${esc(planStatusLabels[item.status]||item.status)}</td><td>${item.createdAt?esc(formatDateTime(item.createdAt)):"—"}</td></tr>`).join(""))}</section>` : "";
  const reviewBlock = selected && Array.isArray(reviewList) && reviewList.length ? `<section class="dashboard-block"><h2>Histórico de revisão</h2>${table(["Ação","Comentário","Quando"],reviewList.map(item=>`<tr><td>${esc(item.action)}</td><td>${esc(item.comment||"—")}</td><td>${item.createdAt?esc(formatDateTime(item.createdAt)):"—"}</td></tr>`).join(""))}</section>` : "";
  const editor = canManage&&form&&(params().get("plan")||params().get("new")==="1")?`<nav class="lesson-plan-breadcrumb" aria-label="Navegação"><a href="#aulas">Pedagógico</a><span>/</span><a href="#aulas">Planejamento de aulas</a><span>/</span><span>${selected?"Editar planejamento":"Novo planejamento"}</span></nav>${form}${versionBlock}${reviewBlock}`:"";
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><form class="heading-year-filter filter-panel" id="lesson-plan-date-filter" data-secondary-action><input type="date" name="date" aria-label="Data da aula" value="${esc(dateFilter)}"></form>${canManage?`<button type="button" class="icon-action" data-open-lesson-plan aria-label="Lançar planejamento de aula" title="Lançar planejamento">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir planejamentos" title="Imprimir">${icons.print}</button></div>`;
  const emptyContent = mobileRouteScope()
    ? mobileEmptyState("Nenhum registro encontrado.",dateFilter?"Escolha outra data.":"Confira a programação com a coordenação.")
    : `<strong>Nenhum registro encontrado</strong><div class="lesson-plan-empty-details"><p>${dateFilter ? "Ajuste o filtro de data para ver outros planejamentos." : "Ainda não há planejamentos para esta unidade."}</p></div>`;
  const planTable = table(["Título","Nível","Turma","Classe","Matéria","Educador","Data","Referência","Situação","Versão","Objetivo","Ações"],rows,{emptyContent});
  const agenda = mobileLessonsAgenda(portal, dateFilter || localIsoDate());
  return {content:`${agenda}${canManage?"":attachmentBlock}${versionBlock}${reviewBlock}${planTable}`,actions:headingActions,dialog,editor:selected||params().get("new")==="1"?editor:""};
}

async function lessonPlansPage(forcedTab) {
  const planPanel=await lessonPlansPanel();
  const allowed=["plans","revisao","diario","registros","resultados"];
  const scope=mobileRouteScope();
  const visibleTabs=scope
    ? allowed.filter(key=>canShowRoute(lessonTabRoutes[key],scope))
    : ["plans","revisao","diario","resultados"];
  const requested=forcedTab||params().get("tab")||"plans";
  const tab=allowed.includes(requested)?requested:"plans";
  let panel=planPanel;
  if(tab==="revisao")panel=hasPermission("lessons.review")?await reviewQueuePanel():{content:'<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p>',actions:""};
  else if(tab==="diario")panel=hasPermission("grades.read")?await diaryPage({embedded:true}):{content:'<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p>',actions:""};
  else if(tab==="registros")panel=hasPermission("records.read")?await lessonRecordsPanel():{content:'<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p>',actions:""};
  else if(tab==="resultados")panel=hasPermission("grades.read")?await resultsPanel():{content:'<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p>',actions:""};
  const titles={plans:"Planejamento de aulas",revisao:"Revisão pedagógica",diario:"Diário de classe",registros:"Diário realizado",resultados:"Resultados"};
  const shortTitle={plans:"Planejamento",revisao:"Revisão",diario:"Diário",registros:"Registros",resultados:"Resultados"}[tab]||"";
  const href=key=>{
    const query=new URLSearchParams();
    if(!scope)query.set("tab",key);
    for(const name of ["date","class","subject"]){const value=params().get(name);if(value)query.set(name,value);}
    const route=scope ? lessonTabRoutes[key] : "aulas";
    return `#${route}${query.size ? `?${query}` : ""}`;
  };
  const tabs=moduleTabs(visibleTabs.map(key=>({key,label:titles[key],href:href(key)})),tab,"Seções de planejamento");
  const editor=tab==="plans"&&panel.editor?`<dialog id="lesson-plan-dialog" class="settings-dialog" aria-labelledby="lesson-plan-title"><header class="enrollment-action-head"><strong id="lesson-plan-title">${params().get("plan")?"Editar planejamento":"Novo planejamento"}</strong><button type="button" class="icon-action" data-close-lesson-plan title="Fechar" aria-label="Fechar">${icons.close}</button></header>${panel.editor}</dialog>`:"";
  return pageTitle(titles[tab],panel.actions,shortTitle)+`${tabs}${panel.content}${editor}${planPanel.dialog||""}${tab!=="plans"&&panel.dialog?panel.dialog:""}`;
}

async function eventsPanel() {
  const events = await request(`/api/v1/units/${currentUnit}/events`);
  const selected = events.find(item => String(item.id) === params().get("event"));
  const canManage = hasPermission("events.manage");
  const canOpenGallery = hasPermission("gallery.read") && allowsMobileRoute("galeria", mobileRouteScope());
  const statuses = [["PLANEJADO","Planejado"],["EM_ANDAMENTO","Em andamento"],["CONCLUIDO","Concluído"],["CANCELADO","Cancelado"]];
  const mobile = mobileRouteScope();
  const eventTitle = item => mobile ? `<details class="mobile-event-details">
    <summary>${esc(item.title)}</summary>
    <p>${esc(item.description || "Sem descrição.")}</p>
    ${item.endsAt ? `<p>Término · ${esc(formatDateTime(item.endsAt))}</p>` : ""}
  </details>` : esc(item.title);
  const eventStatus = item => {
    if (!mobile) return item.status;
    if (item.status === "CONCLUIDO") return "Realizado";
    if (item.status === "PLANEJADO" && new Date(item.startsAt).getTime() > Date.now()) return "Próximo";
    return statuses.find(([code]) => code === item.status)?.[1] || item.status;
  };
  window.events=events;
  const rows = events.map(item => `<tr><td>${eventTitle(item)}</td><td>${item.startsAt?esc(formatDateTime(item.startsAt)):"—"}</td><td>${esc(item.location||"—")}</td><td>${esc(eventStatus(item))}</td><td>${esc(item.checklist||"—")}</td><td class="row-actions">${canOpenGallery?`<a class="icon-action" href="#galeria?eventId=${item.id}" aria-label="Galeria do evento ${esc(item.title)}" title="Galeria">${icons.gallery}</a>`:""}${canManage?`<button type="button" class="icon-action" data-edit-event="${item.id}" aria-label="Editar evento ${esc(item.title)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-event="${item.id}" data-name="${esc(item.title)}" aria-label="Excluir evento ${esc(item.title)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
  const form = canManage ? `<form class="stacked-form application-quick-form event-form" id="event-form" data-event="${selected?.id||""}"><section class="event-form-section"><div class="event-form-section-heading"><strong>Informações do evento</strong></div><div class="form-grid event-form-grid event-info-grid">${input("title","Nome do evento","text",true,value(selected?.title))}${textarea("description","Descrição",selected?.description||"")}</div></section><section class="event-form-section"><div class="event-form-section-heading"><strong>Data e local</strong></div><div class="form-grid event-form-grid event-time-grid"><label>Início<input type="datetime-local" name="startsAt" value="${esc(localDateTime(selected?.startsAt))}"></label><label>Fim<input type="datetime-local" name="endsAt" value="${esc(localDateTime(selected?.endsAt))}"></label><label>Local<input name="location" value="${esc(selected?.location||"")}"></label><label>Situação<select name="status">${statuses.map(([status,label])=>`<option value="${status}" ${selected?.status===status?"selected":""}>${label}</option>`).join("")}</select></label></div></section><section class="event-form-section"><div class="event-form-section-heading"><strong>Checklist</strong><small>Inclua um item por linha.</small><small class="event-checklist-count" aria-live="polite">${(selected?.checklist||"").split("\n").filter(item=>item.trim()).length} ${((selected?.checklist||"").split("\n").filter(item=>item.trim()).length)===1?"item":"itens"}</small></div><label class="event-checklist-label">Itens do evento<textarea name="checklist" rows="2" placeholder="Um item por linha">${esc(selected?.checklist||"")}</textarea></label></section><div class="actions event-form-actions"><button type="button" class="button-secondary modal-cancel" data-close-event>Cancelar</button><button type="submit">${selected?"Salvar evento":"Criar evento"}</button></div></form>` : "";
  const dialog = canManage ? `<dialog id="event-dialog" class="settings-dialog event-dialog" aria-labelledby="event-dialog-title"><header class="event-dialog-heading"><div><strong id="event-dialog-title">${selected?"Editar evento":"Criar evento"}</strong><small id="event-dialog-description">${selected?"Atualize as informações do evento.":"Registre a data, o local e os detalhes da atividade."}</small></div><button type="button" class="icon-action" data-close-event aria-label="Fechar">${icons.close}</button></header>${form}</dialog>` : "";
  return {content:table(["Evento","Início","Local","Situação","Checklist","Ações"],rows),actions:`<div class="actions page-heading-actions" data-heading-actions>${canManage?`<button type="button" class="icon-action" data-open-event aria-label="Criar evento" title="Criar evento">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir eventos" title="Imprimir eventos">${icons.print}</button></div>`,dialog};
}

function openGalleryViewer(button) {
  const buttons = [...button.closest(".gallery-group").querySelectorAll("[data-view-media]")];
  const items = buttons.map(control => window.galleryItems.find(item => String(item.id) === control.dataset.viewMedia));
  const dialog = document.createElement("dialog");
  dialog.id = "media-viewer";
  dialog.setAttribute("aria-label", "Visualizador de mídia");
  dialog.innerHTML = `<header><span aria-live="polite"></span><button type="button" autofocus>Fechar</button></header>
    <div class="media-stage"></div><footer><button type="button">Anterior</button><button type="button">Próxima</button></footer>`;
  const stage = dialog.querySelector(".media-stage");
  const [close, previous, next] = dialog.querySelectorAll("button");
  let index = buttons.indexOf(button);
  function show(position) {
    index = (position + items.length) % items.length;
    const item = items[index];
    const url = esc(galleryMediaUrl(item));
    dialog.querySelector("span").textContent = `${index+1} de ${items.length} · ${item.title}`;
    stage.innerHTML = item.mediaType !== "VIDEO"
      ? `<img src="${url}" alt="${esc(item.title)}">`
      : item.hasFile || /\.(mp4|webm|mov)([?#]|$)/i.test(item.url)
        ? `<video controls playsinline src="${url}"></video>`
        : `<a href="${url}" target="_blank" rel="noopener">Assistir vídeo em outra aba</a>`;
  }
  close.onclick = () => dialog.close();
  previous.onclick = () => show(index-1);
  next.onclick = () => show(index+1);
  // Após um deslize rápido, o navegador pode suprimir o clique sintético seguinte.
  for (const control of [close, previous, next]) {
    control.addEventListener("touchend", event => {
      if (!event.cancelable || event.touches.length || event.changedTouches.length !== 1) return;
      const {clientX, clientY} = event.changedTouches[0];
      if (!control.contains(document.elementFromPoint(clientX, clientY))) return;
      event.preventDefault();
      control.click();
    }, {passive:false});
  }
  dialog.querySelector("footer").hidden = items.length < 2;
  dialog.onkeydown = event => {
    if (event.target.tagName === "VIDEO" || items.length < 2) return;
    if (event.key === "ArrowLeft") previous.click();
    if (event.key === "ArrowRight") next.click();
  };
  let start;
  stage.ontouchstart = event => { start = event.touches.length === 1 ? event.touches[0] : null; };
  stage.ontouchcancel = () => { start = null; };
  stage.ontouchend = event => {
    if (!start || items.length < 2) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    if (Math.abs(dx) > Math.max(44, Math.abs(end.clientY - start.clientY))) {
      if (event.cancelable) event.preventDefault();
      show(index + (dx < 0 ? 1 : -1));
    }
    start = null;
  };
  dialog.onclose = () => dialog.remove();
  $("#app").append(dialog);
  show(index);
  dialog.showModal();
}

async function galleryPanel() {
  const eventId = Number(params().get("eventId")) || null;
  const [items, events] = await Promise.all([
    request(`/api/v1/units/${currentUnit}/gallery${eventId?`?eventId=${eventId}`:""}`),
    request(`/api/v1/units/${currentUnit}/events`).catch(()=>[])
  ]);
  window.galleryItems = items;
  const canManage = hasPermission("gallery.manage");
  const renderCard = item => {
    const media = item.mediaType === "VIDEO"
      ? (item.hasFile ? `<video controls preload="metadata" src="${esc(galleryMediaUrl(item))}"></video>` : `<a class="video-link" href="${esc(item.url)}" target="_blank" rel="noopener">Assistir vídeo</a>`)
      : `<img src="${esc(galleryMediaUrl(item))}" alt="${esc(item.title)}" loading="lazy">`;
    const thumbnail = mobileRouteScope()
      ? `<button type="button" class="media-thumb" data-view-media="${item.id}" aria-label="Abrir ${esc(item.title)}">${item.mediaType === "VIDEO"
        ? `${item.hasFile ? `<video muted playsinline preload="metadata" src="${esc(galleryMediaUrl(item))}"></video>` : icons.gallery}<span>▶ Vídeo</span>`
        : media}</button>` : media;
    return `<article class="gallery-card">${thumbnail}<div class="gallery-card-content"><strong>${esc(item.title)}</strong><small>${item.eventDate?esc(formatDate(item.eventDate)):"—"}${item.eventTitle?` · ${esc(item.eventTitle)}`:""}</small>${item.description?`<p>${esc(item.description)}</p>`:""}${canManage?`<div class="gallery-card-actions"><button type="button" class="icon-action" data-edit-gallery="${item.id}" aria-label="Editar mídia ${esc(item.title)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-gallery="${item.id}" aria-label="Remover mídia ${esc(item.title)}" title="Remover">${icons.trash}</button></div>`:""}</div></article>`;
  };
  const groups=[...items.reduce((map,item)=>{const key=item.eventId ?? item.eventTitle ?? "Sem evento";if(!map.has(key))map.set(key,[]);map.get(key).push(item);return map;},new Map())].map(([,group])=>`<section class="gallery-group"><h2>${esc(group[0].eventTitle || "Sem evento")}</h2><div class="gallery-grid">${group.map(renderCard).join("")}</div></section>`).join("");
  const filterForm=`<form class="filter-panel heading-filters" id="gallery-event-filter-form"><label>Evento<select id="gallery-event-filter" name="eventId"><option value="">Todos os eventos</option>${events.map(event=>`<option value="${event.id}" ${event.id===eventId?"selected":""}>${esc(event.title)}</option>`).join("")}</select></label></form>`;
  const form = canManage ? `<form class="stacked-form application-quick-form gallery-form" id="gallery-form"><section class="gallery-form-section"><div class="gallery-form-section-heading"><strong>Informações</strong><small>Defina o título e onde a mídia será exibida.</small></div><div class="form-grid gallery-form-grid">${input("title","Título da mídia","text",true)}${textarea("description","Descrição")}<label>Evento<select name="eventId"><option value="">Sem evento</option>${events.map(event=>`<option value="${event.id}" ${event.id===eventId?"selected":""}>${esc(event.title)}</option>`).join("")}</select></label><label>Data<input type="date" name="eventDate"></label><label>Tipo<select name="mediaType"><option value="IMAGE">Imagem</option><option value="VIDEO">Vídeo</option></select></label></div></section><section class="gallery-form-section gallery-media-section"><div class="gallery-form-section-heading"><strong>Arquivo ou link</strong><small>Envie um arquivo ou informe uma URL. Imagens até 5 MB; vídeos até 50 MB.</small></div>${fileField("file","Arquivo de imagem ou vídeo",{required:false,accept:"image/*,video/*",help:"JPEG, PNG, WebP, GIF, MP4, WebM, OGG ou MOV."})}<label>URL da imagem ou vídeo<input name="url" type="url" placeholder="https://..."></label><small class="gallery-edit-source" hidden>O arquivo atual será mantido se você não enviar outro arquivo ou alterar a URL.</small></section><div class="actions gallery-form-actions"><button type="button" class="button-secondary modal-cancel" data-close-gallery>Cancelar</button><button type="submit">Adicionar à galeria</button></div></form>` : "";
  const dialog = canManage ? `<dialog id="gallery-dialog" class="settings-dialog gallery-dialog" aria-labelledby="gallery-dialog-title"><header class="gallery-dialog-heading"><div><strong id="gallery-dialog-title">Adicionar mídia</strong><small>Publique imagens e vídeos na galeria da unidade.</small></div><button type="button" class="icon-action" data-close-gallery aria-label="Fechar">${icons.close}</button></header>${form}</dialog>` : "";
  return {content:(groups||'<p class="empty-state">Nenhuma mídia cadastrada.</p>'),actions:`<div class="actions page-heading-actions" data-heading-actions>${filterForm}${canManage?`<button type="button" class="icon-action" data-open-gallery aria-label="Adicionar mídia" title="Adicionar mídia">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir galeria" title="Imprimir galeria">${icons.print}</button></div>`,dialog};
}

async function eventsPage() {
  return academicStructurePage("events");
}

async function galleryPage() {
  return academicStructurePage("gallery");
}


function maintenancePage() {
  return pageTitle("Resete") + `
    <section class="reset-console">
      <header>
        <span class="reset-warning-mark" aria-hidden="true">!</span>
        <div><p class="eyebrow">Área restrita · Administrador da rede</p><h2>Resetar todos os dados operacionais</h2></div>
      </header>
      <p>Esta ação apaga permanentemente participantes, responsáveis, matrículas, notas, estoque, eventos e planejamentos de todas as unidades.
        <strong>Não existe desfazer.</strong> Unidades, perfis, permissões e contas administrativas serão preservados.</p>
      <form class="panel" id="reset-form">
        <div class="reset-confirmation">
          <label class="reset-acknowledge"><input type="checkbox" name="acknowledge" required>Confirmo que entendo que todos os dados operacionais da rede serão apagados.</label>
          <label>
            <span class="reset-confirmation-label">Para liberar o reset, digite exatamente <code>RESETAR</code></span>
            <input name="confirmation" required autocomplete="off" pattern="RESETAR" placeholder="Digite RESETAR" aria-describedby="reset-confirmation-help">
          </label>
          <small id="reset-confirmation-help">Diferencia maiúsculas de minúsculas. A operação será registrada na auditoria.</small>
        </div>
        <button type="submit" class="danger" disabled>Resetar os dados operacionais</button>
      </form>
    </section>`;
}

async function connectionPage() {
  const base=apiBase||location.origin;
  const probe=async(path)=>{
    const started=performance.now();
    try {
      const response=await fetch(new URL(path,base),{cache:"no-store",headers:{accept:"application/json"}});
      const data=await response.json().catch(()=>({}));
      return {ok:response.ok,data,latency:Math.round(performance.now()-started),status:response.status};
    } catch(error) { return {ok:false,error:error.message,latency:Math.round(performance.now()-started)}; }
  };
  const [worker,database,schema]=await Promise.all([probe("/health"),probe("/health/ready"),probe("/health/schema")]);
  const checks=Object.entries(schema.data?.tables||{});
  const schemaStatus=schema.ok&&schema.data?.ok;
  const state=worker.ok&&database.ok&&schemaStatus?"operational":"degraded";
  const checkedAt=new Date();
  const dayLabel=date=>date.toLocaleDateString("pt-BR",{day:"2-digit",month:"short"}).replace(" de "," ");
  const historyStart=new Date(checkedAt);historyStart.setDate(historyStart.getDate()-89);
  const historyDays=Array.from({length:90},(_,index)=>{const date=new Date(historyStart);date.setDate(date.getDate()+index);return date;});
  const liveIssues=[{name:"API do painel",ok:worker.ok},{name:"Banco de dados",ok:database.ok},{name:"Estrutura do banco",ok:schemaStatus}].filter(item=>!item.ok);
  const component=(key,name,result,detail)=>`<article class="status-component" data-status-component="${key}"><div class="status-component-name"><strong>${name}</strong><span class="status-state ${result.ok?"is-operational":result.degraded?"is-degraded":"is-down"}">${result.ok?"Operacional":result.degraded?"Instável":"Indisponível"}</span></div><div class="status-history-track" role="img" aria-label="Disponibilidade de ${name}: consulta atual e dias sem registro">${historyDays.map((date,index)=>`<span class="status-history-day ${index===89?(result.ok?"is-operational":result.degraded?"is-degraded":"is-down"):"is-unknown"}" title="${esc(dayLabel(date))}: ${index===89?(result.ok?"operacional":result.degraded?"instável":"indisponível"):"sem registro"}"></span>`).join("")}</div><p>${esc(detail)}</p><span class="status-latency">${result.ok?`${result.latency} ms`:"Indisponível"}</span></article>`;
  const form=githubPages?`<form class="panel" id="connection-form">${input("url","URL da API","url",true,`value="${esc(apiBase)}" placeholder="https://api.exemplo.com"`)}<button>Salvar e conectar</button></form>`:"";
  const incidentContent=liveIssues.length?`<article class="status-live-incident"><div class="status-live-incident-heading"><span class="status-incident-mark" aria-hidden="true"></span><div><strong>Falha em andamento</strong><span>Investigando · detectada em ${esc(checkedAt.toLocaleString("pt-BR"))}</span></div></div><p>Serviços afetados: ${liveIssues.map(item=>esc(item.name)).join(", ")}.</p></article>`:`<div class="status-empty-history"><span aria-hidden="true">${icons.history}</span><div><strong>Nenhum incidente registrado nos últimos 90 dias</strong><p>Não há falhas ou resoluções registradas neste período.</p></div></div>`;
  return pageTitle("Status da plataforma")+`<section class="status-page"><header class="status-overview ${state}"><div class="status-overview-title"><span class="status-hero-dot" aria-hidden="true"></span><div><h2>${state==="operational"?"Todos os sistemas operacionais":"Instabilidade detectada"}</h2><p>Última verificação: ${esc(checkedAt.toLocaleString("pt-BR"))}</p></div></div><button type="button" class="icon-action" data-refresh-status aria-label="Atualizar status" title="Atualizar status">${icons.refresh}</button></header><section class="status-group status-uptime" id="historico-disponibilidade" aria-labelledby="status-services-title"><div class="status-group-heading"><div><h2 id="status-services-title">Disponibilidade dos serviços</h2><p>Histórico dos últimos 90 dias</p></div><button type="button" class="button-secondary" data-status-incidents>Ver histórico de incidentes</button></div>${component("api", "API do painel",worker,worker.ok?`Respondendo normalmente · HTTP ${worker.status}`:"Não foi possível alcançar o Worker")}${component("database","Banco de dados",database,database.ok?"Conexão real com o banco confirmada":"Sem conexão com o banco de dados")}${component("schema","Estrutura do banco",{ok:schemaStatus,degraded:schema.ok&&!schemaStatus,latency:schema.latency},schemaStatus?`${checks.filter(([,exists])=>exists).length} componentes verificados`:"Estrutura incompleta ou sem resposta")}<div class="status-history-axis"><span>${esc(dayLabel(historyStart))}</span><span>Hoje</span></div></section><section class="status-group status-incidents" id="historico-incidentes" aria-labelledby="status-incidents-title"><div class="status-group-heading"><div><h2 id="status-incidents-title">Incidentes anteriores</h2><p>Falhas, atualizações e resoluções</p></div></div>${incidentContent}</section>${checks.length?`<details class="status-details"><summary>Componentes verificados na estrutura do banco (${checks.length})</summary><ul>${checks.map(([name,ok])=>`<li><span class="status-dot ${ok?"is-operational":"is-down"}"></span>${esc(name.replaceAll("_"," "))}<strong>${ok?"Disponível":"Ausente"}</strong></li>`).join("")}</ul></details>`:""}${form}${previewMode?'<p class="muted">Status consultado na API pública configurada para este painel.</p>':""}</section>`;
}


async function academicStructurePage(forcedTab) {
  const [years, calendarList, scheduleList, classes, subjectList] = await Promise.all([
    request(`/api/v1/units/${currentUnit}/academic/years`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/calendars`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/schedules`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/classes`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/subjects`).catch(()=>[])
  ]);
  const allowed=["calendar","schedules","events","gallery"];
  const requested=forcedTab||params().get("tab")||"calendar";
  const tab=allowed.includes(requested)?requested:"calendar";
  const titles={calendar:"Calendário",schedules:"Calendário",events:"Eventos",gallery:"Galeria"};
  const scope=mobileRouteScope();
  const visibleTabs=scope ? allowed.filter(key=>canShowRoute(calendarTabRoutes[key]||"calendario",scope)) : allowed;
  const tabs=moduleTabs(visibleTabs.map(key=>({key,label:{calendar:"Calendário",schedules:"Horários",events:"Eventos",gallery:"Galeria"}[key],href:scope ? `#${calendarTabRoutes[key]}` : `#calendario?tab=${key}`})),tab,"Seções de calendário");
  let panel;
  if(tab==="events")panel=hasPermission("events.read")?await eventsPanel():{content:'<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p>',actions:""};
  else if(tab==="gallery")panel=hasPermission("gallery.read")?await galleryPanel():{content:'<p class="notice" role="alert">Seu perfil não tem permissão para esta área.</p>',actions:""};
  else {
    const canManage=tab==="schedules"?hasPermission("schedules.manage"):hasPermission("calendar.create");
    window.academicCalendars=calendarList;
    window.academicSchedules=scheduleList;
    const now=new Date();
    const today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
    const eventTypes=[["EVENTO","Evento"],["FERIADO","Feriado"],["RECESSO","Recesso"],["AULA","Aula"],["AVALIACAO","Avaliação"],["REUNIAO","Reunião"]];
    const weekdays=["","Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo"];
    const calendarRows=calendarList.map(item=>`<tr><td>${esc(item.name)}</td><td>${item.startsOn?esc(formatDate(item.startsOn)):"—"}</td><td>${item.endsOn?esc(formatDate(item.endsOn)):"—"}</td><td>${(item.events||[]).length}</td><td class="row-actions">${(item.canEdit??hasPermission("calendar.update.any"))?`<button type="button" class="icon-action" data-edit-calendar="${item.id}" aria-label="Editar calendário ${esc(item.name)}" title="Editar">${icons.edit}</button>`:""}${(item.canDelete??hasPermission("calendar.delete.any"))?`<button type="button" class="icon-action danger" data-delete-calendar="${item.id}" data-name="${esc(item.name)}" aria-label="Excluir calendário ${esc(item.name)}" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
    const scheduleRows=scheduleList.map(item=>`<tr><td>${esc(item.className)}</td><td>${esc(item.subjectName)}</td><td>${esc(weekdays[item.weekday]||item.weekday)}</td><td>${esc(item.startsAt)}–${esc(item.endsAt)}</td><td>${esc(item.room||"—")}</td><td class="row-actions">${canManage?`<button type="button" class="icon-action" data-edit-schedule="${item.id}" aria-label="Editar horário" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-schedule="${item.id}" aria-label="Excluir horário" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
    const plusAction=tab==="schedules"
      ? `<button type="button" class="icon-action" data-open-schedule aria-label="Cadastrar horário" title="Cadastrar horário">${icons.plus}</button>`
      : `<button type="button" class="icon-action" data-open-calendar aria-label="Cadastrar calendário" title="Cadastrar calendário">${icons.plus}</button>`;
    const actions=`<div class="actions page-heading-actions" data-heading-actions>${canManage?plusAction:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir calendário" title="Imprimir">${icons.print}</button></div>`;
    const calendarDialog=tab==="calendar"&&(canManage||calendarList.some(item=>item.canEdit??hasPermission("calendar.update.any")))?`<dialog id="calendar-dialog" class="settings-dialog calendar-dialog" aria-labelledby="calendar-dialog-title"><header class="calendar-dialog-heading"><div><strong id="calendar-dialog-title">Novo calendário</strong><small id="calendar-dialog-description">Organize o período letivo e os eventos importantes.</small></div><button type="button" class="icon-action" data-close-calendar aria-label="Fechar">${icons.close}</button></header><form class="calendar-form" id="calendar-form" data-calendar=""><section class="calendar-form-section"><div class="calendar-form-section-heading"><strong>Identificação</strong><small>Informe o ano letivo e o nome deste calendário.</small></div><div class="form-grid calendar-details-grid"><label>Ano letivo *<select name="year" required>${years.map(year=>`<option value="${year.id}">${esc(year.name)}</option>`).join("")}</select></label><label>Nome do calendário *<input name="name" required autocomplete="off"></label></div></section><section class="calendar-form-section"><div class="calendar-form-section-heading"><strong>Período</strong><small>Defina as datas de início e fim do calendário.</small></div><div class="form-grid calendar-range-grid"><label>Início<input type="date" name="startsOn"></label><label>Fim<input type="date" name="endsOn"></label></div></section><section class="calendar-form-section calendar-event-builder"><div class="calendar-form-section-heading"><strong>Eventos do calendário</strong><small>Adicione feriados, recessos, aulas e outras datas importantes.</small></div><div class="form-grid calendar-event-entry"><label>Data *<input type="date" name="eventDate" value="${today}" required></label><label>Nome do evento *<input name="eventTitle" autocomplete="off" required placeholder="Digite e pressione Enter"></label><label>Tipo *<select name="eventType" required>${eventTypes.map(([value,label])=>`<option value="${value}">${label}</option>`).join("")}</select></label><button type="button" class="icon-action" data-add-calendar-event aria-label="Adicionar evento" title="Adicionar evento">${icons.plus}</button></div><div class="table-wrap"><table><thead><tr><th>Data</th><th>Evento</th><th>Tipo</th><th>Ações</th></tr></thead><tbody id="calendar-event-rows"><tr><td colspan="4" class="empty-state">Nenhum evento adicionado.</td></tr></tbody></table></div></section><div class="actions calendar-form-actions"><span class="calendar-form-hints" aria-hidden="true"><kbd>Enter</kbd> salvar <kbd>Esc</kbd> cancelar</span><button type="button" class="button-secondary modal-cancel">Cancelar</button><button id="calendar-submit" type="submit" formnovalidate>Salvar calendário</button></div></form></dialog>`:"";
    const scheduleDialog=canManage&&tab==="schedules"?`<dialog id="schedule-dialog" class="settings-dialog" aria-labelledby="schedule-dialog-title"><div class="enrollment-action-head"><div><strong id="schedule-dialog-title">Novo horário</strong><small>Defina a turma, a matéria e o horário semanal.</small></div></div><form id="schedule-form" data-schedule=""><div class="form-grid"><label>Turma *<select name="classId" required>${classes.map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join("")}</select></label><label>Matéria *<select name="subjectId" required><option value="">Selecione a matéria</option>${subjectList.map(item=>`<option value="${item.id}" data-class="${item.schoolClass}">${esc(item.className)} — ${esc(item.name)}</option>`).join("")}</select></label><label>Dia *<select name="weekday" required>${weekdays.slice(1).map((label,index)=>`<option value="${index+1}">${label}</option>`).join("")}</select></label><label>Início *<input type="time" name="startsAt" value="08:00" required></label><label>Fim *<input type="time" name="endsAt" value="09:00" required></label><label>Local<input name="room" autocomplete="off"></label></div><div class="actions"><button type="submit">Salvar horário</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form></dialog>`:"";
    const content=tab==="schedules"
      ? `<section class="dashboard-block calendar-list">${table(["Turma","Matéria","Dia","Horário","Sala","Ações"],scheduleRows)}</section>`
      : `<section class="dashboard-block calendar-list"><header><h2>Calendários</h2><span>${calendarList.length} ${calendarList.length===1?"registro":"registros"}</span></header>${table(["Calendário","Início","Fim","Eventos","Ações"],calendarRows)}</section>`;
    panel={content,actions,dialog:`${calendarDialog}${scheduleDialog}`};
  }
  return pageTitle(titles[tab],panel.actions)+`${tabs}${panel.content}${panel.dialog||""}`;
}


async function reviewPlanDetailBlock() {
  const planId=Number(params().get("plan"))||0;
  if(!planId||!hasPermission("lessons.read"))return "";
  const plans=await request(`/api/v1/units/${currentUnit}/lesson-plans`).catch(()=>[]);
  const plan=plans.find(item=>item.id===planId);
  if(!plan)return "";
  const [attachments,reviews]=await Promise.all([
    request(`/api/v1/units/${currentUnit}/lesson-plans/${planId}/attachments`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/lesson-plans/${planId}/reviews`).catch(()=>[])
  ]);
  const list=value=>Array.isArray(value)&&value.length?`<ul>${value.map(item=>`<li>${esc(String(item))}</li>`).join("")}</ul>`:(value?`<p>${esc(String(value))}</p>`:"<p>—</p>");
  const attachmentRows=attachments.map(item=>`<tr><td>${esc(item.fileName)}</td><td>${Math.max(1,Math.round(item.sizeBytes/1024))} KB</td><td class="row-actions"><a class="icon-action" href="${apiBase}/api/v1/units/${currentUnit}/lesson-plans/${planId}/attachments/${item.id}/download" aria-label="Baixar ${esc(item.fileName)}" title="Baixar">${icons.download||icons.open}</a></td></tr>`).join("");
  const reviewActions = {SUBMIT:"Enviado para revisão", START_REVIEW:"Análise iniciada", APPROVE:"Aprovado", RETURN:"Devolvido", COMMENT:"Comentário"};
  const backHref=mobileRouteScope()?"#revisao":"#aulas?tab=revisao";
  return `<section class="dashboard-block lesson-review-detail">
    <div class="lesson-review-detail-head"><div><strong>${esc(plan.title)}</strong><small>${esc(planLevelLabels[plan.level]||plan.level||"Aula")} · ${esc(plan.className||"Sem turma")} · ${esc(plan.subjectName||"Sem matéria")} · ${esc(plan.teacherName||"Sem educador")}${plan.scheduledOn?` · ${esc(formatDate(plan.scheduledOn))}`:""} · ${esc(planStatusLabels[plan.status]||plan.status)} · v${plan.currentVersion||1}</small></div><a class="icon-action" href="${backHref}" aria-label="Voltar à fila de revisão" title="Voltar à fila">${icons.back}</a></div>
    <div class="form-grid lesson-review-detail-grid"><div><h3>Objetivo</h3><p>${esc(plan.objective||"—")}</p></div><div><h3>Habilidades (BNCC)</h3>${list(plan.bnccSkills)}</div><div><h3>Metodologia</h3>${list(plan.methodology)}</div><div><h3>Atividades</h3>${list(plan.activities)}</div>${plan.notes?`<div><h3>Observações</h3><p>${esc(plan.notes)}</p></div>`:""}</div>
    <h3>Arquivos do planejamento</h3>${attachments.length?table(["Arquivo","Tamanho","Ações"],attachmentRows):'<p class="notice">Nenhum arquivo anexado.</p>'}
    ${Array.isArray(reviews)&&reviews.length?`<h3>Histórico de revisão</h3>${table(["Ação","Comentário","Quando"],reviews.map(item=>`<tr><td>${esc(reviewActions[item.action] || item.action)}</td><td>${esc(item.comment||"—")}</td><td>${item.createdAt?esc(formatDateTime(item.createdAt)):"—"}</td></tr>`).join(""))}`:""}
  </section>`;
}

async function reviewQueuePanel() {
  const queue=await request(`/api/v1/units/${currentUnit}/lesson-plans/queue`).catch(()=>[]);
  const canApprove=hasPermission("lessons.approve");
  const canReview=hasPermission("lessons.review");
  const scope=mobileRouteScope();
  const detailHref=item=>scope?`#revisao?plan=${item.id}`:`#aulas?tab=plans&plan=${item.id}`;
  const rows=queue.map(item=>`<tr><td><a href="${detailHref(item)}">${esc(item.title)}</a></td><td>${esc(item.teacherName||"—")}</td><td>${esc(item.className||"—")}</td><td>${esc(planLevelLabels[item.level||"LESSON"]||item.level)}</td><td>${item.scheduledOn?esc(formatDate(item.scheduledOn)):"—"}</td><td>${esc(planStatusLabels[item.status]||item.status)}</td><td>v${item.currentVersion||1}</td><td class="row-actions">${canReview?`${item.status==="ENVIADO"?`<button type="button" class="icon-action" data-start-review="${item.id}" aria-label="Iniciar análise" title="Iniciar análise">${icons.review}</button>`:""}<button type="button" class="icon-action" data-comment-plan="${item.id}" aria-label="Comentar" title="Comentar">${icons.profile}</button>`:""}${canApprove?`<button type="button" class="icon-action" data-approve-plan="${item.id}" aria-label="Aprovar" title="Aprovar">${icons.check||icons.open}</button><button type="button" class="icon-action danger" data-return-plan="${item.id}" aria-label="Devolver" title="Devolver">${icons.close}</button>`:""}</td></tr>`).join("");
  const actions=`<div class="actions page-heading-actions" data-heading-actions><button type="button" class="icon-action" data-print-report aria-label="Imprimir revisão pedagógica" title="Imprimir">${icons.print}</button></div>`;
  const detail=await reviewPlanDetailBlock();
  return {content:detail+table(["Planejamento","Educador","Turma","Nível","Data","Situação","Versão","Ações"],rows,{emptyContent:`<strong>Nenhum planejamento aguardando revisão.</strong><p class="review-empty-description">Os planejamentos enviados pelos educadores aparecem aqui para aprovação ou solicitação de ajustes.</p>`}),actions};
}

async function reviewQueuePage() {
  return lessonPlansPage("revisao");
}


async function lessonRecordsPanel() {
  const [records, classes, subjectList, plans, people] = await Promise.all([
    request(`/api/v1/units/${currentUnit}/lesson-records`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/classes`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/academic/subjects`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/lesson-plans`).catch(()=>[]),
    request(`/api/v1/units/${currentUnit}/people`).catch(()=>[])
  ]);
  const canManage=hasPermission("records.manage");
  window.lessonRecords=records;
  const dateFilter=params().get("date")||"";
  const mobile = mobileRouteScope();
  const subjectFilter = mobile ? Number(params().get("subject")) : 0;
  const visible = records.filter(item => (!dateFilter || item.date === dateFilter) && (!subjectFilter || Number(item.subjectId) === subjectFilter));
  const subjects = new Map();
  for (const item of records) {
    if (item.subjectId) subjects.set(Number(item.subjectId), [item.className, item.subjectName].filter(Boolean).join(" · "));
  }
  if (subjectFilter && !subjects.has(subjectFilter)) {
    const subject = subjectList.find(item => Number(item.id) === subjectFilter);
    subjects.set(subjectFilter, subject?.name || "Matéria sem registros");
  }
  const subjectSelect = mobile ? `<label>Matéria<select name="subject"><option value="">Todas</option>${[...subjects].map(([id,label])=>`<option value="${id}" ${subjectFilter===id?"selected":""}>${esc(label)}</option>`).join("")}</select></label>` : "";
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions><form class="heading-year-filter filter-panel ${mobile?"heading-filters":""}" id="lesson-record-date-filter" data-secondary-action><input type="date" name="date" aria-label="Data da aula" value="${esc(dateFilter)}">${subjectSelect}</form>${canManage?`<button type="button" class="icon-action" data-open-record aria-label="Registrar aula realizada" title="Registrar aula realizada">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir diário realizado" title="Imprimir">${icons.print}</button></div>`;
  const form=canManage?`<form class="panel" id="lesson-record-form" data-edit=""><div class="form-grid"><label>Planejamento<select name="planId"><option value="">Sem planejamento</option>${plans.map(item=>`<option value="${item.id}">${esc(item.title)}</option>`).join("")}</select></label><label>Turma<select name="classId">${classes.map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join("")}</select></label><label>Matéria<select name="subjectId"><option value="">Sem matéria</option>${subjectList.map(item=>`<option value="${item.id}">${esc(item.className)} — ${esc(item.name)}</option>`).join("")}</select></label><label>Educador<select name="teacherId"><option value="">Sem educador</option>${people.map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join("")}</select></label><label>Data<input type="date" name="date" required value="${esc(dateFilter)}"></label></div>${textarea("content","Conteúdo realizado")}${textarea("activities","Atividades")}${textarea("homework","Tarefa de casa (texto)")}<div class="actions"><button type="submit">Registrar aula</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form>`:"";
  const dialog=canManage?`<dialog id="lesson-record-dialog" class="settings-dialog" aria-labelledby="lesson-record-title"><div class="enrollment-action-head"><div><strong id="lesson-record-title">Registrar aula realizada</strong><small>Preencha os dados da aula realizada.</small></div></div>${form}</dialog>`:"";
  const rows=visible.map(item=>`<tr><td>${item.date?esc(formatDate(item.date)):"—"}</td><td>${esc(item.className)}</td><td>${esc(item.subjectName||"—")}</td><td>${esc(item.planTitle||"—")}</td><td>${esc(item.content||"—")}</td><td>${(item.homework||[]).length}</td><td>${(item.occurrences||[]).length}</td><td class="row-actions">${canManage?`<button type="button" class="icon-action" data-edit-record="${item.id}" aria-label="Editar registro" title="Editar">${icons.edit}</button><button type="button" class="icon-action" data-add-homework="${item.id}" aria-label="Adicionar tarefa" title="Adicionar tarefa">${icons.plus}</button><button type="button" class="icon-action" data-add-occurrence="${item.id}" aria-label="Adicionar ocorrência" title="Adicionar ocorrência">${icons.profile}</button><button type="button" class="icon-action danger" data-delete-record="${item.id}" aria-label="Excluir registro" title="Excluir">${icons.trash}</button>`:""}</td></tr>`).join("");
  const content=table(["Data","Turma","Matéria","Planejamento","Conteúdo","Tarefas","Ocorrências","Ações"],rows,
    {emptyContent:mobileEmptyState("Nenhuma aula registrada.", "Confira a data e a matéria selecionadas.")});
  return {content,actions:headingActions,dialog};
}

async function bind(route) {
  const app = $("#app");
  $("#mobile-notes-subject")?.addEventListener("change", event => {
    const query = new URLSearchParams({view:"notas"});
    if (event.target.value) query.set("materia", event.target.value);
    navigateRoute("inicio", query);
  });
  $("#profile-theme")?.addEventListener("click", () => $("#theme-toggle").click());
  $("#profile-logout")?.addEventListener("click", logout);
  $("#profile-unit-picker")?.addEventListener("change", async event => {
    const picker = $("#unit-picker");
    picker.value = event.target.value;
    await picker.onchange({target:picker});
    event.target.value = picker.value;
  });
  window.__diaryPresenceCleanup?.();window.__diaryPresenceCleanup=null;
  const submitJson=(selector,path,transform=value=>value)=>{const form=$(selector);if(!form)return;form.onsubmit=async event=>{event.preventDefault();try{const data=new FormData(form);const raw=Object.fromEntries(data);if(form.querySelector("[data-evaluation-modes],[data-evaluation-text]")){const evaluationModes=formEvaluationModes(form,data);if(evaluationModes.length<2)throw new Error("Selecione pelo menos duas formas de acompanhamento.");raw.evaluationModes=evaluationModes;delete raw.evaluationMode;}await request(path,{method:"POST",body:JSON.stringify(transform(raw))});saved(form);form.closest("dialog")?.close();toast("Registro salvo com sucesso.");await render();}catch(error){reportError(error);}};};
  const yearDialog=$("#year-dialog");
  if(yearDialog){
    const yearForm=$("#year-form");
    app.querySelectorAll("[data-open-year]").forEach(button=>button.onclick=()=>{yearForm.reset();showRoutedDialog(yearDialog,"modal","novo-ano");yearForm.elements.name.focus({preventScroll:true});});
    app.querySelectorAll("[data-close-year-dialog]").forEach(button=>button.onclick=()=>yearDialog.close());
  }
  const subjectDialog=$("#subject-dialog");
  if(subjectDialog){
    const subjectForm=$("#subject-form");
    app.querySelectorAll("[data-open-subject-dialog]").forEach(button=>button.onclick=()=>{subjectForm.reset();showRoutedDialog(subjectDialog,"modal","nova-materia");subjectForm.querySelector('[name="name"]')?.focus({preventScroll:true});});
    app.querySelectorAll("[data-close-subject-dialog]").forEach(button=>button.onclick=()=>subjectDialog.close());
  }
  const classDialog=$("#class-dialog");
  if(classDialog){
    const classForm=$("#class-form");
    bindVariationFields(classDialog);
    app.querySelectorAll("[data-open-class]").forEach(button=>button.onclick=()=>{classForm.reset();showRoutedDialog(classDialog,"modal","nova-turma");classForm.elements.name.focus({preventScroll:true});});
    app.querySelectorAll("[data-close-class-dialog]").forEach(button=>button.onclick=()=>classDialog.close());
  }
  const unitForm=$("#unit-form");
  if(unitForm){
    const unitDialog=$("#unit-dialog");
    const unitDialogTitle=$("#unit-dialog-title");
    const unitSubmit=unitForm.querySelector('button[type="submit"]');
    const openUnitDialog=unit=>{
      unitForm.reset();
      unitForm.dataset.unit=unit?.id||"";
      unitForm.elements.name.value=unit?.name||"";
      unitForm.elements.address.value=unit?.address||"";
      unitForm.elements.logo.value=unit?.logo||"";
      unitDialogTitle.textContent=unit?"Editar unidade":"Cadastrar unidade";
      unitSubmit.textContent=unit?"Salvar alterações":"Cadastrar unidade";
      unitDialog.showModal();
      unitForm.elements.name.focus({preventScroll:true});
    };
    app.querySelectorAll("[data-open-unit]").forEach(button=>button.onclick=()=>openUnitDialog());
    app.querySelectorAll("[data-edit-unit]").forEach(button=>button.onclick=()=>openUnitDialog(units.find(unit=>unit.id===Number(button.dataset.editUnit))));
    app.querySelectorAll("[data-close-unit]").forEach(button=>button.onclick=()=>unitDialog.close());
    if(params().get("edit")==="1"&&!unitDialog.open){const unit=units.find(item=>item.id===Number(params().get("unit")));if(unit)openUnitDialog(unit);}
    unitForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(unitForm));await request(`/api/v1/units${unitForm.dataset.unit?`/${unitForm.dataset.unit}`:""}`,{method:unitForm.dataset.unit?"PUT":"POST",body:JSON.stringify(raw)});unitDialog.close();units=[];unitsLoadedAt=0;history.replaceState(null,"","#unidades");toast("Unidade salva.");await render();}catch(error){reportError(error);}};
  }
  const guardianForm=$("#guardian-link-form");
  const guardianDialog=$("#student-guardian-dialog");
  guardianDialog?.querySelector("[data-close-guardian]")?.addEventListener("click",()=>guardianDialog.close());
  app.querySelector("[data-open-student-guardian]")?.addEventListener("click",()=>{guardianForm?.reset();const title=$("#student-guardian-title");if(title)title.textContent="Vincular responsável";if(guardianDialog)showRoutedDialog(guardianDialog,"modal","vincular-responsavel");guardianForm?.elements.person?.focus({preventScroll:true});});
  if(guardianForm)guardianForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(guardianForm));await request(`/api/v1/units/${currentUnit}/students/${guardianForm.dataset.student}/guardians`,{method:"PUT",body:JSON.stringify({...raw,person:Number(raw.person),priority:Number(raw.priority),legalResponsible:raw.legalResponsible==="on",authorizedPickup:raw.authorizedPickup==="on",livesWithStudent:raw.livesWithStudent==="on"})});saved(guardianForm);guardianDialog?.close();toast("Vínculo salvo.");await render();}catch(error){reportError(error);}};
  app.querySelectorAll("[data-change-role]").forEach(button=>button.onclick=()=>openRoleDialog(button));
  app.querySelector("[data-print-participants]")?.addEventListener("click",openPrintDialog);
  app.querySelector("[data-print-people]")?.addEventListener("click",openPrintDialog);
  app.querySelector("[data-print-applications]")?.addEventListener("click",openPrintDialog);
  const personForm=$("#person-form");
  const personDialog=$("#person-dialog");
  if(personForm){
    app.querySelectorAll("[data-close-person]").forEach(button=>button.onclick=()=>personDialog?.close());
    if(params().has("person")&&personDialog&&!personDialog.open)personDialog.showModal();
    personForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(personForm));const photo=raw.photo;delete raw.photo;const person=await request(`/api/v1/units/${currentUnit}/people${personForm.dataset.person?`/${personForm.dataset.person}`:""}`,{method:personForm.dataset.person?"PUT":"POST",body:JSON.stringify({...raw,birth:raw.birth||null})});await uploadPhoto(`/api/v1/units/${currentUnit}/people/${person.id}/photo`,photo);saved(personForm);toast("Pessoa salva.");history.replaceState(null,"","#pessoas");await render();}catch(error){reportError(error);}};
  }
  submitJson("#year-form",`/api/v1/units/${currentUnit}/academic/years`,value=>({...value,minGrade:Number(value.minGrade),minAttendance:Number(value.minAttendance)}));
  const classForm=$("#class-form");
  if(classForm)classForm.onsubmit=async event=>{event.preventDefault();try{const data=new FormData(classForm);const raw=Object.fromEntries(data);const evaluationModes=formEvaluationModes(classForm,data);if(evaluationModes.length<2)throw new Error("Selecione pelo menos duas formas de acompanhamento.");const payload={year:Number(raw.year),name:raw.name,variations:parseVariations(raw.variations),shift:raw.shift,capacity:Number(raw.capacity),evaluationModes};await request(`/api/v1/units/${currentUnit}/academic/classes`,{method:"POST",body:JSON.stringify(payload)});saved(classForm);$("#class-dialog")?.close();toast("Turma cadastrada.");await render();}catch(error){reportError(error);}};
  submitJson("#subject-form",`/api/v1/units/${currentUnit}/academic/subjects`,value=>({...value,schoolClass:Number(value.schoolClass),teacher:value.teacher?Number(value.teacher):null}));
  const classSubjectForm=$("#class-subject-form");
  if(classSubjectForm)classSubjectForm.onsubmit=async event=>{event.preventDefault();try{const data=new FormData(classSubjectForm);const raw=Object.fromEntries(data);const evaluationModes=formEvaluationModes(classSubjectForm,data);if(evaluationModes.length<2)throw new Error("Selecione pelo menos duas formas de acompanhamento.");await request(`/api/v1/units/${currentUnit}/academic/subjects`,{method:"POST",body:JSON.stringify({schoolClass:Number(classSubjectForm.dataset.class),name:raw.name,teacher:raw.teacher?Number(raw.teacher):null,evaluationModes})});saved(classSubjectForm);toast("Matéria adicionada.");await render();}catch(error){reportError(error);}};
  submitJson("#enrollment-form",`/api/v1/units/${currentUnit}/enrollments`,value=>({...value,student:Number(value.student),schoolClass:Number(value.schoolClass)}));
  if(route==="matriculas"&&params().get("new")==="1"){
    const enrollmentForm=$("#enrollment-form");
    if(enrollmentForm){
      enrollmentForm.scrollIntoView({block:"center",behavior:"smooth"});
      enrollmentForm.querySelector('[name="student"]')?.focus({preventScroll:true});
    }
  }
  const educatorForm=$("#educator-form");
  const educatorDialog=$("#educator-dialog");
  if(educatorDialog&&educatorForm){
    const updateEducatorPreview=()=>{const option=educatorForm.elements.person.selectedOptions[0];const selected=Boolean(educatorForm.elements.person.value);educatorForm.querySelector("[data-educator-name]").textContent=selected?option.dataset.name:"Nenhuma pessoa selecionada";educatorForm.querySelector("[data-educator-category]").textContent=selected?option.dataset.category:"Os dados aparecem após a seleção.";educatorForm.querySelector("[data-educator-contact]").textContent=selected?option.dataset.contact:"";educatorForm.querySelector(".educator-person-preview")?.classList.toggle("has-selection",selected);};
    const openEducator=()=>{
      educatorForm.reset();
      updateEducatorPreview();
      showRoutedDialog(educatorDialog,"educator","new");
      educatorForm.elements.person.focus({preventScroll:true});
    };
    educatorForm.elements.person.onchange=updateEducatorPreview;
    app.querySelector("[data-open-educator]").onclick=openEducator;
    app.querySelectorAll("[data-close-educator]").forEach(button=>button.onclick=()=>educatorDialog.close());
    educatorForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(educatorForm));await request(`/api/v1/units/${currentUnit}/people/${Number(raw.person)}/role`,{method:"PUT",body:JSON.stringify({role:"Professor"})});saved(educatorForm);clearDialogRoute(educatorDialog);educatorDialog.close();pendingFormView=null;lastFormView=null;toast("Pessoa vinculada como educador.");await render();}catch(error){reportError(error);}};
    if(params().get("educator")==="new")openEducator();
  }
  const itemForm=$("#item-form");
  const itemDialog=$("#item-dialog");
  const openItemDialog=(edit=false)=>{
    if(!itemForm||!itemDialog)return;
    if(!edit){clearFormFields(itemForm);itemForm.dataset.item="";itemDialog.querySelector("#item-dialog-title").textContent="Cadastrar material";itemForm.querySelector('button[type="submit"]').textContent="Cadastrar material";itemForm.querySelector("[data-variations-field]")?.setAttribute("hidden","");}
    if(edit)itemDialog.showModal();else showRoutedDialog(itemDialog,params().has("new")?"new":"modal",params().has("new")?params().get("new"):"novo-material");itemForm.elements.name?.focus({preventScroll:true});
  };
  if(itemDialog&&itemForm){
    app.querySelectorAll("[data-open-item]").forEach(button=>button.onclick=()=>openItemDialog(false));
    app.querySelectorAll("[data-close-item]").forEach(button=>button.onclick=()=>itemDialog.close());
    if(itemForm.dataset.item)openItemDialog(true);
    else if(route==="almoxarifado"&&params().get("tab")==="materiais"&&params().has("new"))openItemDialog(false);
  }
  if(itemForm)itemForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(itemForm));const payload={code:raw.code||"",name:raw.name,measure:raw.measure,audience:raw.audience||"Para alunos",variations:raw.hasVariations==="on"?parseVariations(raw.variations):[]};const path=`/api/v1/units/${currentUnit}/stock/items${itemForm.dataset.item?`/${itemForm.dataset.item}`:""}`;await request(path,{method:itemForm.dataset.item?"PUT":"POST",body:JSON.stringify(payload)});saved(itemForm);itemDialog?.close();pendingFormView=null;lastFormView=null;toast("Material salvo.");if(currentRouteKey()==="almoxarifado"&&params().get("tab")==="materiais")await render();else navigateRoute("almoxarifado",new URLSearchParams({tab:"materiais"}));}catch(error){reportError(error);}};
  document.querySelectorAll("[data-delete-item]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Excluir material",message:`Tem certeza que deseja excluir o material <strong>${esc(button.dataset.name||"")}</strong>? Essa ação remove o item do catálogo da unidade.`,confirmLabel:"Excluir material",closable:false,stock:true,details:`<div class="confirm-stock-details"><span>Código <strong>${esc(button.dataset.code||"—")}</strong></span><span>Saldo atual <strong>${esc(button.dataset.balance||"0")} ${esc(button.dataset.measure||"")}</strong></span></div>`}))return;try{await request(`/api/v1/units/${currentUnit}/stock/items/${button.dataset.deleteItem}`,{method:"DELETE"});toast("Material excluído.");await render();}catch(error){reportError(error);}});
  const movementForm=$("#movement-form");
  if(movementForm){
    movementForm.onsubmit = saveStockMovement;
    if (movementForm.querySelector("[data-search-material]")) bindMobileMovement(movementForm);
    const resetMovement=()=>{
      if (mobileRouteScope()) {
        movementForm.reset();
        movementForm.querySelector("[data-search-material]")?.dispatchEvent(new Event("input"));
        movementForm.elements.namedItem("item").dispatchEvent(new Event("change"));
        movementForm.elements.purpose.dispatchEvent(new Event("change"));
      }
      delete movementForm.dataset.movement;const title=$("#stock-movement-title");
      if(title)title.textContent="Registrar movimentação";
    };
    app.querySelectorAll("[data-open-stock-movement]").forEach(button=>button.onclick=()=>{resetMovement();const dialog=$("#stock-movement-dialog");if(!dialog)return;showRoutedDialog(dialog,"modal","nova-movimentacao");dialog.querySelector("select[name=item]")?.focus();});
    app.querySelectorAll("[data-edit-movement]").forEach(button=>button.onclick=()=>{
      const move=(window.stockMovements||[]).find(entry=>String(entry.id)===button.dataset.editMovement);
      const dialog=$("#stock-movement-dialog");
      if(!move||!dialog)return;
      resetMovement();
      movementForm.dataset.movement=String(move.id);
      const set=(name,val)=>{const field=movementForm.elements.namedItem(name);if(field)field.value=val;};
      set("item",String(move.item));
      set("direction",move.delta>0?"Entrada":"Saída");
      set("quantity",String(Math.abs(move.delta)));
      set("purpose",move.purpose||"Movimento");
      set("recipientType",move.recipientType||"Pessoa");
      set("person",move.person==null?"":String(move.person));
      set("recipientReference",move.recipientReference||"");
      movementForm.elements.namedItem("item").dispatchEvent(new Event("change"));
      const variation = movementForm.querySelector("[data-variation]");
      const lines = (move.note || "").split("\n");
      if (variation && !variation.closest("label").hidden) {
        const match = [...variation.options].find(opt => opt.value && lines[0] === "Variação: " + opt.value);
        if (match) { variation.value = match.value; lines.shift(); }
        else variation.required = false; // Movimentos legados sem variação.
      }
      set("note",lines.join("\n"));
      movementForm.elements.purpose.dispatchEvent(new Event("change"));
      movementForm.elements.recipientType.dispatchEvent(new Event("change"));
      const title=$("#stock-movement-title");if(title)title.textContent="Editar movimentação";
      showRoutedDialog(dialog,"modal",`editar-movimentacao-${move.id}`);
      movementForm.elements.quantity.focus({preventScroll:true});
    });
    app.querySelectorAll("[data-delete-movement]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Excluir movimentação",message:`Tem certeza que deseja excluir o movimento de <strong>${esc(button.dataset.name||"")}</strong>? O saldo em estoque será recalculado.`,confirmLabel:"Excluir movimentação",closable:false,stock:true,details:`<div class="confirm-stock-details"><span>Tipo <strong>${esc(button.dataset.direction||"")}</strong></span><span>Quantidade <strong>${esc(button.dataset.quantity||"")} ${esc(button.dataset.measure||"")}</strong></span></div>`}))return;try{await request(`/api/v1/units/${currentUnit}/stock/movements/${button.dataset.deleteMovement}`,{method:"DELETE"});toast("Movimentação excluída.");await render();}catch(error){reportError(error);}});
  }
  const stockHeadingFilter=$("#stock-heading-filter");
  if(stockHeadingFilter){
    const applyStockFilter=()=>{
      const data=Object.fromEntries(new FormData(stockHeadingFilter));
      const tbody=document.querySelector("#app tbody");
      if(!tbody)return;
      tbody.innerHTML=stockMovementRows(filterStockMovements(window.stockMovements||[],data.from||"",data.to||"",data.direction||""),window.stockItems||[],window.stockPeople||[]);
      labelTableCells(tbody.closest("table"));
    };
    stockHeadingFilter.addEventListener("input",applyStockFilter);
    stockHeadingFilter.addEventListener("change",applyStockFilter);
  }
  const lessonPlanDialog=$("#lesson-plan-dialog");
  const lessonPlanDateFilter=$("#lesson-plan-date-filter");
  const lessonRoute=(extra={})=>{const query=new URLSearchParams();const tab=params().get("tab");if(tab&&tab!=="plans")query.set("tab",tab);for(const [key,value] of Object.entries(extra))if(value)query.set(key,value);return `aulas${query.toString()?`?${query}`:""}`;};
  const openLessonRoute=extra=>{if(!canLeave())return;dirtyForms.clear();pendingFormView=null;lastFormView=null;clearTimeout(pendingFormTimer);const query=new URLSearchParams(lessonRoute(extra).split("?")[1]||"");const target=routePath("aulas",query);if(currentUrl()!==target)history.pushState(null,"",target);activeUrl=currentUrl();void render();};
  if(lessonPlanDateFilter)lessonPlanDateFilter.onchange=()=>{location.hash=lessonRoute({date:lessonPlanDateFilter.elements.date.value});};
  app.querySelectorAll("[data-open-lesson-plan]").forEach(button=>button.onclick=()=>openLessonRoute({new:"1",date:params().get("date")}));
  const lessonDialog=$("#lesson-plan-dialog");
  if(lessonDialog){
    const key=params().has("plan")?"plan":"new";
    const closeLesson=async()=>{
      const form=lessonDialog.querySelector("form");
      if(dirtyForms.has(form)&&!await confirmActionDialog({title:"Descartar alterações?",message:"As informações deste planejamento ainda não foram salvas. Se sair agora, as alterações serão perdidas.",confirmLabel:"Descartar alterações",cancelLabel:"Continuar editando",lesson:true}))return;
      saved(form);
      lessonDialog.close();
    };
    if(key==="plan"){
      for(const name of ["title","objective","bnccSkills","methodology","activities","notes","referenceStart","referenceEnd"]){
        const control=lessonDialog.querySelector(`[name="${name}"]`);
        if(control)control.readOnly=true;
      }
      for(const selector of ['select[name="level"]','select[name="parentId"]','select[name="classId"]']){
        const control=lessonDialog.querySelector(selector);
        if(control)control.closest("label").inert=true;
      }
      lessonDialog.querySelectorAll("[data-tag-field]").forEach(field=>field.inert=true);
    }
    lessonDialog.querySelector("[data-close-lesson-plan]").onclick=closeLesson;
    const cancelLesson=lessonDialog.querySelector(".mobile-step-cancel");
    if(cancelLesson)cancelLesson.onclick=event=>{event.stopPropagation();void closeLesson();};
    lessonDialog.oncancel=event=>{event.preventDefault();void closeLesson();};
    showRoutedDialog(lessonDialog,key,params().get(key));
  }
  app.querySelectorAll("[data-edit-plan]").forEach(button=>button.onclick=()=>openLessonRoute({plan:button.dataset.editPlan,date:params().get("date")}));
  app.querySelectorAll("[data-print-plan]").forEach(button=>button.onclick=()=>{const plan=(window.lessonPlans||[]).find(item=>item.id===Number(button.dataset.printPlan));if(plan)openPrintDialog({planId:plan.id,plan,title:plan.title,orientation:"portrait",columns:false,onPrint:()=>printLessonPlan(plan)});});
  app.querySelectorAll("[data-reuse-plan]").forEach(button=>button.onclick=()=>{
    const plan=(window.lessonPlans||[]).find(item=>item.id===Number(button.dataset.reusePlan));
    if(!plan)return;
    const dialog=document.createElement("dialog");dialog.className="settings-dialog";
    dialog.innerHTML=`<div class="enrollment-action-head"><div><strong>Reutilizar planejamento</strong><small>${esc(plan.title)}</small></div></div><form><label>Nova data *<input type="date" name="scheduledOn" required value="${esc(plan.scheduledOn||"")}"></label><label>Título *<input name="title" required value="${esc(plan.title)}"></label><div class="actions"><button type="submit">Reutilizar</button><button type="button" class="button-secondary" data-cancel>Cancelar</button></div></form>`;
    document.body.append(dialog);dialog.onclose=()=>dialog.remove();
    dialog.querySelectorAll("[data-cancel]").forEach(button=>button.onclick=()=>dialog.close());
    dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(event.target));await request(`/api/v1/units/${currentUnit}/lesson-plans/${plan.id}/copy`,{method:"POST",body:JSON.stringify({title:raw.title,scheduledOn:raw.scheduledOn})});dialog.close();toast("Planejamento reutilizado.");await render();}catch(error){reportError(error);}};
    dialog.showModal();
  });
  const lessonForm=$("#lesson-plan-form");
  const lessonAttachments=lessonForm?.querySelector('[name="attachments"]');
  if(lessonAttachments)lessonAttachments.addEventListener("change",()=>{const files=[...lessonAttachments.files||[]],existing=Number(lessonForm.dataset.attachments||0),oversized=files.find(file=>file.size>50*1024*1024);if(files.length+existing>5){toast("Selecione no máximo 5 anexos no total.");lessonAttachments.value="";}else if(oversized){toast(`${oversized.name} excede 50 MB.`);lessonAttachments.value="";}});
  if(lessonForm)lessonForm.onsubmit=async event=>{event.preventDefault();try{const missingTag=[["bnccSkills","Habilidades"],["methodology","Metodologia"],["activities","Atividades"]].find(([field])=>{const wrapper=lessonForm.querySelector(`[data-tag-field="${field}"]`),control=wrapper?.querySelector(`[name="${field}"]`),filled=String(control?.value||"").trim();wrapper?.classList.toggle("is-invalid",!filled);return !filled;});if(missingTag){toast(`Informe ${missingTag[1]}.`);lessonForm.querySelector(`[data-tag-field="${missingTag[0]}"] .tag-entry-input`)?.focus();return;}if(!String(lessonForm.elements.title.value||"").trim())lessonForm.elements.title.value=`Planejamento sem título (${randomCode(4)})`;await lessonForm.querySelector("[data-resource-field]")?.saveDraft?.();const raw=Object.fromEntries(new FormData(lessonForm));const files=[...(lessonForm.querySelector('[name="attachments"]')?.files||[])];delete raw.attachments;const existingAttachments=Number(lessonForm.dataset.attachments||0);if(files.length+existingAttachments>5)throw new Error("O planejamento permite no máximo 5 anexos. Remova um anexo antes de adicionar outro.");const oversized=files.find(file=>file.size>50*1024*1024);if(oversized)throw new Error(`O arquivo ${oversized.name} excede 50 MB. Envie um arquivo menor.`);const payload={...raw,classId:raw.classId?Number(raw.classId):null,teacherId:raw.teacherId?Number(raw.teacherId):null,subjectId:raw.subjectId?Number(raw.subjectId):null,parentId:raw.parentId?Number(raw.parentId):null,scheduledOn:raw.scheduledOn||null,referenceStart:raw.referenceStart||null,referenceEnd:raw.referenceEnd||null,bnccSkills:String(raw.bnccSkills||"").split(",").map(item=>item.trim()).filter(Boolean),materialIds:String(raw.materialIds||"").split(",").map(item=>Number(item)).filter(item=>Number.isFinite(item)&&item>0)};for(const key of Object.keys(payload))if(key.startsWith("materialDraft"))delete payload[key];delete payload.status;const id=lessonForm.dataset.plan||lessonForm.dataset.createdPlan;const plan=await request(`/api/v1/units/${currentUnit}/lesson-plans${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:JSON.stringify(payload)});if(!lessonForm.dataset.plan)lessonForm.dataset.createdPlan=plan.id;const uploaded=lessonAttachments._uploaded??=new Set();for(const file of files){if(uploaded.has(file))continue;const multipart=new FormData();multipart.append("file",file);await request(`/api/v1/units/${currentUnit}/lesson-plans/${plan.id}/attachments`,{method:"POST",body:multipart});uploaded.add(file);}await request(`/api/v1/units/${currentUnit}/lesson-plans/${plan.id}/submit`,{method:"POST",body:"{}"});saved(lessonForm);lessonDialog?.close();toast(files.length?`Planejamento salvo com ${files.length} arquivo(s).`:"Planejamento salvo.");pendingFormView=null;lastFormView=null;location.hash=lessonRoute({date:params().get("date")});await render();}catch(error){reportError(error);}};
  const planAction=async(id,action,body={},successMessage="Planejamento atualizado.")=>{try{await request(`/api/v1/units/${currentUnit}/lesson-plans/${id}/${action}`,{method:"POST",body:JSON.stringify(body)});toast(successMessage);await render();}catch(error){reportError(error);}};
  document.querySelectorAll("[data-submit-plan]").forEach(button=>button.onclick=()=>planAction(button.dataset.submitPlan,"submit"));
  document.querySelectorAll("[data-start-review]").forEach(button=>button.onclick=()=>planAction(button.dataset.startReview,"start-review",{},"Análise iniciada."));
  document.querySelectorAll("[data-approve-plan]").forEach(button=>button.onclick=async()=>{const comment=await confirmActionDialog({title:"Aprovar planejamento",message:"Registre um comentário sobre a aprovação.",confirmLabel:"Aprovar planejamento",reason:"Comentário da aprovação",requiredReason:false,primary:true,lesson:true});if(comment!==null)await planAction(button.dataset.approvePlan,"approve",{comment});});
  document.querySelectorAll("[data-return-plan]").forEach(button=>button.onclick=async()=>{const comment=await confirmActionDialog({title:"Devolver planejamento",message:"Informe ao educador os ajustes necessários neste planejamento.",confirmLabel:"Devolver planejamento",reason:"Comentário de devolução",requiredReason:true,primary:true,lesson:true});if(comment!==null)await planAction(button.dataset.returnPlan,"return",{comment});});
  document.querySelectorAll("[data-comment-plan]").forEach(button=>button.onclick=async()=>{const comment=await confirmActionDialog({title:"Comentar planejamento",message:"Registre uma orientação no histórico da revisão.",confirmLabel:"Salvar comentário",reason:"Comentário da revisão",requiredReason:true,primary:true,lesson:true});if(comment!==null)await planAction(button.dataset.commentPlan,"comment",{comment});});
  document.querySelectorAll("[data-copy-plan]").forEach(button=>button.onclick=()=>{const title=prompt("Título da cópia:","Cópia do planejamento");if(title)planAction(button.dataset.copyPlan,"copy",{title});});
  const calendarDialog=$("#calendar-dialog");
  if(calendarDialog){
    const calendarForm=$("#calendar-form");
    const eventRows=$("#calendar-event-rows");
    const typeLabels={EVENTO:"Evento",FERIADO:"Feriado",RECESSO:"Recesso",AULA:"Aula",AVALIACAO:"Avaliação",REUNIAO:"Reunião"};
    let calendarEvents=[];
    let editingEvent=-1;
    const today=()=>{const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;};
    const addButton=calendarForm.querySelector("[data-add-calendar-event]");
    const renderEvents=()=>{
      eventRows.innerHTML=calendarEvents.length?calendarEvents.map((event,index)=>`<tr><td>${esc(event.date)}</td><td>${esc(event.title)}</td><td>${esc(typeLabels[event.type]||event.type)}</td><td class="row-actions"><button type="button" class="icon-action" data-edit-calendar-event="${index}" aria-label="Editar evento ${esc(event.title)}" title="Editar">${icons.edit}</button><button type="button" class="icon-action danger" data-delete-calendar-event="${index}" aria-label="Excluir evento ${esc(event.title)}" title="Excluir">${icons.trash}</button></td></tr>`).join(""):'<tr><td colspan="4" class="empty-state">Nenhum evento adicionado.</td></tr>';
    };
    const resetEventForm=()=>{
      calendarForm.elements.eventDate.value=today();
      calendarForm.elements.eventTitle.value="";
      calendarForm.elements.eventType.value="EVENTO";
      editingEvent=-1;
      if(addButton){addButton.innerHTML=icons.plus;addButton.setAttribute("aria-label","Adicionar evento");addButton.title="Adicionar evento";}
      calendarForm.elements.eventTitle.focus({preventScroll:true});
    };
    const addEvent=()=>{
      const date=calendarForm.elements.eventDate.value;
      const title=calendarForm.elements.eventTitle.value.trim();
      const type=calendarForm.elements.eventType.value;
      if(!date||!title||!type){toast("Preencha data, nome e tipo do evento.");return;}
      if(editingEvent>=0)calendarEvents[editingEvent]={date,title,type};
      else calendarEvents.push({date,title,type});
      renderEvents();
      resetEventForm();
    };
    const openCalendar=(calendar=null)=>{
      calendarForm.reset();
      calendarForm.dataset.calendar=calendar?.id||"";
      calendarForm.elements.name.value=calendar?.name||"";
      calendarForm.elements.startsOn.value=calendar?.startsOn||"";
      calendarForm.elements.endsOn.value=calendar?.endsOn||"";
      if(calendar?.year)calendarForm.elements.year.value=String(calendar.year);
      calendarEvents=(calendar?.events||[]).map(event=>({date:event.date,title:event.title,type:event.type||"EVENTO"}));
      renderEvents();
      resetEventForm();
      const title=calendarDialog.querySelector("#calendar-dialog-title");
      if(title)title.textContent=calendar?"Editar calendário":"Novo calendário";
      const description=calendarDialog.querySelector("#calendar-dialog-description");
      if(description)description.textContent=calendar?"Atualize o período letivo e os eventos registrados.":"Organize o período letivo e os eventos importantes.";
      const submit=calendarDialog.querySelector("#calendar-submit");
      if(submit)submit.textContent=calendar?"Salvar alterações":"Salvar calendário";
      showRoutedDialog(calendarDialog,"modal",calendar?`editar-calendario-${calendar.id}`:"novo-calendario");
      calendarForm.elements.name.focus({preventScroll:true});
    };
    app.querySelectorAll("[data-open-calendar]").forEach(button=>button.onclick=()=>openCalendar());
    app.querySelectorAll("[data-edit-calendar]").forEach(button=>button.onclick=()=>openCalendar((window.academicCalendars||[]).find(item=>item.id===Number(button.dataset.editCalendar))));
    app.querySelectorAll("[data-close-calendar]").forEach(button=>button.onclick=()=>calendarDialog.close());
    addButton?.addEventListener("click",addEvent);
    calendarForm.elements.eventTitle.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();addEvent();}});
    eventRows.addEventListener("click",event=>{
      const edit=event.target.closest("[data-edit-calendar-event]");
      const remove=event.target.closest("[data-delete-calendar-event]");
      if(edit){const index=Number(edit.dataset.editCalendarEvent);const item=calendarEvents[index];if(!item)return;calendarForm.elements.eventDate.value=item.date;calendarForm.elements.eventTitle.value=item.title;calendarForm.elements.eventType.value=item.type;editingEvent=index;if(addButton){addButton.innerHTML=icons.check;addButton.setAttribute("aria-label","Salvar evento");addButton.title="Salvar evento";}calendarForm.elements.eventTitle.focus({preventScroll:true});return;}
      if(remove){calendarEvents.splice(Number(remove.dataset.deleteCalendarEvent),1);renderEvents();}
    });
    calendarForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(calendarForm));if(!String(raw.name||"").trim()){toast("Informe o nome do calendário.");return;}const id=calendarForm.dataset.calendar;await request(`/api/v1/units/${currentUnit}/academic/calendars${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:JSON.stringify({year:Number(raw.year),name:raw.name,startsOn:raw.startsOn||null,endsOn:raw.endsOn||null,events:calendarEvents})});calendarDialog.close();toast("Calendário salvo.");await render();}catch(error){reportError(error);}};
    app.querySelectorAll("[data-delete-calendar]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Excluir calendário",message:`Excluir <strong>${esc(button.dataset.name||"")}</strong>? Os eventos vinculados a este período serão removidos.`,closable:false,compact:true}))return;try{await request(`/api/v1/units/${currentUnit}/academic/calendars/${button.dataset.deleteCalendar}`,{method:"DELETE"});toast("Calendário excluído.");await render();}catch(error){reportError(error);}});
  }
  const scheduleDialog=$("#schedule-dialog");
  if(scheduleDialog){
    const scheduleForm=$("#schedule-form");
    const openSchedule=(schedule=null)=>{
      scheduleForm.reset();
      scheduleForm.dataset.schedule=schedule?.id||"";
      scheduleForm.elements.classId.value=schedule?.classId?String(schedule.classId):scheduleForm.elements.classId.options[0]?.value||"";
      scheduleForm.elements.subjectId.value=schedule?.subjectId?String(schedule.subjectId):"";
      scheduleForm.elements.weekday.value=String(schedule?.weekday||1);
      scheduleForm.elements.startsAt.value=schedule?.startsAt||"08:00";
      scheduleForm.elements.endsAt.value=schedule?.endsAt||"09:00";
      scheduleForm.elements.room.value=schedule?.room||"";
      enhanceSubjectPicker(scheduleDialog);
      scheduleForm.elements.classId.dispatchEvent(new Event("change",{bubbles:true}));
      if(schedule?.subjectId)scheduleForm.elements.subjectId.value=String(schedule.subjectId);
      const title=scheduleDialog.querySelector("#schedule-dialog-title");
      if(title)title.textContent=schedule?"Editar horário":"Novo horário";
      showRoutedDialog(scheduleDialog,"modal",schedule?`editar-horario-${schedule.id}`:"novo-horario");
      scheduleForm.elements.classId.focus({preventScroll:true});
    };
    app.querySelectorAll("[data-open-schedule]").forEach(button=>button.onclick=()=>openSchedule());
    app.querySelectorAll("[data-edit-schedule]").forEach(button=>button.onclick=()=>openSchedule((window.academicSchedules||[]).find(item=>item.id===Number(button.dataset.editSchedule))));
    app.querySelectorAll("[data-close-schedule]").forEach(button=>button.onclick=()=>scheduleDialog.close());
    scheduleForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(scheduleForm));const id=scheduleForm.dataset.schedule;await request(`/api/v1/units/${currentUnit}/academic/schedules${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:JSON.stringify({...raw,classId:Number(raw.classId),subjectId:Number(raw.subjectId),weekday:Number(raw.weekday),room:String(raw.room||"").trim()})});scheduleDialog.close();toast("Horário salvo.");await render();}catch(error){reportError(error);}};
    app.querySelectorAll("[data-delete-schedule]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Excluir horário",message:"Confirme a remoção deste horário do calendário.",confirmLabel:"Excluir horário"}))return;try{await request(`/api/v1/units/${currentUnit}/academic/schedules/${button.dataset.deleteSchedule}`,{method:"DELETE"});toast("Horário excluído.");await render();}catch(error){reportError(error);}});
  }
  const lessonRecordDialog=$("#lesson-record-dialog");
  const lessonRecordForm=$("#lesson-record-form");
  const lessonRecordDateFilter=$("#lesson-record-date-filter");
  if (lessonRecordDateFilter) lessonRecordDateFilter.onchange = () => {
    const query = new URLSearchParams();
    const mobile = mobileRouteScope();
    if (!mobile) query.set("tab","registros");
    for (const [key, value] of new FormData(lessonRecordDateFilter)) if (value) query.set(key, value);
    location.hash = (mobile ? "registros" : "aulas") + (query.size ? `?${query}` : "");
  };
  const openLessonRecord=(record=null)=>{
    if(!lessonRecordDialog||!lessonRecordForm)return;
    lessonRecordForm.reset();
    lessonRecordForm.dataset.edit=record?.id||"";
    const title=lessonRecordDialog.querySelector("#lesson-record-title");
    const submit=lessonRecordForm.querySelector('button[type="submit"]');
    if(title)title.textContent=record?"Editar aula realizada":"Registrar aula realizada";
    if(submit)submit.textContent=record?"Salvar alterações":"Registrar aula";
    if(record){
      for(const name of ["planId","classId","subjectId","teacherId","date","content","activities"]){
        const control=lessonRecordForm.querySelector(`[name="${name}"]`);
        if(!control)continue;
        control.value=record[name]==null?"":String(record[name]);
      }
      lessonRecordForm.querySelector('[name="homework"]').value=record.homeworkText||"";
    }else{
      const date=lessonRecordDateFilter?.elements.date.value||"";
      if(date)lessonRecordForm.querySelector('[name="date"]').value=date;
    }
    showRoutedDialog(lessonRecordDialog,"modal",record?`editar-registro-${record.id}`:"novo-registro");
    lessonRecordForm.querySelector('[name="date"]')?.focus({preventScroll:true});
  };
  if(lessonRecordDialog&&lessonRecordForm){
    app.querySelectorAll("[data-open-record]").forEach(button=>button.onclick=()=>openLessonRecord());
    app.querySelectorAll("[data-edit-record]").forEach(button=>button.onclick=()=>openLessonRecord((window.lessonRecords||[]).find(item=>item.id===Number(button.dataset.editRecord))));
    app.querySelectorAll("[data-close-record]").forEach(button=>button.onclick=()=>lessonRecordDialog.close());
  }
  if(lessonRecordForm)lessonRecordForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(lessonRecordForm));const payload={...raw,planId:raw.planId?Number(raw.planId):null,classId:Number(raw.classId),subjectId:raw.subjectId?Number(raw.subjectId):null,teacherId:raw.teacherId?Number(raw.teacherId):null};const editing=lessonRecordForm.dataset.edit;await request(`/api/v1/units/${currentUnit}/lesson-records${editing?`/${editing}`:""}`,{method:editing?"PUT":"POST",body:JSON.stringify(payload)});saved(lessonRecordForm);lessonRecordDialog?.close();pendingFormView=null;lastFormView=null;toast(editing?"Aula atualizada.":"Aula registrada.");await render();}catch(error){reportError(error);}};
  document.querySelectorAll("[data-add-homework]").forEach(button=>button.onclick=async()=>{const title=prompt("Título da tarefa:");if(!title)return;const description=prompt("Descrição (opcional):")||"";try{await request(`/api/v1/units/${currentUnit}/lesson-records/${button.dataset.addHomework}/homework`,{method:"POST",body:JSON.stringify({title,description,dueOn:null})});toast("Tarefa adicionada.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-add-occurrence]").forEach(button=>button.onclick=async()=>{const description=prompt("Descrição da ocorrência:");if(!description)return;try{await request(`/api/v1/units/${currentUnit}/lesson-records/${button.dataset.addOccurrence}/occurrences`,{method:"POST",body:JSON.stringify({description,severity:"BAIXA"})});toast("Ocorrência registrada.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-delete-record]").forEach(button=>button.onclick=async()=>{if(!confirm("Excluir este registro de aula?"))return;try{await request(`/api/v1/units/${currentUnit}/lesson-records/${button.dataset.deleteRecord}`,{method:"DELETE"});toast("Registro excluído.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-delete-plan]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Excluir planejamento",message:"O planejamento e seu histórico serão removidos da unidade. Esta ação não pode ser desfeita.",confirmLabel:"Excluir planejamento",lesson:true}))return;try{await request(`/api/v1/units/${currentUnit}/lesson-plans/${button.dataset.deletePlan}`,{method:"DELETE"});toast("Planejamento excluído.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-delete-plan-attachment]").forEach(button=>button.onclick=async()=>{if(!confirm(`Excluir o arquivo "${button.dataset.name}"?`))return;try{await request(`/api/v1/units/${currentUnit}/lesson-plans/${button.dataset.plan}/attachments/${button.dataset.deletePlanAttachment}`,{method:"DELETE"});toast("Arquivo removido.");await render();}catch(error){reportError(error);}});
  const eventForm=$("#event-form");
  const eventDialog=$("#event-dialog");
  const checklistItems=()=>String(eventForm?.elements.checklist?.value||"").split("\n").filter(item=>item.trim()).length;
  const updateChecklistCount=()=>{const count=eventDialog?.querySelector(".event-checklist-count");if(count){const items=checklistItems();count.textContent=`${items} ${items===1?"item":"itens"}`;}};
  const openEventDialog=(item=null)=>{
    if(!eventForm||!eventDialog)return;
    clearFormFields(eventForm);
    eventForm.dataset.event=item?.id||"";
    eventDialog.querySelector("#event-dialog-title").textContent=item?"Editar evento":"Criar evento";
    eventDialog.querySelector("#event-dialog-description").textContent=item?"Atualize as informações do evento.":"Registre a data, o local e os detalhes da atividade.";
    eventForm.querySelector('button[type="submit"]').textContent=item?"Salvar evento":"Criar evento";
    if(item){for(const name of ["title","description","startsAt","endsAt","location","status","checklist"]){const control=eventForm.elements[name];if(!control)continue;control.value=name==="startsAt"||name==="endsAt"?localDateTime(item[name]):item[name]??"";}}
    updateChecklistCount();showRoutedDialog(eventDialog,"modal",item?`editar-evento-${item.id}`:"novo-evento");eventForm.elements.title?.focus({preventScroll:true});
  };
  if(eventDialog&&eventForm){
    app.querySelectorAll("[data-open-event]").forEach(button=>button.onclick=()=>openEventDialog());
    app.querySelectorAll("[data-edit-event]").forEach(button=>button.onclick=()=>openEventDialog((window.events||[]).find(item=>item.id===Number(button.dataset.editEvent))));
    app.querySelectorAll("[data-close-event]").forEach(button=>button.onclick=()=>eventDialog.close());
    eventForm.elements.checklist?.addEventListener("input",updateChecklistCount);
    if(eventForm.dataset.event)openEventDialog((window.events||[]).find(item=>item.id===Number(eventForm.dataset.event)));
  }
  if(eventForm)eventForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(eventForm));const payload={...raw,startsAt:raw.startsAt||null,endsAt:raw.endsAt||null};const id=eventForm.dataset.event;await request(`/api/v1/units/${currentUnit}/events${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:JSON.stringify(payload)});saved(eventForm);eventDialog?.close();pendingFormView=null;lastFormView=null;toast("Evento salvo.");if(location.hash==="#eventos")await render();else location.hash="eventos";}catch(error){reportError(error);}};
  document.querySelectorAll("[data-delete-event]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Excluir evento",message:`Excluir <strong>${esc(button.dataset.name||"este evento")}</strong>? Os itens do checklist vinculados também serão removidos.`,closable:false,compact:true}))return;try{await request(`/api/v1/units/${currentUnit}/events/${button.dataset.deleteEvent}`,{method:"DELETE"});toast("Evento excluído.");await render();}catch(error){reportError(error);}});
  const galleryForm=$("#gallery-form");
  const galleryDialog=$("#gallery-dialog");
  const openGalleryDialog=(item=null)=>{if(!galleryForm||!galleryDialog)return;clearFormFields(galleryForm);galleryForm.dataset.gallery=item?.id||"";galleryForm.elements.title.value=item?.title||"";galleryForm.elements.eventId.value=item?.eventId||params().get("eventId")||"";galleryForm.elements.eventDate.value=item?.eventDate||"";galleryForm.elements.mediaType.value=item?.mediaType||"IMAGE";galleryForm.elements.description.value=item?.description||"";galleryForm.elements.url.value=item?.url||"";galleryDialog.querySelector("#gallery-dialog-title").textContent=item?"Editar mídia":"Adicionar mídia";galleryDialog.querySelector(".gallery-dialog-heading small").textContent=item?"Atualize as informações ou substitua o arquivo publicado.":"Publique imagens e vídeos na galeria da unidade.";galleryForm.querySelector('[type="submit"]').textContent=item?"Salvar alterações":"Adicionar à galeria";galleryForm.querySelector(".gallery-edit-source").hidden=!item;showRoutedDialog(galleryDialog,"modal",item?`editar-midia-${item.id}`:"nova-midia");galleryForm.elements.title?.focus({preventScroll:true});};
  if(galleryDialog&&galleryForm){
    app.querySelectorAll("[data-open-gallery]").forEach(button=>button.onclick=()=>openGalleryDialog());
    app.querySelectorAll("[data-edit-gallery]").forEach(button=>button.onclick=()=>openGalleryDialog((window.galleryItems||[]).find(item=>item.id===Number(button.dataset.editGallery))));
    app.querySelectorAll("[data-close-gallery]").forEach(button=>button.onclick=()=>galleryDialog.close());
    galleryForm.elements.file?.addEventListener("change",()=>{const file=galleryForm.elements.file.files?.[0];if(file)galleryForm.elements.mediaType.value=file.type.startsWith("video/")?"VIDEO":"IMAGE";});
  }
  if(galleryForm)galleryForm.onsubmit=async event=>{event.preventDefault();try{const id=galleryForm.dataset.gallery;const data=new FormData(galleryForm);if(!data.get("eventId"))data.delete("eventId");if(!data.get("url")&&!id)data.delete("url");if(!data.get("file")?.size)data.delete("file");await request(`/api/v1/units/${currentUnit}/gallery${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:data});saved(galleryForm);galleryDialog?.close();pendingFormView=null;lastFormView=null;toast(id?"Mídia atualizada.":"Mídia adicionada.");await render();}catch(error){reportError(error);}};
  app.querySelectorAll("[data-view-media]").forEach(button => {
    button.onclick = () => openGalleryViewer(button);
    button.closest(".gallery-card").querySelector("strong").onclick = button.onclick;
  });
  const galleryFilter=$("#gallery-event-filter");
  const galleryFilterForm=$("#gallery-event-filter-form");
  const applyGalleryFilter=()=>{
    const inCalendarTab=currentRouteKey()==="calendario"&&params().get("tab")==="gallery";
    const query=new URLSearchParams();
    if(inCalendarTab)query.set("tab","gallery");
    if(galleryFilter?.value)query.set("eventId",galleryFilter.value);
    location.hash=`${inCalendarTab?"calendario":"galeria"}${query.toString()?`?${query}`:""}`;
  };
  if(galleryFilter)galleryFilter.onchange=applyGalleryFilter;
  if(galleryFilterForm)galleryFilterForm.onsubmit=event=>{event.preventDefault();applyGalleryFilter();};
  document.querySelectorAll("[data-delete-gallery]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Remover mídia",message:"A mídia será removida da galeria da unidade.",confirmLabel:"Remover mídia",gallery:true}))return;try{await request(`/api/v1/units/${currentUnit}/gallery/${button.dataset.deleteGallery}`,{method:"DELETE"});toast("Mídia removida.");await render();}catch(error){reportError(error);}});
  const resetForm=$("#reset-form");
  if(resetForm){const submit=resetForm.querySelector('button[type="submit"]');const phrase=resetForm.elements.confirmation;const acknowledgement=resetForm.elements.acknowledge;const sync=()=>{submit.disabled=phrase.value!=="RESETAR"||!acknowledgement.checked;};phrase.addEventListener("input",sync);acknowledgement.addEventListener("change",sync);resetForm.onsubmit=async event=>{event.preventDefault();if(phrase.value!=="RESETAR"||!acknowledgement.checked)return;if(!confirm("ALERTA FINAL: isso apagará permanentemente os dados operacionais de TODAS as unidades. Esta ação não pode ser desfeita. Continuar?"))return;try{await request("/api/v1/access/maintenance/reset",{method:"POST",body:JSON.stringify({confirmation:phrase.value})});auth=null;location.hash="entrar";toast("Reset concluído. A sessão foi encerrada.");await render();}catch(error){reportError(error);}};}
  app.querySelectorAll("[data-end-profile-session]").forEach(button=>button.onclick=async()=>{
    const dialogLabel=button.getAttribute("aria-label");
    if(!await confirmActionDialog({title:"Encerrar sessão?",message:esc(dialogLabel),confirmLabel:"Encerrar sessão",cancelLabel:"Manter sessão",admin:true}))return;
    if(button.dataset.sessionCurrent==="true"){await logout();return;}
    try{
      await request(`/api/v1/auth/me/sessions/${encodeURIComponent(button.dataset.endProfileSession)}`,{method:"DELETE"});
      toast("Sessão encerrada.");
      await render();
    }catch(error){reportError(error);}
  });
  const profileForm=$("#profile-form");
  if(profileForm){
    let timer, saving=false, revision=0;
    const status=$("#profile-save-status");
    const save=async()=>{
      if(saving||!profileForm.isConnected||!profileForm.checkValidity())return;
      saving=true;
      const committing=revision;
      const raw=Object.fromEntries(new FormData(profileForm));
      status.textContent="Salvando…";
      try{
        auth=await request("/api/v1/auth/me",{method:"PUT",body:JSON.stringify({name:raw.name,phone:raw.phone||"",birth:raw.birth||null})});
        const identity=$(".my-profile-identity h2");
        if(identity)identity.textContent=auth.name;
        if(committing===revision){saved(profileForm);status.textContent="Informações salvas.";}
      }catch(error){status.textContent="Falha ao salvar.";reportError(error);}
      finally{saving=false;if(committing!==revision)void save();}
    };
    profileForm.oninput=()=>{revision++;clearTimeout(timer);timer=setTimeout(save,450);};
    profileForm.onsubmit=event=>{event.preventDefault();clearTimeout(timer);void save();};
  }
  const profilePhotoTrigger=$("#profile-photo-trigger");
  const profilePhotoInput=$("#profile-photo-input");
  if(profilePhotoTrigger&&profilePhotoInput)profilePhotoTrigger.onclick=()=>profilePhotoInput.click();
  if(profilePhotoInput)profilePhotoInput.onchange=async()=>{
    const file=profilePhotoInput.files?.[0];
    if(!file)return;
    try{await uploadPhoto("/api/v1/auth/me/photo",file);if(auth)auth.hasPhoto=true;toast("Foto do perfil atualizada.");await render();}
    catch(error){reportError(error);}
    finally{profilePhotoInput.value="";}
  };
  const removeProfilePhoto=$("#remove-profile-photo");
  if(removeProfilePhoto)removeProfilePhoto.onclick=async()=>{try{await request("/api/v1/auth/me/photo",{method:"DELETE"});if(auth)auth.hasPhoto=false;toast("Foto removida.");await render();}catch(error){reportError(error);}};
  const studentForm=$("#student-form");
  const editingStudentForm=Boolean(studentForm?.dataset.student);
  const studentAutosaveStatus=$("#student-autosave-status");
  let studentAutosaveTimer=null;
  let studentAutosaveRevision=0;
  let studentAutosaveInFlight=false;
  let studentAutosaveQueued=false;
  const setStudentAutosaveStatus=(message,state="saved")=>{
    if(!studentAutosaveStatus)return;
    studentAutosaveStatus.dataset.state=state;
    const save=studentForm.querySelector("[data-save-participant]");
    if(save)save.disabled=state==="saved"||state==="saving";
    const label=studentAutosaveStatus.querySelector("span");
    if(label)label.textContent=message;
  };
  const uploadStudentPhotoChanges=async(detail,photos,otherRelationship)=>{
    for(const [field,path] of [["photo",`/api/v1/units/${currentUnit}/students/${detail.student.id}/photo`]]){
      const file=photos[field];
      if(!file?.size)continue;
      await uploadPhoto(path,file);
      const input=studentForm.querySelector(`[name="${field}"]`);
      if(input?.files?.[0]===file)input.value="";
    }
    for(const [relationship,field] of [["Mãe","motherPhoto"],["Pai","fatherPhoto"],[otherRelationship,"otherPhoto"]]){
      const file=photos[field];
      if(!file?.size)continue;
      const guardian=(detail.guardians||[]).find(item=>item.relationship===relationship);
      if(!guardian)continue;
      await uploadPhoto(`/api/v1/units/${currentUnit}/people/${guardian.id}/photo`,file);
      const input=studentForm.querySelector(`[name="${field}"]`);
      if(input?.files?.[0]===file)input.value="";
    }
  };
  const persistStudentForm=async()=>{
    if(!studentForm||!editingStudentForm)return false;
    clearTimeout(studentAutosaveTimer);
    if(studentAutosaveInFlight){studentAutosaveQueued=true;return false;}
    if(!String(studentForm.elements.name.value||"").trim()){
      setStudentAutosaveStatus("Informe o nome do aluno para salvar.","pending");
      return false;
    }
    const revision=studentAutosaveRevision;
    const raw=Object.fromEntries(new FormData(studentForm));
    const photos={photo:raw.photo,motherPhoto:raw.motherPhoto,fatherPhoto:raw.fatherPhoto,otherPhoto:raw.otherPhoto};
    for(const field of Object.keys(photos))delete raw[field];
    studentAutosaveInFlight=true;
    setStudentAutosaveStatus("Salvando alterações…","saving");
    try{
      const id=studentForm.dataset.student;
      const detail=await request(`/api/v1/units/${currentUnit}/students/${id}`,{method:"PUT",body:JSON.stringify(buildStudentPayload(raw))});
      await uploadStudentPhotoChanges(detail,photos,String(raw.otherRelationship||"").trim());
      if(revision===studentAutosaveRevision){
        saved(studentForm);
        document.querySelectorAll(".operation-error").forEach(node=>node.remove());
        setStudentAutosaveStatus("Salvo automaticamente","saved");
      }
      return true;
    }catch(error){
      reportError(error);
      setStudentAutosaveStatus("Não foi possível salvar. Edite para tentar novamente.","error");
      return false;
    }finally{
      studentAutosaveInFlight=false;
      if(studentAutosaveQueued||revision!==studentAutosaveRevision){
        studentAutosaveQueued=false;
        clearTimeout(studentAutosaveTimer);
        studentAutosaveTimer=setTimeout(persistStudentForm,250);
      }
    }
  };
  const scheduleStudentAutosave=()=>{
    if(!editingStudentForm)return;
    studentAutosaveRevision+=1;
    dirtyForms.add(studentForm);
    setStudentAutosaveStatus("Alterações pendentes","pending");
    clearTimeout(studentAutosaveTimer);
    studentAutosaveTimer=setTimeout(persistStudentForm,700);
  };
  const flushStudentAutosave=async()=>{
    if(!editingStudentForm||!dirtyForms.has(studentForm))return true;
    clearTimeout(studentAutosaveTimer);
    while(studentAutosaveInFlight)await new Promise(resolve=>setTimeout(resolve,40));
    return dirtyForms.has(studentForm)?persistStudentForm():true;
  };
  if(studentForm){
    if(editingStudentForm){
      if(mobileRouteScope()){
        const actions=document.createElement("div");
        actions.className="actions participant-save-actions";
        actions.innerHTML='<button type="button" data-save-participant disabled>Salvar</button>';
        actions.prepend(studentAutosaveStatus);
        studentForm.append(actions);
        actions.querySelector("button").onclick=flushStudentAutosave;
      }
      studentForm.addEventListener("input",scheduleStudentAutosave);
      studentForm.addEventListener("change",scheduleStudentAutosave);
    }
    studentForm.onsubmit=async event=>{event.preventDefault();
      if(editingStudentForm){await persistStudentForm();return;}
      try{
        const raw=Object.fromEntries(new FormData(studentForm));
        const photos={photo:raw.photo,motherPhoto:raw.motherPhoto,fatherPhoto:raw.fatherPhoto,otherPhoto:raw.otherPhoto};
        for(const field of Object.keys(photos))delete raw[field];
        const detail=await request(`/api/v1/units/${currentUnit}/students`,{method:"POST",body:JSON.stringify(buildStudentPayload(raw))});
        await uploadStudentPhotoChanges(detail,photos,String(raw.otherRelationship||"").trim());
        saved(studentForm);toast("Participante cadastrado.");navigateRoute("alunos",new URLSearchParams({student:String(detail.student.id)}));await render();
      }catch(error){reportError(error);}
    };
  }
  const studentCreateDialog=$("#student-create-dialog");
  const studentCreateForm=$("#student-create-form");
  const openStudentCreate=()=>{if(!studentCreateDialog||studentCreateDialog.open)return;studentCreateForm?.reset();showRoutedDialog(studentCreateDialog,"new","1");studentCreateForm?.querySelector('[name="name"]')?.focus({preventScroll:true});};
  app.querySelector("[data-open-student-create]")?.addEventListener("click",openStudentCreate);
  if(studentCreateDialog&&studentCreateForm){
    studentCreateDialog.querySelector("[data-close-student-create]")?.addEventListener("click",()=>studentCreateDialog.close());
    studentCreateDialog.addEventListener("close",()=>dirtyForms.delete(studentCreateForm));
    if(params().get("new")==="1")openStudentCreate();
    studentCreateForm.onsubmit=async event=>{event.preventDefault();try{
      const raw=Object.fromEntries(new FormData(studentCreateForm));
      const created=await request(`/api/v1/units/${currentUnit}/students`,{method:"POST",body:JSON.stringify({name:String(raw.name||"").trim(),birth:raw.birth||null,phone:raw.phone||""})});
      saved(studentCreateForm);clearDialogRoute(studentCreateDialog);studentCreateDialog.close();toast("Participante cadastrado. Complete os dados na ficha.");
      navigateRoute("alunos",new URLSearchParams({student:String(created.student.id)}));await render();
    }catch(error){reportError(error);}};
  }
  const preEnrollmentForm=$("#pre-enrollment-form"); if(preEnrollmentForm)preEnrollmentForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(preEnrollmentForm));const application=await request(`/api/v1/units/${currentUnit}/students/${preEnrollmentForm.dataset.student}/pre-enrollment`,{method:"POST",body:JSON.stringify({year:Number(raw.year),desiredClass:raw.desiredClass?Number(raw.desiredClass):null,notes:raw.notes||""})});saved(preEnrollmentForm);toast(`Pré-matrícula registrada para ${application.yearName||"o próximo ano"}.`);await render();}catch(error){reportError(error);}};
  const applicationDialog=$("#application-dialog");
  const applicationForm=$("#application-form");
  if(applicationForm){
    const nameInput=applicationForm.elements.name;
    const cpfInput=applicationForm.elements.cpf;
    const refresh=field=>{
      if(applicationSelectedStudent)clearApplicationStudent(applicationForm);
      clearTimeout(applicationSearchTimer);
      const term=field==="cpf"?onlyDigits(cpfInput.value):nameInput.value.trim();
      const token=++applicationLookupToken;
      const enough=field==="cpf"?term.length>=3:term.length>=2;
      if(!enough){applicationStudentResults=[];renderApplicationStudentOptions([],field);const status=applicationForm.querySelector("#application-search-status");if(status)status.textContent=term?field==="cpf"?"Digite ao menos 3 números do CPF para buscar.":"Digite ao menos 2 letras para buscar.":"";return;}
      applicationSearchTimer=setTimeout(async()=>{
        try{
          const results=await searchApplicationStudents(term);
          if(token!==applicationLookupToken||!applicationDialog?.open)return;
          applicationStudentResults=results.slice(0,12);renderApplicationStudentOptions(applicationStudentResults,field);
          if(!applicationStudentResults.length){const status=applicationForm.querySelector("#application-search-status");if(status)status.textContent="Nenhum aluno encontrado com esse dado.";}
        }catch{
          if(token!==applicationLookupToken||!applicationDialog?.open)return;
          applicationStudentResults=[];renderApplicationStudentOptions([],field);
          const status=applicationForm.querySelector("#application-search-status");
          if(status)status.textContent="Não foi possível consultar os alunos. Verifique sua conexão ou permissão de acesso.";
        }
      },220);
    };
    nameInput.addEventListener("input",()=>refresh("name"));
    cpfInput.addEventListener("input",()=>refresh("cpf"));
    applicationForm.querySelectorAll(".application-results").forEach(resultsHost=>resultsHost.onclick=async event=>{
      const button=event.target.closest("[data-application-student]");
      if(!button)return;
      const field=button.dataset.searchField;
      const term=field==="cpf"?onlyDigits(cpfInput.value):nameInput.value.trim();
      const token=++applicationLookupToken;
      await loadApplicationStudent(applicationForm,Number(button.dataset.applicationStudent),token,term,field,true);
    });
    applicationForm.elements.year.onchange=()=>updateApplicationClasses(applicationForm);
    applicationForm.elements.desiredGroup.onchange=()=>syncApplicationSections(applicationForm);
    app.querySelector("[data-new-application]")?.addEventListener("click",()=>{
      applicationForm.reset();applicationLookupToken+=1;applicationSelectedStudent=null;applicationStudentResults=[];renderApplicationStudentOptions([],"name");
      const studentFields = applicationForm.querySelector(".application-student-grid");
      const processFields = applicationForm.querySelector(".application-process-grid");
      const submitActions = applicationForm.querySelector(".application-submit-actions");
      if (window.matchMedia("(min-width: 1100px)").matches) {
        processFields.before(studentFields);
        applicationForm.append(submitActions);
      } else {
        studentFields.before(processFields);
        studentFields.append(submitActions);
      }
      updateApplicationClasses(applicationForm);if(applicationDialog)showRoutedDialog(applicationDialog,"modal","nova-inscricao");
    });
    app.querySelectorAll("[data-close-application]").forEach(button=>button.onclick=()=>applicationDialog?.close());
    applicationDialog?.addEventListener("close",()=>{clearApplicationStudent(applicationForm);applicationStudentResults=[];renderApplicationStudentOptions([],"name");});
    applicationForm.onsubmit=async event=>{
      event.preventDefault();
      try{
        const raw=Object.fromEntries(new FormData(applicationForm));
        const year=Number(raw.year);
        const group=String(raw.desiredGroup||"");
        const section=String(raw.desiredSection||"");
        const candidates=(window.applicationClasses||[]).filter(item=>item.year===year&&applicationGroupName(item)===group&&(!section||item.section===section));
        if(!candidates.length)throw new Error("Selecione a turma e a classe.");
        const payload={year,desiredClass:candidates[0].id,kind:raw.kind,origin:raw.origin||"",student:{name:raw.name,cpf:raw.cpf}};
        if(applicationSelectedStudent)payload.studentId=applicationSelectedStudent.student.id;
        await request(`/api/v1/units/${currentUnit}/enrollment-applications`,{method:"POST",body:JSON.stringify(payload)});
        saved(applicationForm);applicationDialog?.close();toast("Inscrição recebida.");await render();
      }catch(error){reportError(error);}
    };
    updateApplicationClasses(applicationForm);
  }
  const documentForm=$("#document-form");
  if (documentForm?.elements.cameraFile) {
    const {file, cameraFile} = documentForm.elements;
    const selectFile = (current, alternate) => {
      if (current.files.length) {
        alternate.value = "";
        syncFileControl(alternate);
      }
      file.required = !cameraFile.files.length;
      file.closest(".file-field").querySelector("[data-file-label]").textContent = file.required ? "Arquivo *" : "Arquivo";
    };
    file.addEventListener("change", () => selectFile(file, cameraFile));
    cameraFile.addEventListener("change", () => selectFile(cameraFile, file));
  }
  if(documentForm)documentForm.onsubmit=async event=>{event.preventDefault();try{const raw=new FormData(documentForm);const student=Number(raw.get("student")||documentForm.dataset.student);if(!student)throw new Error("Selecione um participante antes de anexar.");const cameraFile=raw.get("cameraFile");const file=cameraFile?.size?cameraFile:raw.get("file");if(!file?.size)throw new Error("Escolha um arquivo ou tire uma foto para continuar.");if(file.size>10*1024*1024)throw new Error("O limite é 10 MB por arquivo. Envie um arquivo menor.");const multipart=new FormData();multipart.append("data",new Blob([JSON.stringify({documentType:raw.get("documentType"),displayName:raw.get("displayName"),status:raw.get("status"),returnedOn:null,notes:raw.get("notes")||"",enrollment:null})],{type:"application/json"}));multipart.append("file",file);await request(`/api/v1/units/${currentUnit}/students/${student}/documents`,{method:"POST",body:multipart});saved(documentForm);$("#document-dialog")?.close();toast("Documento salvo.");await render();}catch(error){reportError(error);}};
  document.querySelectorAll("[data-open-document]").forEach(button=>button.onclick=()=>{const dialog=$("#document-dialog");if(!dialog)return;showRoutedDialog(dialog,"modal","novo-documento");dialog.querySelector('[name="student"]')?.focus();});
  document.querySelectorAll("[data-close-document]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  document.querySelectorAll("[data-document-delete]").forEach(button=>button.onclick=async()=>{if(!confirm(`Excluir o documento ${button.dataset.name} deste participante?`))return;try{await request(`/api/v1/units/${currentUnit}/students/${button.dataset.student}/documents/${button.dataset.documentDelete}`,{method:"DELETE"});toast("Documento excluído.");await render();}catch(error){reportError(error);}});
  const documentSearch = $("#document-student-search");
  if (documentSearch) documentSearch.oninput = () => {
    const term = normalizeName(documentSearch.value);
    let visible = 0;
    for (const row of app.querySelectorAll(".document-participants tbody tr")) {
      row.hidden = !normalizeName(row.cells[0].textContent).includes(term);
      if (!row.hidden) visible++;
    }
    $("#document-empty-search").hidden = visible > 0;
  };
  app.querySelectorAll("[data-preview-pdf]").forEach(button => {
    button.onclick = async () => {
      const href = button.closest("tr").querySelector('a[title="Baixar"]').href;
      button.disabled = true;
      try {
        const response = await fetch(href,{credentials:"include",headers:{"X-ASU-Unit":String(currentUnit)}});
        if (!response.ok || response.headers.get("Content-Type")?.split(";")[0] !== "application/pdf") {
          throw new Error("Prévia indisponível. Use Baixar para abrir o arquivo.");
        }
        const file = await response.blob();
        if (!button.isConnected) return;
        const url = URL.createObjectURL(file);
        const dialog = document.createElement("dialog");
        dialog.className = "document-reader";
        dialog.setAttribute("aria-label","Visualizar PDF");
        dialog.innerHTML = `<header><a href="${esc(href)}">Baixar PDF</a><button type="button">Fechar</button></header>
          <iframe title="Documento em PDF" src="${url}"></iframe>`;
        dialog.querySelector("button").onclick = () => dialog.close();
        const release = () => { URL.revokeObjectURL(url); dialog.remove(); };
        dialog.onclose = release;
        app.append(dialog);
        dialog.showModal();
      } catch(error) { reportError(error); }
      finally { button.disabled = false; }
    };
  });
  const documentSwapForm=$("#document-swap-form");
  if (documentSwapForm) bindDocumentEditor(documentSwapForm);
  document.querySelectorAll("[data-close-document-swap]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  const uniformForm=$("#uniform-form");
  if(uniformForm)uniformForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(uniformForm));const name=String(raw.student||"").trim();const matches=[...uniformForm.querySelectorAll("#uniform-student-options option")].filter(option=>normalizeName(option.value)===normalizeName(name));if(!matches.length)throw new Error("Selecione um aluno da lista.");if(matches.length>1)throw new Error("Há mais de um aluno com esse nome. Abra a ficha do aluno para registrar o uniforme.");const stock=JSON.parse(uniformForm.dataset.stockItems||"[]");const linked=stock.find(entry=>normalizeName(entry.name)===normalizeName(String(raw.item||"")));if(!linked)throw new Error("Selecione um item existente no estoque.");if(!(linked.variations||[]).some(size=>normalizeName(size)===normalizeName(String(raw.size||""))))throw new Error("Selecione um tamanho disponível no estoque para este item.");await request(`/api/v1/units/${currentUnit}/students/${Number(matches[0].dataset.id)}/uniforms`,{method:"POST",body:JSON.stringify({item:raw.item,size:raw.size,quantity:Number(raw.quantity),enrollment:null,notes:raw.notes||""})});saved(uniformForm);toast("Solicitação de uniforme registrada.");await render();}catch(error){reportError(error);}};
  const settingsForm=$("#enrollment-settings-form"); if(settingsForm)settingsForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(settingsForm));await request(`/api/v1/units/${currentUnit}/enrollment-settings/${settingsForm.dataset.year}`,{method:"PUT",body:JSON.stringify({portalEnabled:raw.portalEnabled==="on",reenrollmentEnabled:raw.reenrollmentEnabled==="on",financialStageRequired:false,documentsRequiredBeforeApproval:raw.documentsRequiredBeforeApproval==="on",instructions:raw.instructions||"",terms:raw.terms||""})});saved(settingsForm);toast("Configurações salvas.");await render();}catch(error){reportError(error);}};
  const settingsYear=$("#settings-year-filter [name=\"year\"]");
  if(settingsYear)settingsYear.onchange=()=>{
    if(!canLeave()){
      settingsYear.value = settingsForm.dataset.year;
      return;
    }
    pendingFormView = null;
    lastFormView = null;
    navigateRoute("config-matriculas", new URLSearchParams({year:settingsYear.value}));
  };
  document.querySelectorAll("[data-open-phase-modal]").forEach(button=>button.onclick=()=>{const dialog=$("#phase-dialog");if(!dialog)return;showRoutedDialog(dialog,"modal","nova-fase");dialog.querySelector('[name="name"]')?.focus();});
  document.querySelectorAll("[data-close-phase-modal]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  document.querySelectorAll("[data-open-required-document]").forEach(button=>button.onclick=()=>{const dialog=$("#required-document-dialog");if(!dialog)return;showRoutedDialog(dialog,"modal","novo-documento-obrigatorio");dialog.querySelector('[name="name"]')?.focus();});
  document.querySelectorAll("[data-close-required-document]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  submitJson("#phase-form",`/api/v1/units/${currentUnit}/enrollment-settings/${$("#phase-form")?.dataset.year}/phases`,value=>({...value,position:Number(value.position),required:value.required==="on",active:value.active==="true"}));
  submitJson("#required-document-form",`/api/v1/units/${currentUnit}/required-documents`,value=>({...value,required:value.required==="on",active:value.active==="true"}));
  const operationForm=async(form,path,payload)=>{if(!form)return;form.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(form));await request(path(raw),{method:"POST",body:JSON.stringify(payload(raw))});saved(form);toast("Operação concluída.");await render();}catch(error){reportError(error);}};};
  operationForm($("#class-transfer-form"),raw=>`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/class-transfer`,raw=>({destinationClass:Number(raw.destinationClass)}));
  operationForm($("#reenrollment-form"),raw=>`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/reenrollment`,raw=>({destinationClass:Number(raw.destinationClass)}));
  operationForm($("#unit-transfer-form"),raw=>`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/unit-transfer`,raw=>({destinationUnit:Number(raw.destinationUnit),destinationClass:Number(raw.destinationClass)}));
  const invitationForm=$("#invitation-form"); if(invitationForm)invitationForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(invitationForm));const invitation=await request(`/api/v1/units/${currentUnit}/enrollments/${raw.enrollment}/reenrollment-invitations`,{method:"POST",body:JSON.stringify({guardian:null,channel:raw.channel,destinationClass:raw.destinationClass?Number(raw.destinationClass):null,validDays:Number(raw.validDays)})});const link=`${location.origin}${location.pathname}#rematricula?token=${invitation.token}`;if(navigator.clipboard)try{await navigator.clipboard.writeText(link);}catch{}prompt("Link de rematrícula (copiado quando permitido):",link);saved(invitationForm);toast("Link gerado. O envio ao destinatário deve ser feito por você.");await render();}catch(error){reportError(error);}};
  operationForm($("#reenrollment-accept-form"),raw=>`/api/v1/reenrollment/${$("#reenrollment-accept-form").dataset.token}/accept`,raw=>({destinationClass:Number(raw.destinationClass)}));
  const routeForm=(selector,target)=>{const form=$(selector);if(form){form.dataset.noReturn="true";form.noValidate=true;form.onsubmit=event=>{event.preventDefault();const next=target(new FormData(form));if(location.hash===`#${next}`)render();else location.hash=next;};}};
  routeForm("#diary-filter",form=>{const query=new URLSearchParams({class:form.get("class"),subject:form.get("subject"),date:form.get("date"),tab:form.get("tab")||"diario"});if(form.get("hadClass"))query.set("hadClass",form.get("hadClass"));return `diario?${query}`;});
  const diaryFilter=$("#diary-filter");
  if(diaryFilter)diaryFilter.onchange=event=>{
    const key=lastDiaryKey();
    const remembered={classId:Number(diaryFilter.elements.class.value)||0,subjectId:Number(diaryFilter.elements.subject.value)||null};
    if(event.target.name!=="hadClass")diaryFilter.elements.hadClass.selectedIndex=-1;
    if(event.target.name==="class"){
      diaryFilter.elements.subject.value="";
      remembered.subjectId=null;
      dismissedDiarySubject="";
    }
    if(key)try{localStorage.setItem(key,JSON.stringify(remembered));}catch{}
    if(event.target.name==="hadClass")return;
    diaryFilter.requestSubmit();
  };
  routeForm("#results-filter",form=>{const query=new URLSearchParams({tab:"resultados",class:String(form.get("class")||""),subject:String(form.get("subject")||"")});if(form.get("month"))query.set("month",String(form.get("month")));return `aulas?${query}`;});
  const resultsFilter=$("#results-filter");
  if(resultsFilter)resultsFilter.onchange=event=>{
    if(event.target.name==="class")resultsFilter.elements.subject.value="";
    resultsFilter.requestSubmit();
  };
  app.querySelectorAll("[data-view-feedback]").forEach(button=>button.onclick=()=>{
    const dialog=app.querySelector("#results-feedback-dialog");
    if(!dialog)return;
    dialog.querySelector("[data-results-feedback-name]").textContent=button.dataset.name||"";
    const copy=dialog.querySelector("[data-results-feedback-copy]");
    copy.textContent=button.dataset.feedback||"Nenhum parecer descritivo foi registrado para este participante no mês selecionado.";
    dialog.showModal();
  });
  app.querySelectorAll("[data-close-results-feedback]").forEach(button=>button.onclick=()=>app.querySelector("#results-feedback-dialog")?.close());

  routeForm("#enrollment-history-filter",form=>{const raw=Object.fromEntries(form);const query=new URLSearchParams(Object.entries(raw).filter(([,value])=>value)).toString();return `matriculas${query?`?${query}`:""}`;});
  routeForm("#subject-filter",form=>{const raw=Object.fromEntries(form);const query=new URLSearchParams(Object.entries(raw).filter(([,value])=>value)).toString();return `disciplinas${query?`?${query}`:""}`;});
  const subjectFilter=$("#subject-filter");
  if(subjectFilter)subjectFilter.onchange=()=>subjectFilter.requestSubmit();
  routeForm("#student-filter",form=>{const raw=Object.fromEntries(form);const query=new URLSearchParams(Object.entries(raw).filter(([,value])=>value)).toString();return `alunos${query?`?${query}`:""}`;});
  const studentFilter=$("#student-filter");
  if(studentFilter&&!mobileRouteScope()){let timer;studentFilter.onchange=()=>studentFilter.requestSubmit();studentFilter.oninput=event=>{if(event.target.matches("select"))return;clearTimeout(timer);timer=setTimeout(()=>studentFilter.requestSubmit(),250);};}
  routeForm("#application-filter",form=>{
    const raw=Object.fromEntries(form);
    if(raw.status==="review"){delete raw.status;raw.fila="pendentes";}
    const query=new URLSearchParams(Object.entries(raw).filter(([,value])=>value)).toString();
    return `prematriculas${query?`?${query}`:""}`;
  });
  routeForm("#people-filter",form=>{const raw=Object.fromEntries(form);const query=new URLSearchParams(Object.entries(raw).filter(([,value])=>value)).toString();return `pessoas${query?`?${query}`:""}`;});
  const peopleFilter=$("#people-filter");
  for(const form of [peopleFilter,$("#application-filter"),$("#enrollment-history-filter")])if(form)form.onchange=()=>form.requestSubmit();
  const historyFilter = $("#history-filter");
  if (historyFilter) historyFilter.onchange = event => {
    if (event.target.name === "year") {
      historyFilter.elements.group.value = "";
      historyFilter.elements.section.value = "";
    }
    historyFilter.requestSubmit();
  };
  routeForm("#history-filter",form=>{const raw=Object.fromEntries(form);const query=new URLSearchParams(Object.entries(raw).filter(([,value])=>value)).toString();return `historico-unidade${query?`?${query}`:""}`;});
  routeForm("#history-year-filter",form=>{const query=new URLSearchParams({year:String(form.get("year"))});for(const key of ["group","section"]){const value=params().get(key);if(value)query.set(key,value);}return `historico-unidade?${query}`;});
  const historyYearFilter=$("#history-year-filter");
  if(historyYearFilter)historyYearFilter.onchange=()=>historyYearFilter.requestSubmit();
  const diarySubjectDialog=$("#diary-subject-dialog");
  const diarySubjectForm=$("#diary-subject-form");
  if(diarySubjectDialog){
    diarySubjectDialog.querySelector("[data-create-diary-subject]")?.addEventListener("click",()=>{
      diarySubjectDialog.querySelector("[data-missing-subject]").hidden=true;
      diarySubjectDialog.querySelector("[data-diary-subject-create]").hidden=false;
      diarySubjectDialog.setAttribute("aria-labelledby","diary-subject-form-title");
      diarySubjectForm.elements.name.focus();
    });
    diarySubjectDialog.querySelectorAll("[data-cancel-diary-subject]").forEach(button=>button.addEventListener("click",event=>{
      if(event.target.closest("form")){
        diarySubjectDialog.querySelector("[data-diary-subject-create]").hidden=true;
        diarySubjectDialog.querySelector("[data-missing-subject]").hidden=false;
        diarySubjectDialog.setAttribute("aria-labelledby","diary-subject-title");
      }else diarySubjectDialog.close();
    }));
    if(diarySubjectForm)diarySubjectForm.onsubmit=async event=>{
      event.preventDefault();
      const name=diarySubjectForm.elements.name.value.trim();
      if(!name)return;
      try{
        const classId=diarySubjectForm.dataset.class;
        const subject=await request(`/api/v1/units/${currentUnit}/academic/subjects`,{method:"POST",body:JSON.stringify({name,schoolClass:Number(classId),evaluationModes:["Notas","Frequência"]})});
        saved(diarySubjectForm);
        diarySubjectDialog.close();
        const query=new URLSearchParams(params());
        query.delete("modal");
        query.set("class",classId);
        query.set("subject",subject.id);
        navigateRoute("diario",query,[],{replace:true});
      }catch(error){reportError(error);}
    };
    const missingKey=`${currentUnit}:${diarySubjectDialog.dataset.class}`;
    if(!document.querySelector("dialog[open]")&&dismissedDiarySubject!==missingKey){
      diarySubjectDialog.addEventListener("close",()=>{dismissedDiarySubject=missingKey;},{once:true});
      showRoutedDialog(diarySubjectDialog,"modal","materia-da-turma");
    }
  }
  const marksForm=$("#marks-form");
  const diaryHadClass=$("#diary-had-class");
  const diaryWorkspace=$("#diary-workspace");
  if (mobileRouteScope()) {
    // Reposiciona só a faixa, sem deslocar a página nem tirar o foco do campo de nota.
    for (const active of app.querySelectorAll('.diary-tabs .diary-tab[aria-current="page"]')) {
      const tabs = active.parentElement;
      const frame = tabs.getBoundingClientRect();
      const bounds = active.getBoundingClientRect();
      if (bounds.left < frame.left || bounds.right > frame.right) {
        tabs.scrollLeft += bounds.left - frame.left - (frame.width - bounds.width) / 2;
      }
    }
  }
  const contextDate = $("#diary-context-date");
  if (contextDate) contextDate.onchange = () => {
    const query = new URLSearchParams({date:contextDate.value || localIsoDate()});
    navigateRoute("diario", query, [], {replace:true});
  };
  const diaryRecordForm=$("#diary-record-form");
  const showDiarySaved=()=>{
    const indicator=$("#diary-autosave");
    if(!indicator)return;
    indicator.hidden=false;
    indicator.classList.add("is-visible");
    clearTimeout(indicator._hideTimer);
    indicator._hideTimer=setTimeout(()=>{indicator.hidden=true;indicator.classList.remove("is-visible");},2200);
  };
  let diaryComplete=diaryWorkspace?.dataset.complete==="true";
  const diaryEntries=()=>{
    if(!marksForm)return [];
    if(diaryHadClass?.value!=="true")return [];
    const entries=[];
    for(const row of marksForm.querySelectorAll("tbody tr[data-enrollment]")){
      const rawGrade=row.querySelector("[data-diary-grade]")?.value??"";
      const grade=Number(rawGrade);
      const attendance=row.querySelector("[data-diary-p]")?.checked?"P":row.querySelector("[data-diary-f]")?.checked?"F":null;
      if(!attendance || !row.querySelector("[data-diary-grade]").validity.valid)return null;
      if(attendance==="P"&&(rawGrade.trim()===""||!Number.isFinite(grade)||grade<0||grade>10))return null;
      if(attendance==="F"&&rawGrade.trim()!==""&&(!Number.isFinite(grade)||grade<0||grade>10))return null;
      entries.push({enrollment:Number(row.dataset.enrollment),grade:attendance==="F"&&rawGrade.trim()===""?null:grade,attendance});
    }
    return entries;
  };
  const diaryCanComplete=()=>{
    if(!marksForm||diaryHadClass?.value!=="true")return false;
    const entries=diaryEntries();
    return entries!=null&&entries.length===marksForm.querySelectorAll("tbody tr[data-enrollment]").length;
  };
  const saveMarks=marksForm?.querySelector("[data-save-marks]");
  let diaryTimer=null;
  let savingMarks=false;
  let diaryRevision=0;
  // O botão e a gravação automática compartilham a fila. Só a última revisão
  // pode indicar que todos os valores exibidos já foram salvos.
  const persistMarks=async()=>{
    clearTimeout(diaryTimer);
    const entries=diaryEntries();
    if(entries==null || savingMarks)return;
    const revision=diaryRevision;
    savingMarks=true;
    if(saveMarks)saveMarks.disabled=true;
    try{
      await request(`/api/v1/units/${currentUnit}/classes/${marksForm.dataset.class}/diary`,{method:"PUT",body:JSON.stringify({subject:Number(marksForm.dataset.subject),date:marksForm.dataset.date,hadClass:diaryHadClass?.value==="true",entries})});
      const key=lastDiaryKey();
      if(key&&entries.length){try{localStorage.setItem(key,JSON.stringify({classId:Number(marksForm.dataset.class),subjectId:Number(marksForm.dataset.subject)}));}catch{}}
      if(revision===diaryRevision){
        saved(marksForm);
        diaryComplete=diaryCanComplete();
        if(diaryWorkspace)diaryWorkspace.dataset.complete=String(diaryComplete);
        if(saveMarks)saveMarks.previousElementSibling.textContent="Salvo";
        showDiarySaved();
      }
    }catch(error){
      if(saveMarks){
        saveMarks.disabled=false;
        saveMarks.previousElementSibling.textContent="Falha ao salvar. Tente novamente.";
      }
      reportError(error);
    }finally{
      savingMarks=false;
      if(revision!==diaryRevision){
        clearTimeout(diaryTimer);
        diaryTimer=setTimeout(persistMarks,250);
      }
    }
  };
  const scheduleDiarySave=()=>{
    if(!marksForm||!marksForm.querySelector("tbody tr[data-enrollment]"))return;
    diaryRevision++;
    clearTimeout(diaryTimer);
    if(saveMarks){
      const valid=diaryEntries()!==null;
      saveMarks.disabled=!valid || savingMarks;
      saveMarks.previousElementSibling.textContent=valid?"Alterações pendentes":"Confira as notas e a presença.";
    }
    diaryTimer=setTimeout(persistMarks,650);
  };
  if(saveMarks)saveMarks.onclick=persistMarks;
  if(marksForm&&diaryHadClass){
    const rows=[...marksForm.querySelectorAll("tbody tr[data-enrollment]")];
    const sync=()=>{const active=diaryHadClass.value==="true";rows.forEach(row=>{row.querySelectorAll("input").forEach(input=>{input.disabled=!active;input.hidden=!active;});row.querySelectorAll(".attendance-option").forEach(label=>{label.hidden=!active;});row.querySelectorAll("[data-diary-dash]").forEach(span=>{span.hidden=active;});});};
    rows.forEach(row=>{const present=row.querySelector("[data-diary-p]"),absent=row.querySelector("[data-diary-f]"),grade=row.querySelector("[data-diary-grade]");if(present)present.onchange=()=>{if(present.checked&&absent)absent.checked=false;scheduleDiarySave();};if(absent)absent.onchange=()=>{if(absent.checked&&present)present.checked=false;scheduleDiarySave();};if(grade)grade.oninput=()=>{diaryComplete=diaryCanComplete();if(diaryWorkspace)diaryWorkspace.dataset.complete=String(diaryComplete);};});
    diaryHadClass.onchange=()=>{
      sync();diaryComplete=diaryCanComplete();if(diaryWorkspace)diaryWorkspace.dataset.complete=String(diaryComplete);scheduleDiarySave();
      const state=resolveRoute(),query=new URLSearchParams(state.query);
      query.set("hadClass",diaryHadClass.value);
      history.replaceState(null,"",routePath(state.route,query,state.nested));
      activeUrl=currentUrl();
    };
    if(saveMarks) {
      for (const field of marksForm.querySelectorAll("[data-diary-grade]")) {
        const hint=document.createElement("small");
        hint.className="mobile-grade-error";
        hint.id=field.name+"-error";
        hint.textContent="Informe uma nota de 0 a 10 com até uma casa decimal.";
        hint.hidden=true;
        field.setAttribute("aria-describedby",hint.id);
        field.after(hint);
        field.addEventListener("input",()=>{
          hint.hidden=field.validity.valid;
          field.setAttribute("aria-invalid",String(!hint.hidden));
        });
      }
    }
    const allPresent = marksForm.querySelector("[data-diary-all-present]");
    const counts = marksForm.querySelector("[data-diary-counts]");
    const updateDiaryCounts = () => {
      if (!counts) return;
      const active = diaryHadClass.value === "true";
      allPresent.disabled = !active;
      const present = marksForm.querySelectorAll("[data-diary-p]:checked").length;
      const absent = marksForm.querySelectorAll("[data-diary-f]:checked").length;
      counts.textContent = active ? `${present} ${present === 1 ? "presente" : "presentes"} · ${absent} ${absent === 1 ? "falta" : "faltas"}` : "";
    };
    marksForm.oninput=()=>{diaryComplete=diaryCanComplete();if(diaryWorkspace)diaryWorkspace.dataset.complete=String(diaryComplete);scheduleDiarySave();};
    marksForm.onchange=()=>{updateDiaryCounts();diaryComplete=diaryCanComplete();if(diaryWorkspace)diaryWorkspace.dataset.complete=String(diaryComplete);scheduleDiarySave();};
    diaryHadClass.addEventListener("change",updateDiaryCounts);
    if (allPresent) allPresent.onclick = () => {
      for (const row of rows) {
        row.querySelector("[data-diary-p]").checked = true;
        row.querySelector("[data-diary-f]").checked = false;
      }
      marksForm.onchange();
    };
    sync();
    updateDiaryCounts();
  }
  const diaryRecordPayload=()=>{
    const raw=Object.fromEntries(new FormData(diaryRecordForm));
    return {
      classId:Number(diaryRecordForm.dataset.class),
      subjectId:Number(diaryRecordForm.dataset.subject),
      date:diaryRecordForm.dataset.date,
      planId:raw.planId?Number(raw.planId):null,
      teacherId:diaryRecordForm.dataset.teacher?Number(diaryRecordForm.dataset.teacher):null,
      content:raw.content||"",
      activities:raw.activities||"",
      homework:raw.homework||"",
      occurrences:raw.occurrences||"",
      notes:raw.notes||""
    };
  };
  const ensureDiaryRecord=async()=>{
    if(!diaryRecordForm)throw new Error("Registro da aula indisponível.");
    const current=Number(diaryRecordForm.dataset.record||0);
    if(current)return current;
    const payload=diaryRecordPayload();
    const created=await request(`/api/v1/units/${currentUnit}/lesson-records`,{method:"POST",body:JSON.stringify(payload)});
    diaryRecordForm.dataset.record=String(created.id);
    return Number(created.id);
  };
  const recordDialog=$("#diary-record-dialog");
  const openRecord=(record=null)=>{
    if(!recordDialog||!diaryRecordForm)return;
    diaryRecordForm.reset();
    diaryRecordForm.dataset.record=record?.id||"";
    diaryRecordForm.dataset.teacher=record?.teacherId||"";
    const title=recordDialog.querySelector("#diary-record-title");
    if(title)title.textContent=record?"Editar registro da aula":"Registro da aula";
    if(record){
      for(const name of ["planId","content","activities","homework","occurrences","notes"]){
        const control=diaryRecordForm.querySelector(`[name="${name}"]`);
        if(control)control.value=record[name==="homework"?"homeworkText":name==="occurrences"?"occurrencesText":name]??"";
      }
    }
    recordDialog.showModal();
    diaryRecordForm.querySelector('[name="content"]')?.focus();
  };
  if(recordDialog&&diaryRecordForm){
    app.querySelectorAll("[data-open-diary-record]").forEach(button=>button.onclick=()=>openRecord());
    app.querySelectorAll("[data-edit-diary-record]").forEach(button=>button.onclick=()=>openRecord((window.diaryRecords||[]).find(item=>item.id===Number(button.dataset.editDiaryRecord))));
    app.querySelectorAll("[data-close-diary-record]").forEach(button=>button.onclick=()=>recordDialog.close());
    diaryRecordForm.onsubmit=async event=>{
      event.preventDefault();
      try{
        const payload=diaryRecordPayload();
        const id=Number(diaryRecordForm.dataset.record||0);
        await request(`/api/v1/units/${currentUnit}/lesson-records${id?`/${id}`:""}`,{method:id?"PUT":"POST",body:JSON.stringify(payload)});
        saved(diaryRecordForm);
        pendingFormView=null;lastFormView=null;
        recordDialog.close();
        toast(id?"Registro atualizado.":"Registro salvo.");
        await render();
      }catch(error){reportError(error);}
    };
  }
  app.querySelectorAll("[data-delete-diary-record]").forEach(button=>button.onclick=async()=>{
    if(!confirm("Excluir este registro da aula?"))return;
    try{
      await request(`/api/v1/units/${currentUnit}/lesson-records/${button.dataset.deleteDiaryRecord}`,{method:"DELETE"});
      toast("Registro excluído.");
      await render();
    }catch(error){reportError(error);}
  });
  const occurrenceDialog=$("#diary-occurrence-dialog");
  const occurrenceForm=$("#diary-occurrence-form");
  if(occurrenceDialog&&occurrenceForm){
    const title=occurrenceDialog.querySelector("#diary-occurrence-title");
    const openOccurrence=(button=null,kind="OCORRENCIA")=>{
      occurrenceForm.reset();
      occurrenceForm.dataset.occurrence=button?.dataset.editDiaryOccurrence||"";
      occurrenceForm.dataset.record=button?.dataset.record||"";
      occurrenceForm.dataset.kind=button?.dataset.kind||kind;
      occurrenceForm.querySelector('[name="kind"]').value=occurrenceForm.dataset.kind;
      if(button){
        occurrenceForm.querySelector('[name="studentId"]').value=button.dataset.student||"";
        occurrenceForm.querySelector('[name="severity"]').value=button.dataset.severity||"BAIXA";
        occurrenceForm.querySelector('[name="description"]').value=button.dataset.description||"";
      }
      if(title)title.textContent=button?"Editar ocorrência":occurrenceForm.dataset.kind==="ADVERTENCIA"?"Lançar advertência":"Lançar ocorrência";
      const headingDescription=occurrenceDialog.querySelector(".diary-occurrence-heading small");
      const occurrenceDescription=occurrenceForm.querySelector('[name="description"]');
      const isWarning=occurrenceForm.dataset.kind==="ADVERTENCIA";
      if(headingDescription)headingDescription.textContent=`Registre uma ${isWarning?"advertência":"ocorrência"} vinculada à aula.`;
      if(occurrenceDescription)occurrenceDescription.placeholder=`Descreva ${isWarning?"a advertência":"a ocorrência"}...`;
      occurrenceDialog.showModal();
      occurrenceForm.querySelector('[name="description"]')?.focus();
    };
    app.querySelectorAll("[data-open-diary-occurrence]").forEach(button=>button.onclick=()=>openOccurrence(null,button.dataset.kind||"OCORRENCIA"));
    app.querySelectorAll("[data-edit-diary-occurrence]").forEach(button=>button.onclick=()=>openOccurrence(button,button.dataset.kind||"OCORRENCIA"));
    app.querySelectorAll("[data-close-diary-occurrence]").forEach(button=>button.onclick=()=>occurrenceDialog.close());
    occurrenceForm.onsubmit=async event=>{
      event.preventDefault();
      try{
        const record=Number(occurrenceForm.dataset.record||0)||await ensureDiaryRecord();
        const raw=Object.fromEntries(new FormData(occurrenceForm));
        const occurrenceId=Number(occurrenceForm.dataset.occurrence||0);
        const body={studentId:raw.studentId?Number(raw.studentId):null,description:raw.description,severity:raw.severity,kind:occurrenceForm.dataset.kind};
        await request(`/api/v1/units/${currentUnit}/lesson-records/${record}/occurrences${occurrenceId?`/${occurrenceId}`:""}`,{method:occurrenceId?"PUT":"POST",body:JSON.stringify(body)});
        saved(occurrenceForm);
        pendingFormView=null;lastFormView=null;
        occurrenceDialog.close();
        toast(occurrenceId?"Ocorrência atualizada.":"Ocorrência registrada.");
        await render();
      }catch(error){reportError(error);}
    };
  }
  app.querySelectorAll("[data-delete-diary-occurrence]").forEach(button=>button.onclick=async()=>{
    if(!confirm("Excluir esta ocorrência?"))return;
    try{
      await request(`/api/v1/units/${currentUnit}/lesson-records/${button.dataset.record}/occurrences/${button.dataset.deleteDiaryOccurrence}`,{method:"DELETE"});
      toast("Ocorrência excluída.");
      await render();
    }catch(error){reportError(error);}
  });
  const entryDialog=$("#diary-entry-dialog");
  const entryForm=$("#diary-entry-form");
  if(entryDialog&&entryForm&&diaryWorkspace){
    app.querySelectorAll("[data-edit-diary-entry]").forEach(button=>button.onclick=()=>{
      entryForm.dataset.enrollment=button.dataset.editDiaryEntry;
      entryForm.querySelector('[name="grade"]').value=button.dataset.grade||"";
      entryForm.querySelector('[name="attendance"]').value=button.dataset.attendance||"P";
      const name=entryDialog.querySelector("#diary-entry-name");if(name)name.textContent=button.dataset.name||"";
      entryDialog.showModal();
      entryForm.querySelector('[name="grade"]')?.focus();
    });
    app.querySelectorAll("[data-close-diary-entry]").forEach(button=>button.onclick=()=>entryDialog.close());
    entryForm.onsubmit=async event=>{
      event.preventDefault();
      try{
        const raw=Object.fromEntries(new FormData(entryForm));
        const grade=raw.grade===""?null:Number(raw.grade);
        await request(`/api/v1/units/${currentUnit}/classes/${diaryWorkspace.dataset.class}/diary/${diaryWorkspace.dataset.subject}/${diaryWorkspace.dataset.date}/entries/${entryForm.dataset.enrollment}`,{method:"PUT",body:JSON.stringify({grade,attendance:raw.attendance,notes:""})});
        saved(entryForm);
        pendingFormView=null;lastFormView=null;
        entryDialog.close();
        toast("Nota e presença atualizadas.");
        await render();
        showDiarySaved();
      }catch(error){reportError(error);}
    };
    app.querySelectorAll("[data-remove-diary-entry]").forEach(button=>button.onclick=async()=>{
      if(!confirm("Remover a nota e a presença deste aluno?"))return;
      try{
        await request(`/api/v1/units/${currentUnit}/classes/${diaryWorkspace.dataset.class}/diary/${diaryWorkspace.dataset.subject}/${diaryWorkspace.dataset.date}/entries/${button.dataset.removeDiaryEntry}`,{method:"DELETE"});
        toast("Nota e presença removidas.");
        await render();
        showDiarySaved();
      }catch(error){reportError(error);}
    });
  }
  if(diaryWorkspace&&diaryHadClass){
    const sessionId=crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random());
    const presenceKey=`asu-diary-presence:${currentUnit}:${diaryWorkspace.dataset.class}:${diaryWorkspace.dataset.subject}:${diaryWorkspace.dataset.date}`;
    const readPresence=()=>{try{return JSON.parse(localStorage.getItem(presenceKey)||"{}")||{}}catch{return {}}};
    const writePresence=value=>{try{localStorage.setItem(presenceKey,JSON.stringify(value))}catch{}};
    const heartbeat=()=>{const value=readPresence();value[sessionId]=Date.now();writePresence(value);};
    heartbeat();
    const interval=setInterval(heartbeat,5000);
    let closedOnHide=false;
    const leave=(stop=false)=>{
      const value=readPresence();delete value[sessionId];writePresence(value);
      const active=Object.values(value).some(timestamp=>Number(timestamp)>Date.now()-12000);
      if(!active&&diaryComplete&&diaryHadClass.value==="true"){
        try{localStorage.setItem(diaryWorkspace.dataset.closedKey,"1")}catch{}
        closedOnHide=true;
        clearInterval(interval);
      }else if(stop){
        clearInterval(interval);
      }
    };
    const onVisibility=()=>{
      if(document.visibilityState==="hidden")leave(false);
      else if(closedOnHide){closedOnHide=false;render();}
      else heartbeat();
    };
    const onHash=()=>{if(!location.hash.startsWith("#diario?"))leave(true);};
    const onPageHide=()=>leave(true);
    window.addEventListener("pagehide",onPageHide,{once:true});
    document.addEventListener("visibilitychange",onVisibility);
    window.addEventListener("hashchange",onHash);
    window.__diaryPresenceCleanup=()=>{
      clearInterval(interval);
      document.removeEventListener("visibilitychange",onVisibility);
      window.removeEventListener("hashchange",onHash);
      window.removeEventListener("pagehide",onPageHide);
      const value=readPresence();delete value[sessionId];writePresence(value);
    };
  }
  const connection=$("#connection-form"); if(connection){connection.dataset.noReturn="true";connection.onsubmit=event=>{event.preventDefault();apiBase=new FormData(connection).get("url").replace(/\/$/,"");localStorage.setItem("asu-api-url",apiBase);location.hash="inicio";render();};}
  app.querySelector("[data-refresh-status]")?.addEventListener("click",()=>render());
  app.querySelector("[data-status-incidents]")?.addEventListener("click",()=>confirmActionDialog({title:"Histórico de incidentes",message:"Não há incidentes registrados nos últimos 90 dias.",confirmLabel:"Fechar",primary:true,status:true}));
  app.querySelectorAll("[data-print-report]").forEach(button=>button.onclick=async()=>{if(!await flushStudentAutosave())return;button.hasAttribute("data-print-landscape")?openPrintDialog({orientation:"landscape",title:currentDocumentTitle()}):openPrintDialog();});
  app.querySelector("[data-export-results]")?.addEventListener("click",()=>exportTableCsv(app.querySelector(".table-wrap table"),"resultados"));
  document.querySelectorAll("[data-open-application-review]").forEach(button=>button.onclick=()=>openApplicationReviewDialog(button));
  document.querySelectorAll("[data-pre-enrollment]").forEach(button=>button.onclick=async()=>{if(!confirm(`Registrar a pré-matrícula de ${button.dataset.year} para este participante?`))return;try{await request(`/api/v1/units/${currentUnit}/students/${button.dataset.preEnrollment}/pre-enrollment`,{method:"POST",body:"{}"});toast("Pré-matrícula registrada.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-close-year]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:`Encerrar ano letivo ${button.dataset.yearName}?`,message:"As matrículas ativas serão marcadas como concluídas e continuarão no histórico.",confirmLabel:"Encerrar ano",primary:true}))return;try{const result=await request(`/api/v1/units/${currentUnit}/enrollments/close-year`,{method:"POST",body:JSON.stringify({year:Number(button.dataset.closeYear)})});toast(`${result.closed} matrícula(s) concluída(s).`);await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-open-history-bulk]").forEach(button=>button.onclick=()=>{const dialog=$("#history-bulk-dialog");if(!dialog)return;showRoutedDialog(dialog,"modal","novo-lancamento-historico");(dialog.querySelector("#history-bulk-search:not(:disabled)")||dialog.querySelector(".modal-cancel"))?.focus({preventScroll:true});});
  document.querySelectorAll("[data-close-stock-movement]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  document.querySelectorAll("[data-open-uniform]").forEach(button=>button.onclick=()=>{const dialog=$("#uniform-dialog");if(!dialog)return;showRoutedDialog(dialog,"modal","nova-solicitacao");dialog.querySelector("[name=student]")?.focus();});
  document.querySelectorAll("[data-close-uniform]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  const historyBulkForm=$("#history-bulk-form");
  if(historyBulkForm){
    const search=historyBulkForm.querySelector("#history-bulk-search");
    const checkboxes=[...historyBulkForm.querySelectorAll('input[name="students"]')];
    const count=historyBulkForm.querySelector("#history-bulk-selected-count");
    const status=historyBulkForm.querySelector("#history-bulk-selection-status");
    const updateHistorySelection=()=>{
      const selected=checkboxes.filter(input=>input.checked).length;
      if(count)count.textContent=`${selected} selecionado${selected===1?"":"s"}`;
      if(status)status.textContent=selected?`${selected} participante${selected===1?"":"s"} selecionado${selected===1?"":"s"}. O histórico ficará como Concluída.`:"Selecione um ou mais participantes.";
      search?.setCustomValidity("");
    };
    search?.addEventListener("input",()=>{
      const query=search.value.trim().toLocaleLowerCase("pt-BR");
      historyBulkForm.querySelectorAll(".history-bulk-student").forEach(option=>{option.hidden=!option.textContent.toLocaleLowerCase("pt-BR").includes(query);});
      search.setCustomValidity("");
    });
    historyBulkForm.addEventListener("change",event=>{if(event.target.matches('input[name="students"]'))updateHistorySelection();});
    updateHistorySelection();
    historyBulkForm.onsubmit=async event=>{
      event.preventDefault();
      const students=checkboxes.filter(input=>input.checked).map(input=>Number(input.value));
      if(!students.length){search?.setCustomValidity("Selecione ao menos um participante para lançar no histórico.");search?.reportValidity();return;}
      search?.setCustomValidity("");
      try{const data=new FormData(historyBulkForm);const result=await request(`/api/v1/units/${currentUnit}/enrollments/history`,{method:"POST",body:JSON.stringify({year:Number(historyBulkForm.dataset.year),schoolClass:Number(data.get("schoolClass")),students})});saved(historyBulkForm);pendingFormView=null;lastFormView=null;$("#history-bulk-dialog")?.close();toast(`${result.created} matrícula(s) lançada(s); ${result.skipped} já existia(m).`);await render();}catch(error){reportError(error);}
    };
  }
  document.querySelectorAll("[data-convert-application]").forEach(button=>button.onclick=()=>{
    const eligible=window.applicationClasses.filter(item=>item.year===Number(button.dataset.year)&&item.available>0);
    const dialog=document.createElement("dialog");dialog.innerHTML=`<form><h2>Inscrever na turma</h2><label>Turma *<select name="schoolClass" required>${options(eligible.map(item=>({...item,name:`${item.yearName} / ${item.name} — ${item.available} vagas`})),Number(button.dataset.class))}</select></label><p>${eligible.length?"Confira o destino antes de confirmar.":"Não há turma com vagas neste período."}</p><button ${eligible.length?"":"disabled"}>Confirmar inscrição</button><button type="button" data-cancel>Cancelar</button></form>`;
    document.body.append(dialog);enhanceClassPickers(dialog);dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{await request(`/api/v1/units/${currentUnit}/enrollment-applications/${button.dataset.convertApplication}/convert`,{method:"POST",body:JSON.stringify({schoolClass:Number(new FormData(event.target).get("schoolClass")),origin:"Matrícula online"})});dialog.close();toast("Inscrição convertida.");await render();}catch(error){reportError(error);}};dialog.showModal();
  });
  document.querySelectorAll("[data-uniform-status]").forEach(button=>button.onclick=async()=>{
    if(button.dataset.status==="Devolvido"){
      const dialog=$("#uniform-return-dialog"),form=$("#uniform-return-form");if(!dialog||!form)return;
      form.reset();form.dataset.uniform=button.dataset.uniformStatus;
      $("#uniform-return-summary").textContent=`${button.dataset.name} · ${button.dataset.item} (${button.dataset.size}) · ${button.dataset.quantity} un`;
      showRoutedDialog(dialog,"modal",`editar-devolucao-${button.dataset.uniformStatus}`);form.elements.conditionOnReturn.focus();return;
    }
    try{await request(`/api/v1/units/${currentUnit}/uniforms/${button.dataset.uniformStatus}/status`,{method:"PUT",body:JSON.stringify({status:button.dataset.status})});toast("Movimentação de uniforme registrada.");await render();}catch(error){reportError(error);}
  });
  document.querySelectorAll("[data-close-uniform-return]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
  const uniformReturnForm=$("#uniform-return-form");
  if(uniformReturnForm)uniformReturnForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(uniformReturnForm));await request(`/api/v1/units/${currentUnit}/uniforms/${uniformReturnForm.dataset.uniform}/status`,{method:"PUT",body:JSON.stringify({status:"Devolvido",conditionOnReturn:raw.conditionOnReturn,notes:raw.notes})});$("#uniform-return-dialog")?.close();toast("Devolução registrada.");await render();}catch(error){reportError(error);}};
  if (!mobileRouteScope()) document.querySelectorAll("[data-edit-document]").forEach(button=>button.onclick=async()=>{try{const displayName=prompt("Nome do documento:",button.dataset.name);if(!displayName)return;const status=prompt("Situação (Pendente, Entregue, Validado, Devolvido, Rejeitado ou Arquivado):",button.dataset.status);if(status===null)return;const student=Number($("#document-form")?.dataset.student);await request(`/api/v1/units/${currentUnit}/students/${student}/documents/${button.dataset.editDocument}`,{method:"PUT",body:JSON.stringify({documentType:button.dataset.type,displayName,status,returnedOn:status==="Devolvido"?new Date().toISOString().slice(0,10):null,})});toast("Documento alterado.");await render();}catch(error){reportError(error);}});
  if (!mobileRouteScope()) document.querySelectorAll("[data-replace-document]").forEach(button=>button.onclick=()=>{const picker=document.createElement("input");picker.type="file";picker.accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx";picker.onchange=async()=>{if(!picker.files[0])return;try{const student=Number($("#document-form")?.dataset.student);const multipart=new FormData();multipart.append("file",picker.files[0]);await request(`/api/v1/units/${currentUnit}/students/${student}/documents/${button.dataset.replaceDocument}/file`,{method:"PUT",body:multipart});toast("Arquivo substituído; versão anterior preservada.");await render();}catch(error){reportError(error);}};picker.click();});
  document.querySelectorAll("[data-new-enrollment]").forEach(button=>button.onclick=()=>openEnrollmentCreateCard());
  document.querySelectorAll("[data-enrollment-actions]").forEach(button=>button.onclick=()=>openEnrollmentCard(button,true));
  document.querySelectorAll("[data-enrollment-status]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Alterar situação da matrícula",message:"Confirme a nova situação para atualizar o histórico da matrícula.",confirmLabel:"Confirmar alteração",primary:true}))return;try{await request(`/api/v1/units/${currentUnit}/enrollments/${button.dataset.enrollmentStatus}/status`,{method:"PATCH",body:JSON.stringify({status:button.dataset.status})});toast("Situação alterada.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-undo-reenrollment]").forEach(button=>button.onclick=async()=>{if(!confirm("Desfazer esta rematrícula preservando o histórico?"))return;try{await request(`/api/v1/units/${currentUnit}/enrollments/${button.dataset.undoReenrollment}/undo-reenrollment`,{method:"POST",body:"{}"});toast("Rematrícula desfeita.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-delete-phase]").forEach(button=>button.onclick=async()=>{if(!confirm("Excluir esta fase?"))return;try{await request(`/api/v1/units/${currentUnit}/enrollment-settings/${$("#phase-form").dataset.year}/phases/${button.dataset.deletePhase}`,{method:"DELETE"});toast("Fase excluída.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-phase-active]").forEach(button=>button.onclick=async()=>{const active=button.dataset.active!=="true";try{await request(`/api/v1/units/${currentUnit}/enrollment-settings/${button.dataset.year}/phases/${button.dataset.phaseActive}`,{method:"PUT",body:JSON.stringify({name:button.dataset.name,phaseType:button.dataset.type,position:Number(button.dataset.position),required:button.dataset.required==="true",active})});toast(active?"Fase ativada.":"Fase desativada.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-requirement-required],[data-requirement-active]").forEach(button=>button.onclick=async()=>{const toggleRequired=button.hasAttribute("data-requirement-required");const required=toggleRequired?button.dataset.required!=="true":button.dataset.required==="true";const active=toggleRequired?button.dataset.active==="true":button.dataset.active!=="true";try{await request(`/api/v1/units/${currentUnit}/required-documents/${button.dataset.requirementRequired||button.dataset.requirementActive}`,{method:"PUT",body:JSON.stringify({name:button.dataset.name,appliesTo:button.dataset.applies,required,active,notes:button.dataset.notes})});toast(toggleRequired?(required?"Documento marcado como obrigatório.":"Documento marcado como opcional."):(active?"Documento ativado.":"Documento desativado."));await render();}catch(error){reportError(error);}});
  if(route==="matriculas"&&params().has("new"))openEnrollmentCreateCard(params().get("student"),params().get("class"));
  const attentionKey=route==="inicio"?params().get("attention"):"";
  if(attentionKey&&openedAttentionReportKey!==attentionKey){
    openedAttentionReportKey=attentionKey;
    lastPrintSettings=null;
    openPrintDialog({context:"attention",orientation:"landscape",title:currentDocumentTitle()});
  }else if(!attentionKey)openedAttentionReportKey="";
}

function formatDateTime(value) {
  if(!value) return "—";
  const date=new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
}

function maskAuthEmail(email) {
  const raw = String(email || "").trim();
  if (!raw) return "seu e-mail";
  if (raw.includes("*")) return raw;
  const [local = "", domain = ""] = raw.split("@");
  if (!domain) return raw;
  return `${local.slice(0, 1) || "*"}***@${domain}`;
}

function shortPersonName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return parts.join(" ");
  return parts.slice(0, 2).join(" ");
}

function loginPage() {
  return `<div class="auth-stage">${authBrand}
    <div class="auth-card">
      <h1>Entrar</h1>
      <p class="auth-lead">Painel de projetos sociais</p>
      <form id="login-form" class="panel auth-form">
        <label class="auth-field">
          <span class="auth-label-row"><span>E-mail</span></span>
          <input name="email" type="email" placeholder="nome@now.org" autocomplete="username" required>
        </label>
        <div class="auth-field">
          <div class="auth-label-row">
            <label for="login-password">Senha</label>
            <a href="#entrar" class="auth-forgot-link" data-forgot-password>Esqueceu?</a>
          </div>
          <div class="auth-password-wrap">
            <input id="login-password" name="password" type="password" placeholder="••••••••" autocomplete="current-password" required>
            <span class="auth-password-toggle" role="button" tabindex="0" data-toggle-password aria-label="Mostrar senha" title="Mostrar senha">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
            </span>
          </div>
        </div>
        <button type="submit" class="auth-submit">${isMobileSurface() ? "Entrar" : "Continuar"}</button>
        <p id="login-error" class="notice" role="alert" hidden></p>
      </form>
      <div class="auth-card-footer">
        <span class="auth-footer-muted">Primeiro acesso?</span>
        <a href="#solicitar-acesso" class="auth-footer-link">Solicitar cadastro</a>
      </div>
    </div>
    <div class="auth-shortcuts" aria-hidden="true"><kbd>Enter</kbd><span>continuar</span><span class="auth-dot">·</span><kbd>Esc</kbd><span>voltar</span></div>
  </div>`;
}

function verifyPage() {
  return `<div class="auth-stage">${authBrand}
    <div class="auth-card">
      <h1>Confirme seu e-mail</h1>
      <p class="auth-lead">Enviado para <strong>${esc(maskAuthEmail(loginChallenge?.email))}</strong></p>
      <div class="verify-timer" id="verify-timer" role="timer" aria-label="Tempo restante do código">
        <div class="verify-timer-ring" aria-hidden="true">
          <svg viewBox="0 0 44 44"><circle class="verify-timer-track" cx="22" cy="22" r="18"></circle><circle class="verify-timer-progress" id="verify-ring-progress" cx="22" cy="22" r="18"></circle></svg>
        </div>
        <span class="verify-timer-label">Código válido por</span>
        <strong id="verify-countdown">--:--</strong>
      </div>
      <form id="verify-form" class="panel auth-form">
        <label class="auth-field">
          <span class="auth-label-row"><span>Código de verificação</span></span>
          <span class="auth-code">
            <input class="auth-otp-input" name="code" placeholder="0 0 0 0 0 0" inputmode="numeric" pattern="[0-9]{6,14}" minlength="6" maxlength="14" autocomplete="one-time-code" required>
            ${isMobileSurface() ? `<span class="auth-code-cells" aria-hidden="true">${"<span></span>".repeat(6)}</span>` : ""}
          </span>
        </label>
        <div class="auth-button-stack">
          <button type="submit" class="auth-submit">Entrar com código</button>
          <button type="button" class="button-secondary auth-secondary-btn" id="resend-code">${isMobileSurface() ? "Reenviar código" : "Reenviar link"}</button>
        </div>
        <p id="verify-error" class="notice" role="alert" hidden></p>
      </form>
      <div class="auth-card-footer is-centered">
        <a href="#entrar" class="auth-back-link">Voltar ao login</a>
      </div>
    </div>
    <div class="auth-shortcuts" aria-hidden="true"><kbd>Enter</kbd><span>confirmar</span><span class="auth-dot">·</span><kbd>Esc</kbd><span>limpar</span></div>
  </div>`;
}

// Mantém um campo nativo para o preenchimento automático, a colagem e leitores de tela.
function bindVerificationCode(form) {
  const input = form.elements.code;
  const cells = form.querySelector(".auth-code-cells");
  const update = () => {
    if (!cells) return;
    // Algumas instalações enviam códigos maiores. Nesse caso, exiba o campo inteiro.
    input.parentElement.classList.toggle("segmented", input.value.length <= cells.childElementCount);
    const position = Math.min(input.selectionStart, cells.childElementCount - 1);
    Array.from(cells.children).forEach((cell, index) => cell.classList.toggle("current", index === position));
  };
  input.oninput = () => {
    const numbers = input.value.replace(/\D/g, "");
    if (input.value !== numbers) input.value = numbers;
    update();
  };
  input.addEventListener("selectionchange", update);
  input.onfocus = update;
  update();
}

function startVerifyCountdown() {
  if (verifyCountdownTimer) { clearInterval(verifyCountdownTimer); verifyCountdownTimer = null; }
  const display = $("#verify-countdown");
  const ring = $("#verify-ring-progress");
  const timer = $("#verify-timer");
  if (!display || !loginChallenge) return;
  const expiresAt = Number(loginChallenge.expiresAtMs);
  const issuedAt = Number(loginChallenge.issuedAtMs) || Date.now();
  const total = Math.max(expiresAt - issuedAt, 1);
  const circumference = 2 * Math.PI * 18;
  if (ring) { ring.style.strokeDasharray = String(circumference); ring.style.strokeDashoffset = "0"; }
  const tick = () => {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      clearInterval(verifyCountdownTimer); verifyCountdownTimer = null;
      clearLoginChallenge();
      toast("Código expirado. Solicite um novo código.");
      if (location.hash === "#entrar") render(); else location.hash = "entrar";
      return;
    }
    display.textContent = countdownText(remaining);
    if (timer) timer.setAttribute("aria-label", `Código válido por ${countdownText(remaining)}`);
    if (ring) {
      const ratio = Math.max(0, Math.min(1, remaining / total));
      ring.style.strokeDashoffset = String(circumference * (1 - ratio));
    }
    if (timer) timer.classList.toggle("is-warning", remaining <= 60_000);
  };
  tick();
  verifyCountdownTimer = setInterval(tick, 1000);
}

function unitSelectionPage() {
  const unitItems = auth?.units || [];
  const keyHints = unitItems.slice(0, 9).map((_, index) => `<kbd>${index + 1}</kbd>`).join("");
  return `<div class="auth-stage">${authBrand}
    <div class="auth-card unit-selection">
      <h1>Escolha a unidade</h1>
      <p class="auth-lead">Escopo de acesso isolado por unidade</p>
      <div class="unit-options">${unitItems.map((unit, index) => `<button type="button" class="unit-option" data-unit="${unit.id}" data-unit-key="${index + 1}"><span class="unit-option-main"><span class="unit-status-dot" aria-hidden="true"></span><strong>${esc(unit.name)}</strong></span><span class="unit-option-meta" aria-hidden="true"><kbd>${index + 1}</kbd><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg></span></button>`).join("") || '<p class="notice">Nenhuma unidade liberada. Procure a direção da unidade.</p>'}</div>
      <div class="auth-card-footer">
        <span class="auth-footer-muted">${esc(shortPersonName(auth?.name) || "Conta")}</span>
        <button type="button" class="link-button auth-logout-inline" id="unit-logout-button">Sair</button>
      </div>
    </div>
    <div class="auth-shortcuts" aria-hidden="true">${keyHints ? `${keyHints}<span>selecionar</span><span class="auth-dot">·</span>` : ""}<kbd>Esc</kbd><span>voltar</span></div>
  </div>`;
}

function accessRequestPage() {
  return `<div class="auth-stage is-wide">${authBrand}
    <div class="auth-card">
      <h1>Solicitar cadastro</h1>
      <p class="auth-lead">Envie seus dados para análise da direção da unidade</p>
      <form id="access-request-form" class="panel auth-form">
        <label class="auth-field"><span class="auth-label-row"><span>Nome completo *</span></span><input name="fullName" placeholder="Seu nome completo" required></label>
        <div class="auth-field-row">
          <label class="auth-field"><span class="auth-label-row"><span>CPF</span></span><input name="cpf" placeholder="000.000.000-00" inputmode="numeric"></label>
          <label class="auth-field"><span class="auth-label-row"><span>Telefone</span></span><input name="phone" placeholder="(00) 90000-0000" inputmode="tel"></label>
        </div>
        <label class="auth-field"><span class="auth-label-row"><span>E-mail *</span></span><input name="email" type="email" placeholder="nome@now.org" required></label>
        <div class="auth-field-row">
          <label class="auth-field"><span class="auth-label-row"><span>Nascimento</span></span><input name="birthDate" type="date"></label>
          <label class="auth-field"><span class="auth-label-row"><span>Unidade *</span></span><select name="unit" required><option value="">Selecione</option><option value="1">ASU - Mutuns</option><option value="2">ASU - R. de Palha</option></select></label>
        </div>
        <label class="auth-field"><span class="auth-label-row"><span>Mensagem</span></span><textarea name="message" rows="2" placeholder="Vínculo ou função na unidade"></textarea></label>
        <button type="submit" class="auth-submit">Enviar solicitação</button>
      </form>
      <div class="auth-card-footer">
        <span class="auth-footer-muted">Já possui acesso?</span>
        <a href="#entrar" class="auth-footer-link">Voltar ao login</a>
      </div>
    </div>
    <div class="auth-shortcuts" aria-hidden="true"><kbd>Enter</kbd><span>enviar</span><span class="auth-dot">·</span><kbd>Esc</kbd><span>voltar</span></div>
  </div>`;
}

const permissionModuleLabels={access:"Acessos",academic:"Acadêmico",bazaar:"Bazar",calendar:"Calendário",communication:"Comunicação",diary:"Diário de classe",documents:"Documentos",enrollment:"Matrículas",events:"Eventos",finance:"Financeiro",gallery:"Galeria",grades:"Notas e frequência",hr:"Equipe",incidents:"Ocorrências",intelligence:"Inteligência",lessons:"Planejamento de aulas",network:"Rede",people:"Pessoas",profile:"Perfil",records:"Registros de aula",reports:"Relatórios",schedules:"Horários",settings:"Configurações",stock:"Estoque"};
const permissionModuleLabel=module=>permissionModuleLabels[module]||module;

async function usersPage() {
  const [users, profiles, people] = await Promise.all([
    request("/api/v1/access/users"),
    request("/api/v1/access/profiles"),
    request(`/api/v1/units/${currentUnit}/people`).catch(()=>[])
  ]);
  const manageableProfiles=profiles.filter(profile=>profile.manageable!==false);
  window.accessProfiles=manageableProfiles;window.accessPeople=people;
  const profileOptions=options(manageableProfiles.map(profile=>({id:profile.id,name:`${profile.name} — ${profile.code}`})),undefined,"Selecione o perfil");
  const personOptions=options(people.map(person=>({id:person.id,name:`${person.name} — ${person.category}`})),undefined,"Selecione a pessoa");
  const inviteDialog=hasPermission("users.invite")?`<dialog id="invite-dialog" aria-labelledby="invite-dialog-title"><header class="enrollment-action-head"><div><strong id="invite-dialog-title">Convidar pessoa para esta unidade</strong></div><button type="button" class="icon-action" data-close-invite aria-label="Fechar" title="Fechar">${icons.close}</button></header><form id="invite-form" class="stacked-form">
    <label>Pessoa *<select name="personId" required>${personOptions}</select></label>
    <label>E-mail de acesso<input name="email" type="email" placeholder="Se vazio, usa o e-mail da pessoa"></label>
    <label>Perfil *<select name="profileId" required>${profileOptions}</select></label>
    <label>Válido de<input name="validFrom" type="date"></label>
    <label>Válido até<input name="validUntil" type="date"></label>
    <div class="actions"><button type="submit">Gerar convite</button><button type="button" class="button-secondary modal-cancel" data-close-invite>Cancelar</button></div>
  </form></dialog>`:"";
  const rows=users.map(user=>`<tr>
    <td>${esc(user.name)}</td>
    <td>${esc(user.email||"—")}</td>
    <td><span class="access-row-status">${esc(user.status)}</span></td>
    <td>${user.lastLoginAt?esc(formatDateTime(user.lastLoginAt)):"—"}</td>
    <td>${user.unitId?`${esc(user.unitName)} · ${esc(user.profileName)}${user.validUntil?` · até ${formatDate(user.validUntil)}`:""}`:"Sem unidade"}</td>
    <td class="row-actions">
      ${user.unitId&&hasPermission("users.manage")?`<button type="button" class="icon-action" data-edit-access="${user.appUserId}" data-access-id="${user.accessId||""}" data-unit="${user.unitId}" data-profile="${user.profileId||""}" data-active="${user.active}" data-user-name="${esc(user.name)}" data-valid-from="${esc(user.validFrom||"")}" data-valid-until="${esc(user.validUntil||"")}" aria-label="Editar acesso de ${esc(user.name)}" title="Editar">${icons.edit}</button>`:""}
      ${user.unitId&&hasPermission("users.permissions")?`<button type="button" class="icon-action" data-user-permissions="${user.appUserId}" data-unit="${user.unitId}" data-user-name="${esc(user.name)}" aria-label="Permissões de ${esc(user.name)}" title="Permissões">${icons.key}</button>`:""}
      ${hasPermission("users.manage")?(user.status==="ACTIVE"?`<button type="button" class="icon-action danger" data-disable-user="${user.appUserId}" data-user-name="${esc(user.name)}" aria-label="Desativar acesso de ${esc(user.name)}" title="Desativar">${icons.block}</button>`:`<button type="button" class="icon-action" data-enable-user="${user.appUserId}" aria-label="Ativar acesso de ${esc(user.name)}" title="Ativar">${icons.check}</button>`):""}
    </td>
  </tr>`).join("");
  return `<p>${users.length} vínculo(s) de acesso.</p>${table(["Pessoa","E-mail","Situação","Último acesso","Unidade / perfil","Ações"],rows)}${inviteDialog}`;
}

async function invitationsPage() {
  const [invitations,profiles,people]=await Promise.all([request("/api/v1/access/invitations"),request("/api/v1/access/profiles"),request(`/api/v1/units/${currentUnit}/people`).catch(()=>[])]);
  window.accessProfiles=profiles.filter(profile=>profile.manageable!==false);window.accessPeople=people;
  const personOptions=options(people.map(person=>({id:person.id,name:`${person.name} — ${person.category}`})));
  const profileOptions=options(window.accessProfiles.map(profile=>({id:profile.id,name:`${profile.name} — ${profile.code}`})));
  const rows=invitations.map(item=>`<tr>
    <td>${esc(item.personName||item.email)}</td>
    <td>${esc(item.email)}</td>
    <td>${esc(item.unitName)}</td>
    <td>${esc(item.profileName)}</td>
    <td>${esc(item.status)}</td>
    <td>${item.expiresAt?esc(formatDateTime(item.expiresAt)):"—"}</td>
    <td class="row-actions">
      ${!['ACCEPTED','CANCELLED','EXPIRED'].includes(item.status)&&hasPermission("users.invite")?`<button type="button" class="icon-action" data-edit-invitation="${item.id}" data-unit="${item.unitId}" data-email="${esc(item.email)}" data-person="${item.personId||""}" data-profile="${item.profileId}" data-valid-from="${esc(item.validFrom||"")}" data-valid-until="${esc(item.validUntil||"")}" aria-label="Editar convite de ${esc(item.personName||item.email)}" title="Editar convite">${icons.edit}</button>`:""}
      ${item.status==="PENDING_APPROVAL"&&hasPermission("users.approve")?`<button type="button" class="icon-action" data-approve-invitation="${item.id}" aria-label="Aprovar convite de ${esc(item.personName||item.email)}" title="Aprovar">${icons.check}</button>`:""}
      ${["APPROVED","SENT"].includes(item.status)&&hasPermission("users.invite")?`<button type="button" class="icon-action" data-resend-invitation="${item.id}" data-email="${esc(item.email)}" aria-label="Reenviar convite de ${esc(item.personName||item.email)}" title="Reenviar">${icons.send}</button>`:""}
      ${!["ACCEPTED","CANCELLED"].includes(item.status)&&hasPermission("users.invite")?`<button type="button" class="icon-action danger" data-cancel-invitation="${item.id}" aria-label="Cancelar convite de ${esc(item.personName||item.email)}" title="Cancelar">${icons.close}</button>`:""}
    </td>
  </tr>`).join("");
  const dialog=`<dialog id="edit-invitation-dialog" aria-labelledby="edit-invitation-title"><header class="enrollment-action-head"><div><strong id="edit-invitation-title">Editar convite</strong></div><button type="button" class="icon-action" data-close-edit-invitation aria-label="Fechar" title="Fechar">${icons.close}</button></header><form id="edit-invitation-form" class="stacked-form"><label>Pessoa *<select name="personId" required>${personOptions}</select></label><label>E-mail de acesso<input name="email" type="email"></label><label>Perfil *<select name="profileId" required>${profileOptions}</select></label><label>Válido de<input name="validFrom" type="date"></label><label>Válido até<input name="validUntil" type="date"></label><div class="actions"><button type="submit">Salvar alterações</button><button type="button" class="button-secondary modal-cancel" data-close-edit-invitation>Cancelar</button></div></form></dialog>`;
  return table(["Pessoa","E-mail","Unidade","Perfil","Situação","Expira","Ações"],rows)+dialog;
}

async function accessRequestsPage() {
  const [requests,profiles]=await Promise.all([request("/api/v1/access/requests"),request("/api/v1/access/profiles")]);
  window.accessProfiles=profiles;
  const rows=requests.map(item=>`<tr>
    <td>${esc(item.fullName)}</td>
    <td>${esc(item.cpf||"—")}</td>
    <td>${esc(item.email||"—")}</td>
    <td>${esc(item.unitName)}</td>
    <td>${esc(item.requestedProfileName||"—")}</td>
    <td>${esc(item.status)}</td>
    <td>${esc(formatDateTime(item.createdAt))}</td>
    <td class="row-actions">
      ${item.status==="PENDING"&&hasPermission("users.approve")?`<button type="button" class="icon-action" data-approve-request="${item.id}" aria-label="Aprovar solicitação de ${esc(item.fullName)}" title="Aprovar">${icons.check}</button><button type="button" class="icon-action danger" data-reject-request="${item.id}" aria-label="Rejeitar solicitação de ${esc(item.fullName)}" title="Rejeitar">${icons.close}</button>`:""}
    </td>
  </tr>`).join("");
  return pageTitle("Solicitações de acesso")+table(["Nome","CPF","E-mail","Unidade","Perfil solicitado","Situação","Criado em","Ações"],rows);
}

async function profilesPage() {
  const profiles=await request("/api/v1/access/profiles");
  const rows=profiles.map(item=>`<tr>
    <td>${esc(item.name)}</td>
    <td>${esc(item.scope)}</td>
    <td>${item.rank}</td>
    <td>${esc(item.description)}</td>
    <td>${item.manageable?"Sim":"Não"}</td>
  </tr>`).join("");
  return pageTitle("Perfis e permissões")+table(["Perfil","Escopo","Rank","Descrição","Gerenciável"],rows);
}

async function auditPage() {
  const logs=await request("/api/v1/access/audit?limit=100");
  const rows=logs.map(item=>`<tr>
    <td>${esc(formatDateTime(item.occurredAt))}</td>
    <td>${esc(item.actor||"—")}</td>
    <td>${esc(item.unitName||"—")}</td>
    <td>${esc(item.action)}</td>
    <td>${esc(item.entityType)}${item.entityId?` · ${esc(item.entityId)}`:""}</td>
    <td><code>${esc(item.beforeData||"—")}</code></td>
    <td><code>${esc(item.afterData||"—")}</code></td>
  </tr>`).join("");
  return pageTitle("Auditoria de acessos")+table(["Data","Ator","Unidade","Ação","Entidade","Antes","Depois"],rows);
}

async function permissionsPage() {
  const [profiles,catalog]=await Promise.all([
    request("/api/v1/access/profiles"),
    request("/api/v1/access/permissions")
  ]);
  const requestedProfile=params().get("profile");
  const profile=profiles.find(item=>String(item.id)===requestedProfile)
    ||profiles.find(item=>item.code==="UNIT_DIRECTOR")
    ||profiles[0];
  if(!profile)return '<p class="notice">Nenhum perfil de acesso está disponível.</p>';
  const selectedPermissions=await request(`/api/v1/access/profiles/${profile.id}/permissions`);
  const permissionSet=new Set(selectedPermissions);
  const modules=[...new Set(catalog.map(item=>item.module))];
  const editable=isNetworkAdmin()&&hasPermission("users.permissions")&&profile.code!=="NETWORK_ADMIN";
  const moduleNames=new Map(modules.map(module=>[module,permissionModuleLabel(module)]));
  const moduleNav=modules.map((module,index)=>{const count=catalog.filter(item=>item.module===module).length;return `<button type="button" class="permission-module-link ${index===0?"is-active":""}" data-profile-permission-module="${esc(module)}" data-total="${count}" aria-current="${index===0?"true":"false"}"><span>${esc(moduleNames.get(module))}</span><small>${count}</small></button>`;}).join("");
  const panes=modules.map((module,index)=>{
    const items=catalog.filter(item=>item.module===module);
    return `<section class="permission-module-pane" data-profile-permission-pane="${esc(module)}" ${index?"hidden":""}><header class="permission-module-heading"><div><h3>${esc(moduleNames.get(module))}</h3></div><span class="permission-module-count">${items.filter(item=>permissionSet.has(item.code)).length} de ${items.length} permissões ativas</span></header><div class="profile-permission-list">${items.map(item=>`<label class="profile-permission-row" data-profile-permission-row data-profile-permission-text="${esc(item.description.toLowerCase())}"><span class="profile-permission-name">${esc(item.description)}</span><span class="profile-permission-toggle"><input type="checkbox" data-profile-permission="${esc(item.code)}" aria-label="Permitir ${esc(item.description)}" ${permissionSet.has(item.code)?"checked":""} ${editable?"":"disabled"}><span class="profile-permission-track" aria-hidden="true"></span></span></label>`).join("")}</div></section>`;
  }).join("");
  const notice=profile.code==="NETWORK_ADMIN"
    ? '<p class="notice profile-permission-notice">O Administrador da rede mantém acesso irrestrito e não pode ser editado.</p>'
    : !editable?'<p class="notice profile-permission-notice">Somente o Administrador da rede pode editar permissões dos perfis.</p>':"";
  const activeCount=selectedPermissions.length;
  return `<section class="profile-permission-manager"><div class="profile-permission-toolbar"><label>Perfil de acesso<select id="profile-permission-profile" data-current-profile="${profile.id}">${profiles.map(item=>`<option value="${item.id}" ${item.id===profile.id?"selected":""}>${esc(item.name)}</option>`).join("")}</select></label><label class="permission-search"><span aria-hidden="true">⌕</span><input type="search" id="profile-permission-search" placeholder="Buscar permissões" aria-label="Buscar permissões"></label></div>${notice}<form id="profile-permission-form" class="profile-permission-form" data-profile="${profile.id}" data-editable="${editable}"><div class="profile-permission-editor"><nav class="permission-module-nav" aria-label="Módulos de permissão">${moduleNav||"<p>Nenhum módulo disponível.</p>"}</nav><div class="profile-permission-content">${panes||"<p>Nenhuma permissão cadastrada.</p>"}<p class="permission-search-empty" hidden>Nenhuma permissão corresponde à busca.</p></div></div><footer class="profile-permission-footer"><span data-profile-permission-count>${activeCount} permissões ativas para ${esc(profile.name)}</span>${editable?'<button type="submit" class="permission-save">Salvar alterações</button>':""}</footer></form></section>`;
}

async function accessPage(tab) {
  const renderers={usuarios:usersPage,convites:invitationsPage,solicitacoes:accessRequestsPage,perfis:profilesPage,permissoes:permissionsPage,auditoria:auditPage};
  const content=await (renderers[tab]||usersPage)();
  const withoutHeading=content.replace(/^<div class="page-heading"><div><h1>.*?<\/h1><\/div>.*?<\/div>/,"");
  const tabs=moduleTabs(accessTabs.map(item=>({...item,href:`#usuarios?tab=${item.key}`})),tab,"Seções de usuários e acessos");
  const headingActions=`<div class="actions page-heading-actions" data-heading-actions>${tab==="usuarios"&&hasPermission("users.invite")?`<button type="button" class="icon-action" data-open-invite aria-label="Convidar pessoa" title="Convidar pessoa">${icons.plus}</button>`:""}<button type="button" class="icon-action" data-print-report aria-label="Imprimir ${esc(accessTabs.find(item=>item.key===tab)?.label||"aba")}" title="Imprimir">${icons.print}</button></div>`;
  return pageTitle("Usuários",headingActions)+tabs+withoutHeading;
}

function bindAuth(route) {
  if (window.__authKeyHandler) {
    document.removeEventListener("keydown", window.__authKeyHandler);
    window.__authKeyHandler = null;
  }
  const loginForm=$("#login-form");
  const passwordToggle=$("[data-toggle-password]");
  if(passwordToggle){
    const toggleVis=()=>{
      const input=$("#login-password");
      if(!input)return;
      const reveal=input.type==="password";
      input.type=reveal?"text":"password";
      passwordToggle.setAttribute("aria-label",reveal?"Ocultar senha":"Mostrar senha");
      passwordToggle.setAttribute("title",reveal?"Ocultar senha":"Mostrar senha");
      passwordToggle.classList.toggle("is-active",reveal);
    };
    passwordToggle.onclick=toggleVis;
    passwordToggle.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();toggleVis();}};
  }
  const forgotLink=$("[data-forgot-password]");
  if(forgotLink)forgotLink.onclick=event=>{event.preventDefault();toast("Recuperação de senha em implementação.");};
  if(loginForm)loginForm.onsubmit=async event=>{
    event.preventDefault();
    if(loginForm.dataset.busy)return;
    loginForm.dataset.busy="true";
    const button=loginForm.querySelector("button");
    if(button)button.disabled=true;
    try{
      const raw=Object.fromEntries(new FormData(loginForm));
      const result=await request("/api/v1/auth/login",{method:"POST",body:JSON.stringify({email:raw.email,password:raw.password})});
      dirtyForms.clear();
      if(result?.userId){auth=result;clearLoginChallenge();if(auth.selectedUnit){currentUnit=Number(auth.selectedUnit)||currentUnit;localStorage.setItem("asu-unit",currentUnit);}location.hash="inicio";render();return;}
      saveLoginChallenge(result);location.hash="verificar";render();
    }catch(error){
      const box=$("#login-error");if(box){box.hidden=false;box.textContent=error.message||"Falha no login.";}
      console.error("Now login:",error.status,error.message);reportError(error);
    }finally{
      delete loginForm.dataset.busy;
      if(button)button.disabled=false;
    }
  };
  const verifyForm=$("#verify-form");
  if (verifyForm) {
    bindVerificationCode(verifyForm);
    startVerifyCountdown();
  }
  if(verifyForm)verifyForm.onsubmit=async event=>{
    event.preventDefault();
    if(verifyForm.dataset.busy)return;
    verifyForm.dataset.busy="true";
    const button=verifyForm.querySelector("button");
    if(button)button.disabled=true;
    try{
      const code=String(new FormData(verifyForm).get("code")||"").replace(/\s+/g,"");
      auth=await request("/api/v1/auth/verify",{method:"POST",body:JSON.stringify({challengeId:loginChallenge.challengeId,code})});
      dirtyForms.clear();
      clearLoginChallenge();
      if(auth.selectedUnit){currentUnit=auth.selectedUnit;localStorage.setItem("asu-unit",currentUnit);}
      location.hash="inicio";render();
    }catch(error){
      const box=$("#verify-error");if(box){box.hidden=false;box.textContent=error.message||"Falha na verificação.";}
      console.error("Now verify:",error.status,error.message);reportError(error);
    }finally{
      delete verifyForm.dataset.busy;
      if(button)button.disabled=false;
    }
  };
  const resend=$("#resend-code");
  if(resend)resend.onclick=async()=>{
    if(resend.disabled)return;
    resend.disabled=true;
    try{
      const updated=await request("/api/v1/auth/resend",{method:"POST",body:JSON.stringify({challengeId:loginChallenge.challengeId})});
      if(updated?.challengeId) saveLoginChallenge(updated);
      verifyForm.reset();
      verifyForm.elements.code.focus();
      $("#verify-error").hidden = true;
      startVerifyCountdown();
      toast("Novo código enviado.");
    }
    catch(error){reportError(error);}
    finally{setTimeout(()=>{resend.disabled=false;},60000);}
  };
  const backToLogin=verifyForm?.closest(".auth-card")?.querySelector('a[href="#entrar"]');
  if(backToLogin) backToLogin.onclick=()=>clearLoginChallenge();
  const requestForm=$("#access-request-form");
  if(requestForm)requestForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(requestForm));await request("/api/v1/auth/access-request",{method:"POST",body:JSON.stringify({...raw,unit:Number(raw.unit)})});toast("Solicitação enviada. Aguarde a análise da direção.");location.hash="entrar";render();}catch(error){reportError(error);}};
  document.querySelectorAll("[data-unit]").forEach(button=>button.onclick=async()=>{try{auth=await request("/api/v1/auth/select-unit",{method:"POST",body:JSON.stringify({unit:Number(button.dataset.unit)})});currentUnit=Number(button.dataset.unit);localStorage.setItem("asu-unit",currentUnit);location.hash="inicio";render();}catch(error){reportError(error);}});
  const unitLogout=$("#unit-logout-button");
  if(unitLogout)unitLogout.onclick=logout;
  window.__authKeyHandler=event=>{
    if(!document.body.classList.contains("auth-mode"))return;
    const tag=event.target?.tagName;
    const isUnitScreen=Boolean($(".unit-selection"));
    if(isUnitScreen && !event.metaKey && !event.ctrlKey && !event.altKey && /^[1-9]$/.test(event.key) && tag!=="INPUT" && tag!=="TEXTAREA"){
      const btn=$(`[data-unit-key="${event.key}"]`);
      if(btn){event.preventDefault();btn.click();return;}
    }
    if(event.key==="Escape"){
      if(verifyForm){
        const codeInput=verifyForm.querySelector('[name="code"]');
        if(codeInput){event.preventDefault();codeInput.value="";codeInput.focus();codeInput.dispatchEvent(new Event("input"));}
      } else if(isUnitScreen && unitLogout){
        event.preventDefault();unitLogout.click();
      } else if(requestForm){
        event.preventDefault();location.hash="entrar";render();
      }
    }
  };
  document.addEventListener("keydown", window.__authKeyHandler);
}

function bindAccess(route) {
  const profilePermissionSelect=$("#profile-permission-profile");
  const profilePermissionForm=$("#profile-permission-form");
  if(profilePermissionSelect)profilePermissionSelect.onchange=()=>{
    if(profilePermissionForm?.dataset.dirty==="true"&&!confirm("Descartar as alterações ainda não salvas?")){
      profilePermissionSelect.value=profilePermissionSelect.dataset.currentProfile||profilePermissionForm.dataset.profile;
      return;
    }
    location.hash=`usuarios?tab=permissoes&profile=${encodeURIComponent(profilePermissionSelect.value)}`;
  };
  if(profilePermissionForm){
    const setProfileModule=module=>{
      profilePermissionForm.querySelectorAll("[data-profile-permission-module]").forEach(button=>{
        const active=button.dataset.profilePermissionModule===module;
        button.classList.toggle("is-active",active);
        button.setAttribute("aria-current",String(active));
      });
      profilePermissionForm.querySelectorAll("[data-profile-permission-pane]").forEach(pane=>pane.hidden=pane.dataset.profilePermissionPane!==module);
    };
    profilePermissionForm.querySelectorAll("[data-profile-permission-module]").forEach(button=>button.onclick=()=>setProfileModule(button.dataset.profilePermissionModule));
    const filter=$("#profile-permission-search");
    if(filter)filter.oninput=()=>{
      const term=filter.value.trim().toLowerCase();let firstModule="";let total=0;
      profilePermissionForm.querySelectorAll("[data-profile-permission-pane]").forEach(pane=>{
        const rows=[...pane.querySelectorAll("[data-profile-permission-row]")];let visible=0;
        rows.forEach(item=>{const show=!term||item.dataset.profilePermissionText.includes(term);item.hidden=!show;if(show)visible++;});
        const moduleButton=profilePermissionForm.querySelector(`[data-profile-permission-module="${CSS.escape(pane.dataset.profilePermissionPane)}"]`);
        if(moduleButton){moduleButton.hidden=Boolean(term)&&visible===0;moduleButton.querySelector("small").textContent=String(visible);}
        if(visible){total+=visible;if(!firstModule)firstModule=pane.dataset.profilePermissionPane;}
      });
      profilePermissionForm.querySelector(".permission-search-empty").hidden=total>0;
      if(term)setProfileModule(firstModule);
      else{
        profilePermissionForm.querySelectorAll("[data-profile-permission-module]").forEach(button=>{button.hidden=false;button.querySelector("small").textContent=button.dataset.total;});
        const first=profilePermissionForm.querySelector("[data-profile-permission-module]");if(first)setProfileModule(first.dataset.profilePermissionModule);
      }
    };
    const updateProfilePermissionSummary=()=>{
      profilePermissionForm.dataset.dirty="true";
      const checked=profilePermissionForm.querySelectorAll("[data-profile-permission]:checked").length;
      const name=profilePermissionSelect?.selectedOptions[0]?.textContent||"perfil";
      profilePermissionForm.querySelector("[data-profile-permission-count]").textContent=`${checked} permissões ativas para ${name}`;
      profilePermissionForm.querySelectorAll("[data-profile-permission-pane]").forEach(pane=>{
        const count=pane.querySelectorAll("[data-profile-permission]:checked").length;
        const total=pane.querySelectorAll("[data-profile-permission]").length;
        pane.querySelector(".permission-module-count").textContent=`${count} de ${total} permissões ativas`;
      });
    };
    profilePermissionForm.querySelectorAll("[data-profile-permission]").forEach(input=>input.addEventListener("change",updateProfilePermissionSummary));
    profilePermissionForm.onsubmit=async event=>{
      event.preventDefault();
      if(profilePermissionForm.dataset.editable!=="true")return;
      const submit=profilePermissionForm.querySelector('[type="submit"]');if(submit)submit.disabled=true;
      try{
        const permissions=[...profilePermissionForm.querySelectorAll("[data-profile-permission]:checked")].map(input=>input.dataset.profilePermission);
        await request(`/api/v1/access/profiles/${profilePermissionForm.dataset.profile}/permissions`,{method:"PUT",body:JSON.stringify({permissions})});
        profilePermissionForm.dataset.dirty="false";toast("Permissões do perfil atualizadas.");await render();
      }catch(error){reportError(error);}
      finally{if(submit)submit.disabled=false;}
    };
  }
  const inviteDialog=$("#invite-dialog");
  document.querySelector("[data-open-invite]")?.addEventListener("click",()=>{if(inviteDialog)showRoutedDialog(inviteDialog,"modal","novo-convite");});
  inviteDialog?.querySelectorAll("[data-close-invite]").forEach(button=>button.addEventListener("click",()=>inviteDialog.close()));
  const inviteForm=$("#invite-form");
  if(inviteForm)inviteForm.onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(inviteForm));const invitation=await request("/api/v1/access/invitations",{method:"POST",body:JSON.stringify({personId:Number(raw.personId),unit:currentUnit,profileId:Number(raw.profileId),email:raw.email||null,validFrom:raw.validFrom||null,validUntil:raw.validUntil||null})});inviteDialog?.close();const detail=invitation.code?`Código de verificação: ${invitation.code}`:"Convite registrado.";if(invitation.inviteLink)prompt(`${detail}\nLink do convite:`,invitation.inviteLink);else prompt(detail,invitation.code||"");toast("Convite criado.");await render();}catch(error){reportError(error);}};
  document.querySelectorAll("[data-edit-access]").forEach(button=>button.onclick=()=>{
    const profiles=window.accessProfiles||[];
    const dialog=document.createElement("dialog");
    dialog.className="settings-dialog access-edit-dialog";
    dialog.setAttribute("aria-labelledby","access-edit-title");
    dialog.innerHTML=`<header><div><h2 id="access-edit-title">Editar acesso</h2></div><button class="icon-action access-edit-close" type="button" aria-label="Fechar edição">${icons.close}</button></header><form class="access-edit-form"><section class="access-edit-section"><label>Perfil *<select name="profileId" required>${options(profiles.map(profile=>({id:profile.id,name:profile.name})),Number(button.dataset.profile))}</select></label></section><section class="access-edit-section"><div class="access-edit-section-heading"><h3>Período de validade</h3><p>Defina quando este acesso começa e termina.</p></div><div class="access-edit-dates"><label>Válido de<input name="validFrom" type="date"></label><label>Válido até<input name="validUntil" type="date"></label></div></section><section class="access-edit-section"><label class="settings-switch-row"><span class="settings-switch-copy"><strong>Acesso ativo</strong><small>Quando desativado, a pessoa não poderá entrar nesta unidade.</small></span><input type="checkbox" name="active" ${button.dataset.active==="true"?"checked":""}><span class="settings-switch-track" aria-hidden="true"></span></label></section><div class="actions access-edit-actions"><button type="submit">Salvar alterações</button><button type="button" class="button-secondary modal-cancel">Cancelar</button></div></form>`;
    document.body.append(dialog);
    dialog.querySelector(".access-edit-close").onclick=()=>dialog.close();
    dialog.querySelector('[name="validFrom"]').value=button.dataset.validFrom||"";
    dialog.querySelector('[name="validUntil"]').value=button.dataset.validUntil||"";
    dialog.onclose=()=>dialog.remove();
    dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(event.target));await request(`/api/v1/access/users/${button.dataset.editAccess}`,{method:"PUT",body:JSON.stringify({accessId:button.dataset.accessId?Number(button.dataset.accessId):null,unit:Number(button.dataset.unit),profileId:Number(raw.profileId),validFrom:raw.validFrom||null,validUntil:raw.validUntil||null,active:raw.active==="on"})});dialog.close();toast("Acesso atualizado.");await render();}catch(error){reportError(error);}};
    dialog.showModal();
  });
  document.querySelectorAll("[data-user-permissions]").forEach(button=>button.onclick=async()=>{
    try {
      const [catalog,current]=await Promise.all([
        request("/api/v1/access/permissions"),
        request(`/api/v1/access/users/${button.dataset.userPermissions}/permissions?unit=${button.dataset.unit}`)
      ]);
      const profileSet=new Set(current.profilePermissions||[]);
      const overrides=new Map((current.overrides||[]).map(item=>[item.code,item]));
      const modules=[...new Set(catalog.map(item=>item.module))];
      const moduleNames=new Map(modules.map(module=>[module,permissionModuleLabel(module)]));
      const groups=modules.map((module,index)=>`<section class="permission-module-pane" data-permission-pane="${esc(module)}" ${index?"hidden":""}>
        <header class="permission-module-heading"><div><span class="permission-module-kicker">Área de acesso</span><h3>${esc(permissionModuleLabel(module))}</h3><p>Defina o que este usuário pode fazer nesta área.</p></div><span class="permission-module-count">${catalog.filter(item=>item.module===module).length} permissões</span></header>
        <div class="permission-matrix"><div class="permission-matrix-head"><span>Permissão</span><span>Acesso</span><span>Escopo</span></div>${catalog.filter(item=>item.module===module).map(item=>{
        const override=overrides.get(item.code);
        const value=override?.effect||"inherit";
        const scope=override?.scope||"";
        const base=profileSet.has(item.code)?"permitido":"negado";
        return `<div class="permission-row" data-permission-row data-permission-text="${esc(`${item.code} ${item.description}`.toLowerCase())}"><span class="permission-row-name"><strong>${esc(item.description)}</strong><code>${esc(item.code)}</code></span><label class="permission-control-label"><span class="permission-mobile-label">Acesso</span><select data-permission="${esc(item.code)}" aria-label="Acesso: ${esc(item.description)}" ${current.editable?"":"disabled"}><option value="inherit" ${value==="inherit"?"selected":""}>Herdar do perfil · ${base}</option><option value="GRANT" ${value==="GRANT"?"selected":""}>Permitir</option><option value="DENY" ${value==="DENY"?"selected":""}>Negar</option></select></label><label class="permission-control-label"><span class="permission-mobile-label">Escopo</span><select data-permission-scope="${esc(item.code)}" aria-label="Escopo: ${esc(item.description)}" ${current.editable?"":"disabled"}><option value="">Herdar escopo</option><option value="OWN" ${scope==="OWN"?"selected":""}>Próprio</option><option value="CLASS" ${scope==="CLASS"?"selected":""}>Turmas vinculadas</option><option value="UNIT" ${scope==="UNIT"?"selected":""}>Unidade</option><option value="NETWORK" ${scope==="NETWORK"?"selected":""}>Rede</option></select></label></div>`;
      }).join("")}</div></section>`).join("");
      const moduleNav=modules.map((module,index)=>`<button type="button" class="permission-module-link ${index===0?"is-active":""}" data-permission-module="${esc(module)}" aria-current="${index===0?"true":"false"}"><span>${esc(moduleNames.get(module))}</span><small>${catalog.filter(item=>item.module===module).length}</small></button>`).join("");
      const dialog=document.createElement("dialog");
      dialog.className="permissions-dialog";
      dialog.setAttribute("aria-labelledby","permission-editor-title");
      dialog.innerHTML=`<form class="permission-editor"><header class="permission-editor-head"><div class="permission-editor-mark" aria-hidden="true">${icons.key}</div><div class="permission-editor-title"><h2 id="permission-editor-title">Permissões de ${esc(button.dataset.userName)}</h2></div><button class="permission-close" type="button" data-cancel aria-label="Fechar" title="Fechar">${icons.close}</button></header>${current.reason?`<p class="notice permission-editor-notice" role="status">${esc(current.reason)}</p>`:""}<div class="permission-editor-tools"><label class="permission-search"><span aria-hidden="true">⌕</span><input type="search" data-permission-filter placeholder="Buscar permissões ou módulos" aria-label="Buscar permissões ou módulos"></label>${current.editable?`<button type="button" class="permission-reset" data-restore-permissions>Restaurar padrão do perfil</button>`:""}</div><div class="permission-editor-body"><nav class="permission-module-nav" aria-label="Módulos de permissão">${moduleNav||"<p>Nenhum módulo disponível.</p>"}</nav><div class="permission-editor-content"><div class="permission-list">${groups||"<p>Nenhuma permissão cadastrada.</p>"}</div><p class="permission-search-empty" hidden>Nenhuma permissão corresponde à busca.</p></div></div><footer class="permission-editor-footer"><span data-permission-summary>${overrides.size} exceção(ões) ao perfil</span><div class="permission-editor-actions">${current.editable?`<button type="button" class="button-secondary" data-cancel>Cancelar</button><button type="submit" class="permission-save">Salvar alterações</button>`:`<button type="button" class="button-secondary" data-cancel>Fechar</button>`}</div></footer></form>`;
      document.body.append(dialog);
      const controls=[...dialog.querySelectorAll("select")];
      const initial=controls.map(control=>control.value);
      const closePermissions=async()=>{
        if(controls.some((control,index)=>control.value!==initial[index])&&!await confirmActionDialog({
          title:"Descartar alterações de permissões?",message:"As mudanças ainda não salvas serão perdidas.",confirmLabel:"Descartar alterações",cancelLabel:"Continuar editando",admin:true
        }))return;
        dialog.close();
      };
      dialog.querySelectorAll("[data-cancel]").forEach(cancel=>cancel.onclick=closePermissions);
      dialog.oncancel=event=>{event.preventDefault();void closePermissions();};
      dialog.onclose=()=>dialog.remove();
      const filter=dialog.querySelector("[data-permission-filter]");
      const setModule=module=>{
        dialog.querySelectorAll("[data-permission-module]").forEach(link=>{const active=link.dataset.permissionModule===module;link.classList.toggle("is-active",active);link.setAttribute("aria-current",String(active));});
        dialog.querySelectorAll("[data-permission-pane]").forEach(pane=>pane.hidden=pane.dataset.permissionPane!==module);
      };
      dialog.querySelectorAll("[data-permission-module]").forEach(link=>link.onclick=()=>setModule(link.dataset.permissionModule));
      if(filter)filter.oninput=()=>{
        const term=filter.value.trim().toLowerCase();let firstModule="";let visibleTotal=0;
        dialog.querySelectorAll("[data-permission-pane]").forEach(pane=>{
          const rows=[...pane.querySelectorAll("[data-permission-row]")];let visible=0;
          rows.forEach(row=>{const show=!term||row.dataset.permissionText.includes(term);row.hidden=!show;if(show)visible++;});
          const moduleLink=dialog.querySelector(`[data-permission-module="${CSS.escape(pane.dataset.permissionPane)}"]`);
          if(moduleLink){moduleLink.hidden=Boolean(term)&&visible===0;const count=moduleLink.querySelector("small");if(count)count.textContent=String(visible);}
          if(visible){visibleTotal+=visible;if(!firstModule)firstModule=pane.dataset.permissionPane;}
        });
        dialog.querySelector(".permission-search-empty").hidden=visibleTotal>0;
        if(term){setModule(firstModule);}
        else {dialog.querySelectorAll("[data-permission-module]").forEach(link=>{link.hidden=false;link.querySelector("small").textContent=String(catalog.filter(item=>item.module===link.dataset.permissionModule).length);});setModule(modules[0]);}
      };
      const restore=dialog.querySelector("[data-restore-permissions]");
      const updateSummary=()=>{const count=[...dialog.querySelectorAll("select[data-permission]")].filter(select=>select.value!=="inherit").length;dialog.querySelector("[data-permission-summary]").textContent=`${count} exceção(ões) ao perfil`;};
      dialog.querySelectorAll("select[data-permission]").forEach(select=>select.addEventListener("change",updateSummary));
      if(restore)restore.onclick=()=>{dialog.querySelectorAll("select[data-permission]").forEach(select=>select.value="inherit");updateSummary();};
      dialog.querySelector("form").onsubmit=async event=>{
        event.preventDefault();
        try {
          const overrides=[...dialog.querySelectorAll("select[data-permission]")].filter(select=>select.value!=="inherit").map(select=>({code:select.dataset.permission,effect:select.value,scope:dialog.querySelector(`select[data-permission-scope="${select.dataset.permission}"]`)?.value||null}));
          await request(`/api/v1/access/users/${button.dataset.userPermissions}/permissions`,{method:"PUT",body:JSON.stringify({unit:Number(button.dataset.unit),overrides})});
          dialog.close();toast("Permissões atualizadas.");await render();
        } catch(error){reportError(error);}
      };
      showRoutedDialog(dialog,"modal",`editar-permissoes-${button.dataset.userPermissions}`);
    } catch(error){reportError(error);}
  });
  document.querySelectorAll("[data-disable-user]").forEach(button=>button.onclick=async()=>{if(!await confirmActionDialog({title:"Desativar usuário",message:`O acesso de <strong>${esc(button.dataset.userName||"este usuário")}</strong> será desativado e todas as sessões serão encerradas.`,confirmLabel:"Desativar usuário",cancelLabel:"Manter acesso",admin:true}))return;try{await request(`/api/v1/access/users/${button.dataset.disableUser}/disable`,{method:"POST"});toast("Usuário desativado.");await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-enable-user]").forEach(button=>button.onclick=async()=>{try{await request(`/api/v1/access/users/${button.dataset.enableUser}/enable`,{method:"POST"});toast("Usuário ativado.");await render();}catch(error){reportError(error);}});
  const editInvitationDialog=$("#edit-invitation-dialog"),editInvitationForm=$("#edit-invitation-form");
  document.querySelectorAll("[data-edit-invitation]").forEach(button=>button.onclick=()=>{
    editInvitationForm.dataset.invitation=button.dataset.editInvitation;
    editInvitationForm.dataset.unit=button.dataset.unit;
    editInvitationForm.elements.personId.value=button.dataset.person||"";
    editInvitationForm.elements.email.value=button.dataset.email||"";
    editInvitationForm.elements.profileId.value=button.dataset.profile||"";
    editInvitationForm.elements.validFrom.value=button.dataset.validFrom||"";
    editInvitationForm.elements.validUntil.value=button.dataset.validUntil||"";
    showRoutedDialog(editInvitationDialog,"modal",`editar-convite-${button.dataset.editInvitation}`);
  });
  editInvitationDialog?.querySelectorAll("[data-close-edit-invitation]").forEach(button=>button.onclick=()=>editInvitationDialog.close());
  if(editInvitationForm)editInvitationForm.onsubmit=async event=>{
    event.preventDefault();
    try{
      const raw=Object.fromEntries(new FormData(editInvitationForm));
      const updated=await request(`/api/v1/access/invitations/${editInvitationForm.dataset.invitation}`,{method:"PUT",body:JSON.stringify({unit:Number(editInvitationForm.dataset.unit)||currentUnit,personId:Number(raw.personId),profileId:Number(raw.profileId),email:raw.email||null,validFrom:raw.validFrom||null,validUntil:raw.validUntil||null})});
      editInvitationDialog.close();
      if(updated.inviteLink)prompt(`Convite atualizado. Link do convite:`,updated.inviteLink);else if(updated.code)prompt("Convite atualizado. Novo código de verificação:",updated.code);
      toast("Convite atualizado.");await render();
    }catch(error){reportError(error);}
  };
  document.querySelectorAll("[data-approve-invitation]").forEach(button=>button.onclick=async()=>{try{const result=await request(`/api/v1/access/invitations/${button.dataset.approveInvitation}/approve`,{method:"POST"});toast(result.inviteLink?"Convite aprovado e enviado.":`Convite aprovado. Código: ${result.code||"—"}`);await render();}catch(error){reportError(error);}});
  document.querySelectorAll("[data-resend-invitation]").forEach(button=>button.onclick=async()=>{
    const id=button.dataset.resendInvitation;
    const confirm=await confirmActionDialog({title:"Reenviar convite?",message:`Confirma o reenvio para <strong>${esc(button.dataset.email)}</strong>?`,confirmLabel:"Sim, reenviar",cancelLabel:"Usar outro e-mail",alternate:true,primary:true,admin:true});
    const endpoint=`/api/v1/access/invitations/${id}`;
    try{
      if(confirm===true){
        const result=await request(`${endpoint}/resend`,{method:"POST"});
        toast(result.status==="SENT"?"Convite reenviado.":result.code?`Envio por e-mail indisponível. Código: ${result.code}`:"Envio por e-mail indisponível.");
      }else{
        if(confirm!=="alternate")return;
        const original=button.closest("tr").querySelector("[data-edit-invitation]");
        if(!original?.dataset.person)throw new Error("Vincule uma pessoa ao convite antes de alterar o e-mail.");
        const email=await confirmActionDialog({title:"Enviar para outro e-mail",message:"Informe o novo endereço do destinatário.",confirmLabel:"Atualizar e enviar",reason:"Novo e-mail *",requiredReason:true,emailField:true,primary:true,admin:true});
        if(!email)return;
        const info=original.dataset;
        const result=await request(endpoint,{method:"PUT",body:JSON.stringify({unit:Number(info.unit)||currentUnit,personId:Number(info.person),profileId:Number(info.profile),email,validFrom:info.validFrom||null,validUntil:info.validUntil||null})});
        toast(result.status==="PENDING_APPROVAL"?"Convite atualizado e encaminhado para aprovação.":result.status==="SENT"?"Convite enviado para o novo endereço.":result.code?`Convite atualizado. Envio por e-mail indisponível. Código: ${result.code}`:"Convite atualizado. Envio por e-mail indisponível.");
      }
      await render();
    }catch(error){reportError(error);}
  });
  document.querySelectorAll("[data-cancel-invitation]").forEach(button=>{
    button.onclick=async()=>{
      if(!await confirmActionDialog({title:"Cancelar convite",message:`O destinatário de <strong>${esc(button.dataset.email||"este convite")}</strong> não poderá mais aceitá-lo.`,confirmLabel:"Cancelar convite",cancelLabel:"Manter convite",admin:true}))return;
      button.disabled=true;
      try{
        await request(`/api/v1/access/invitations/${button.dataset.cancelInvitation}/cancel`,{method:"POST"});
        toast("Convite cancelado.");
        await render();
      }catch(error){
        reportError(error);
      }finally{
        button.disabled=false;
      }
    };
  });
  document.querySelectorAll("[data-approve-request]").forEach(button=>button.onclick=()=>{
    const profiles=window.accessProfiles||[];
    const dialog=document.createElement("dialog");
    dialog.innerHTML=`<form><h2>Aprovar solicitação</h2><label>Perfil *<select name="profileId" required>${options(profiles.map(profile=>({id:profile.id,name:`${profile.name} — ${profile.code}`})))}</select></label><label>Observação<textarea name="notes"></textarea></label><button>Aprovar e gerar convite</button><button type="button" data-cancel>Cancelar</button></form>`;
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
    if(document.body.classList.contains("mobile-shell-active")){
      heading.classList.remove("heading-actions-condensed");
      delete group.dataset.fullWidth;
      return;
    }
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
  showingSavedData = false;
  showingPartialData = false;
  syncOfflineNotice();
  closeEnrollmentCard();
  const pending = pendingFormView || (lastFormView && Date.now() - lastFormView.at < 1200 ? lastFormView : null);
  if (pendingFormView) lastFormView = {...pendingFormView, at: Date.now()};
  pendingFormView = null;
  clearTimeout(pendingFormTimer);
  if (pending && currentUrl() !== pending.url) { history.replaceState(null, "", pending.url); activeUrl=pending.url; }
  let routeState=resolveRoute();
  const scope=mobileRouteScope();
  if (auth?.selectedUnit && routeState.recognized && routeState.route !== "inicio" &&
      !allowsMobileRoute(mobileRouteKey(routeState),scope) && allowsMobileRoute("inicio",scope)) {
    history.replaceState({mobileDesktopOnlyRedirect:true},"","/#inicio");
    activeUrl=currentUrl();
    routeState=resolveRoute();
    toast("Esta área está disponível apenas no desktop.");
  }
  const route=routeState.route;
  if(lastPrintRoute!==route){lastPrintSettings=null;lastPrintRoute=route;}
  if(!auth && !loginChallenge) restoreLoginChallenge();
  if(!auth && !shellConnectionFailed && loginChallenge && route!=="verificar" && route!=="solicitar-acesso"){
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
      if(shellConnectionFailed){renderOfflinePage(app, availableOfflineSession()?.key);return;}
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
      app.innerHTML=accessDeniedPage();
      return;
    }
    if(route!=="conexao"&&route!=="status") await loadUnits();
    if(version!==renderVersion)return;
    if(route!=="conexao"&&route!=="status"&&!units.length){app.innerHTML=pageTitle("Sem unidades disponíveis")+'<p class="notice" role="alert">Nenhuma unidade está disponível para o seu acesso. Procure o administrador do sistema.</p>';renderFooter();return;}
    const accessTab=route==="usuarios"?(accessRouteKeys.has(params().get("tab"))?params().get("tab"):"usuarios"):accessRouteKeys.has(route)?route:null;
    const renderers={inicio:dashboard,unidades:unitsPage,pessoas:peoplePage,alunos:studentsPage,prematriculas:applicationsPage,matriculas:enrollmentsPage,"historico-unidade":unitHistoryPage,"documentos-aluno":studentDocumentsPage,uniformes:uniformsPage,"config-matriculas":enrollmentSettingsPage,rematricula:reenrollmentPortalPage,anos:yearsPage,turmas:classesPage,disciplinas:subjectsPage,calendario:academicStructurePage,aulas:lessonPlansPage,revisao:reviewQueuePage,registros:()=>lessonPlansPage("registros"),eventos:eventsPage,galeria:galleryPage,diario:()=>lessonPlansPage("diario"),resultados:resultsPage,materiais:()=>stockPage("materiais"),almoxarifado:stockPage,conexao:connectionPage,status:connectionPage,manutencao:maintenancePage,perfil:profilePage};
    const view = {succeeded: false, error: null};
    routeReads = view;
    let html;
    try {
      html = accessTab ? await accessPage(accessTab) : await (renderers[route] || dashboard)();
    } finally {
      if (routeReads === view) routeReads = null;
    }
    if(version!==renderVersion)return;
    if (view.error && !view.succeeded) throw view.error;
    showingPartialData = Boolean(view.error);
    syncOfflineNotice();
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
    if (showingPartialData && !showingSavedData) connectionState(partialDataMessage, false);
    else if (!showingSavedData) {
      const online = navigator.onLine && !shellConnectionFailed;
      connectionState(online ? (previewMode ? "Demonstração" : "Conexão disponível") : "Sem conexão agora", online);
    }
  } catch(error) {
    if(version!==renderVersion)return;
    if(error instanceof OfflineReadError){renderOfflinePage(app);return;}
    if(error.status===401){
      auth=null;clearLoginChallenge();
      document.body.classList.add("auth-mode");
      $("#main-nav").innerHTML="";
      app.innerHTML=loginPage();bindAuth("entrar");
      toast("Sessão expirada. Entre novamente.");
      return;
    }
    const unavailable=!error.status || error.status>=500;
    const recovery = unavailable
      ? '<button type="button" id="retry-load">Tentar novamente</button>'
      : `<a class="button-secondary" href="#${route}">Voltar à consulta</a>`;
    app.innerHTML=pageTitle(unavailable?"Não foi possível carregar":"Não foi possível concluir")+`<p class="notice" role="alert">${esc(error.message)}</p><p>${recovery}</p>`;
    if (unavailable) $("#retry-load").onclick = retryConnection;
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
    teacher: option.dataset.teacher,
    teacherName: option.dataset.teacherName,
  }));
  const teacherSelect = subjectSelect.form?.querySelector("select[data-from-subject]");
  const applyTeacher = () => {
    if (!teacherSelect) return;
    const subject = subjects.find(item => item.id === subjectSelect.value);
    const message = subject ? "Matéria sem educador vinculado" : "Selecione a matéria primeiro";
    teacherSelect.replaceChildren(subject?.teacher && subject.teacherName
      ? new Option(subject.teacherName, subject.teacher)
      : new Option(message, ""));
  };
  subjectSelect.addEventListener("change", applyTeacher);
  const apply = () => {
    const classId = classSelect.value;
    const current = subjectSelect.value;
    const linked = classId ? subjects.filter(item => item.classId === classId) : [];
    subjectSelect.innerHTML = `<option value="">${esc(placeholder)}</option>` + linked.map(item =>
      `<option value="${item.id}" ${item.id === current ? "selected" : ""}>${esc(item.label)}</option>`).join("");
    if (!linked.some(item => item.id === current)) subjectSelect.value = "";
    applyTeacher();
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

const mobileModuleRoutes = new Set(["alunos","pessoas","prematriculas","matriculas","historico-unidade",
  "diario","aulas","registros","revisao","resultados","almoxarifado","materiais","uniformes","documentos-aluno"]);

// O controle nativo usa o idioma do sistema. A legenda por extenso mantém
// o dia inequívoco em aparelhos configurados para mês/dia/ano.
function showMobileDates(app) {
  const calendar = new Intl.DateTimeFormat("pt-BR", {day:"numeric", month:"long", year:"numeric", timeZone:"UTC"});
  for (const input of app.querySelectorAll('input[type="date"]')) {
    const label = document.createElement("span");
    label.className = "mobile-date-field";
    const caption = document.createElement("time");
    caption.setAttribute("aria-hidden", "true");
    input.before(label);
    label.append(input, caption);
    const update = () => {
      if (input.value) {
        caption.dateTime = input.value;
        caption.textContent = input.name === "birth" && ageFromBirth(input.value) == null
          ? "Revisar nascimento" : input.closest(".stock-live-filter") ? formatDate(input.value) : calendar.format(input.valueAsDate);
      } else {
        caption.removeAttribute("datetime");
        caption.textContent = "Selecionar data";
      }
    };
    input.addEventListener("input", update);
    input.form?.addEventListener("reset", () => queueMicrotask(update));
    update();
  }
}

function enhanceMobileModule(app, route) {
  app.classList.toggle("mobile-module", mobileModuleRoutes.has(route));
  if (!mobileRouteScope()) return;
  const stockFilter = app.querySelector("#stock-heading-filter");
  if (stockFilter) app.querySelector(".module-tabs")?.after(stockFilter);
  if (["diario", "registros", "aulas", "historico-unidade", "alunos", "almoxarifado", "uniformes"].includes(route)) showMobileDates(app);
  if (["almoxarifado","materiais","uniformes","documentos-aluno","matriculas","prematriculas","alunos","diario","revisao"].includes(route)) {
    for (const action of app.querySelectorAll('.table-wrap .row-actions .icon-action[title]')) {
      const label = document.createElement("span");
      label.className = "mobile-action-caption";
      label.setAttribute("aria-hidden","true");
      label.textContent = action.title;
      action.classList.add("mobile-labeled-action");
      action.append(label);
    }
  }
  const filters = app.querySelector("#student-filter");
  if (filters && app.querySelector(".participant-list")) {
    const search = document.createElement("div");
    search.className = "mobile-participant-search";
    search.innerHTML = '<label>Buscar participante<input type="search" placeholder="Nome" autocomplete="off"></label><p role="status" hidden>Nenhum participante encontrado.</p>';
    filters.before(search);
    const apply = () => {
      const globalInput = $("#mobile-search-sheet[open] #page-search-input");
      filterParticipantCards(normalizeName(globalInput?.value));
    };
    search.querySelector("input").oninput = apply;
    filters.oninput = apply;
    filters.onsubmit = event => event.preventDefault();
    filters.onchange = () => {
      const query = new URLSearchParams([...new FormData(filters)].filter(([,value])=>value));
      activeUrl = routePath("alunos",query);
      history.replaceState(history.state,"",activeUrl);
      apply();
    };
    apply();
  }
}

function labelTableCells(table) {
  const headers = [...table.querySelectorAll("thead th")].map(header => header.textContent.trim());
  for (const row of table.querySelectorAll("tbody tr")) {
    [...row.children].forEach((cell,index) => { if (headers[index]) cell.dataset.label = headers[index]; });
  }
}

function enhancePage(route) {
  const app=$("#app");
  enhanceMobileModule(app, route);
  app.querySelectorAll(".table-wrap table").forEach(labelTableCells);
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
  const studentEditor = app.querySelector("#student-form");
  if (studentEditor) {
    const panels = [...studentEditor.querySelectorAll(":scope > details")];
    const actions = studentEditor.querySelector(":scope > .actions") || document.createElement("div");
    if (!actions.isConnected && mobileRouteScope()) {
      actions.className = "actions";
      studentEditor.append(actions);
    }
    if (panels.length > 1) mobileFormSteps(studentEditor,
      panels.map(panel => [panel.querySelector("summary").textContent, [panel]]), actions);
  }
  const lessonEditor = app.querySelector('#lesson-plan-form:not([data-plan=""])');
  const newLesson = app.querySelector('#lesson-plan-form[data-plan=""]');
  if (newLesson && mobileRouteScope()) {
    const identity = newLesson.querySelector("[data-lesson-identity]");
    const pedagogy = newLesson.querySelector("[data-lesson-pedagogy]");
    const attachments = newLesson.querySelector(".lesson-attachments");
    const goals = [
      pedagogy?.querySelector("header"),
      newLesson.elements.objective?.closest("label"),
      pedagogy?.querySelector('[data-tag-field="bnccSkills"]')
    ];
    if (identity && pedagogy && attachments && goals.every(field => field?.parentElement === pedagogy)) {
      const method = [...pedagogy.children].filter(field => !goals.includes(field));
      mobileFormSteps(newLesson, [
        ["Identificação e vínculo", [identity]], ["Objetivos e habilidades", goals],
        ["Metodologia, atividades e anexos", [...method, attachments]]
      ], newLesson.querySelector(".lesson-plan-editor-actions"), () => [
        ["Título", newLesson.elements.title.value],
        ["Turma", selectedOptionText(newLesson.elements.classId)],
        ["Matéria", selectedOptionText(newLesson.elements.subjectId)],
        ["Data da aula", formatDate(newLesson.elements.scheduledOn.value)]
      ], pedagogy);
    }
  }
  if (lessonEditor && mobileRouteScope()) lessonEditor.classList.add("mobile-lesson-detail");
  const trackDirtyForm=event=>{const form=event.target.form;if(form&&form.dataset.noReturn!=="true"&&!form.classList.contains("filter-panel")&&!form.hasAttribute("data-secondary-action"))dirtyForms.add(form);};
  app.oninput=trackDirtyForm;
  app.onchange=trackDirtyForm;
  if(route==="matriculas"){
    if (mobileRouteScope()) bindMobileEnrollmentFilter();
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
  if(inlineItem)inlineItem.onclick=()=>{const dialog=document.createElement("dialog");dialog.className="inline-item-dialog";dialog.innerHTML=`<form>${input("code","Código","text",false,'readonly placeholder="Gerado automaticamente"')}${input("name","Material")}<label>Unidade de medida *<select name="measure" required>${measureUnits.map(unit=>`<option>${esc(unit)}</option>`).join("")}</select></label><label>Destinação<select name="audience"><option>Para alunos</option><option>Uso interno</option><option>Geral</option></select></label><label><input type="checkbox" name="hasVariations" data-variations-toggle> Este material possui variações</label>${stockVariationsEditor([],true)}<button>Salvar material</button><button type="button" data-cancel>Cancelar</button></form>`;document.body.append(dialog);enhanceTagFields(dialog);bindVariationFields(dialog);dialog.onclose=()=>dialog.remove();dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();dialog.querySelector("form").dataset.noReturn="true";dialog.querySelector("form").onsubmit=async event=>{event.preventDefault();try{const raw=Object.fromEntries(new FormData(event.target));const payload={code:"",name:raw.name,measure:raw.measure,audience:raw.audience||"Para alunos",variations:raw.hasVariations==="on"?parseVariations(raw.variations):[]};const item=await request(`/api/v1/units/${currentUnit}/stock/items`,{method:"POST",body:JSON.stringify(payload)});const codeField=event.target.elements.code;if(item?.code)codeField.value=item.code;const select=$('#movement-form [name="item"]');select.add(new Option(`${item.name} (${item.measure})`,item.id,true,true));window.stockItems.push(item);select.dispatchEvent(new Event("change"));$("#movement-form button").disabled=false;const submit=event.target.querySelector('button:not([type])');if(submit){submit.disabled=true;submit.textContent="Material cadastrado";}toast("Material cadastrado. Continue o movimento.");}catch(error){reportError(error);}};dialog.showModal();};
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
      if(select.hasAttribute("data-from-subject"))continue;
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
  pendingFormView=null;
  lastFormView=null;
  clearTimeout(pendingFormTimer);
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
function retryConnection() {
  responseCache.clear();
  unitsLoadedAt = 0;
  networkReads = new Set();
  syncOfflineNotice();
  if (!authLoading && !dirtyForms.size && !document.querySelector("dialog[open]")) void bootstrap();
}
window.addEventListener("online", retryConnection);
window.addEventListener("offline", () => {
  responseCache.clear();
  syncOfflineNotice();
});
syncOfflineNotice();

async function bootstrap() {
  authLoading = true;
  restoreLoginChallenge();
  try {
    if(!(await consumeMagicLink())) auth=await request("/api/v1/auth/me");
    if (!auth) forgetOfflineSession();
    shellConnectionFailed = false;
  } catch(error) {
    shellConnectionFailed = error instanceof OfflineReadError;
    if (error.status === 403) forgetOfflineSession();
    const saved = shellConnectionFailed ? availableOfflineSession() : null;
    const sameSession = saved && auth?.userId === saved.auth.userId && auth.selectedUnit === saved.auth.selectedUnit;
    auth = sameSession ? saved.auth : null;
  }
  if (auth) {
    clearLoginChallenge();
    if (auth.selectedUnit) currentUnit = Number(auth.selectedUnit) || currentUnit;
  }
  syncOfflineNotice();
  authLoading=false;
  await render();
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || githubPages) return;
  const versions = [appVersion, ...[$('link[href^="/style.css?v="]').href,
    $('script[src^="/preview-api.js?v="]').src].map(url => new URL(url).searchParams.get("v"))];
  try {
    const registration = await navigator.serviceWorker.register(`/sw.js?${new URLSearchParams({v:versions.join(".")})}`);
    if (!registration || navigator.serviceWorker.controller) return;
    await new Promise(resolve => {
      const finish = () => {
        clearTimeout(timeout);
        navigator.serviceWorker.removeEventListener("controllerchange", finish);
        resolve();
      };
      const timeout = setTimeout(finish, 3000);
      navigator.serviceWorker.addEventListener("controllerchange", finish);
      if (navigator.serviceWorker.controller) finish();
    });
  } catch (error) {
    console.warn("Não foi possível registrar o service worker do Now.", error);
  }
}
void registerServiceWorker().then(bootstrap);
