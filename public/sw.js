const cachePrefix = "now-shell-";
const version = new URL(self.location.href).searchParams.get("v");
const cacheName = cachePrefix + version;
const apiCachePrefix = "now-api-";
const shellPath = "/index.html";
const assetTypes = new Map([
  ["/app.js", /javascript/],
  ["/pdf-document.js", /javascript/],
  ["/style.css", /text\/css/],
  ["/preview-api.js", /javascript/],
  ["/favicon.svg", /image\/svg/],
  ["/now-icone.svg", /image\/svg/],
  ["/now-apple-touch-180.png", /image\/png/],
  ["/now-logo.png", /image\/png/],
  ["/now-icon-192.png", /image\/png/],
  ["/now-icon-512.png", /image\/png/],
  ["/now-icon-maskable-512.png", /image\/png/],
  ["/manifest.webmanifest", /json|manifest/]
]);
const shellRoutes = new Set(["/", "/index.html", "/inicio", "/entrar", "/verificar", "/solicitar-acesso",
  "/perfil", "/alunos", "/pessoas", "/matriculas", "/documentos-aluno", "/prematriculas", "/historico-unidade",
  "/aulas", "/diario", "/registros", "/revisao", "/resultados", "/eventos", "/galeria", "/calendario",
  "/almoxarifado", "/uniformes", "/materiais", "/anos", "/turmas", "/disciplinas", "/unidades",
  "/config-matriculas", "/usuarios", "/convites", "/solicitacoes", "/perfis", "/permissoes", "/auditoria",
  "/status", "/conexao", "/manutencao"]);

function hasType(response, type) {
  return response.ok && type.test(response.headers.get("Content-Type") || "");
}

self.addEventListener("install", event => event.waitUntil((async () => {
  const response = await fetch(shellPath, {cache: "reload"});
  if (!hasType(response, /text\/html/)) throw new Error("Falha ao carregar a interface do Now.");
  const html = await response.clone().text();
  const versioned = new Map(Array.from(html.matchAll(/["'](\/[^"'?]+)\?v=([^"']+)["']/g), ([, path, value]) => [path, value]));
  const shellAssets = [...assetTypes.keys()].map(path => {
    const value = versioned.get(path);
    return value ? `${path}?v=${value}` : path;
  });
  const cachedVersion = ["/app.js", "/style.css", "/preview-api.js"].map(path => versioned.get(path)).join(".");
  if (cachedVersion !== version) throw new Error("Versão dos arquivos da interface indisponível.");
  const assets = await Promise.all(shellAssets.map(async path => {
    const asset = await fetch(path, {cache: "reload"});
    if (!hasType(asset, assetTypes.get(new URL(path, self.location.origin).pathname))) {
      throw new Error(`Falha ao carregar ${path}.`);
    }
    return [path, asset];
  }));
  const cache = await caches.open(cacheName);
  await Promise.all([[shellPath, response], ...assets].map(([path, asset]) => cache.put(path, asset)));
  await self.skipWaiting();
})().catch(error => {
  console.warn("Não foi possível preparar o Now para uso offline.", error);
  throw error;
})));

self.addEventListener("activate", event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

async function cacheApiResponse(cache, key, response) {
  if (response.status === 401 || response.status === 403) {
    await cache.delete(key);
    return;
  }
  if (!hasType(response, /^(application\/json|application\/[\w.+-]+\+json)(?:;|$)/i) ||
      response.status === 206 || response.redirected) return;
  const body = await response.text();
  JSON.parse(body);
  const headers = new Headers(response.headers);
  headers.delete("Content-Encoding");
  headers.delete("Content-Length");
  // A data da gravação acompanha a resposta no Cache Storage, inclusive após reiniciar o worker.
  headers.set("X-Now-Cache", String(Date.now()));
  await cache.put(key, new Response(body, {status: response.status, headers}));
}

function serveApi(event, url) {
  const {request} = event;
  const session = request.headers.get("X-Now-Offline-Session");
  if (!session || !/^[a-f0-9-]{36}$/.test(session)) return;
  const cache = caches.open(apiCachePrefix + session);
  const key = new URL(url);
  key.searchParams.append("__now_unit", request.headers.get("X-ASU-Unit") || "");
  const stored = cache.then(value => value.match(key.href)).catch(() => null);
  const network = fetch(request, {cache: "no-store"});
  // Clone antes de entregar a resposta ao cliente, pois ele pode consumir o corpo imediatamente.
  const update = network.then(response => {
    const copy = response.clone();
    return cache.then(value => cacheApiResponse(value, key.href, copy));
  }).catch(() => {});
  event.waitUntil(update);
  const prefersNetwork = request.headers.get("X-Now-Read-Mode") === "network";
  event.respondWith(prefersNetwork
    ? network.catch(async error => (await stored) || Promise.reject(error))
    : stored.then(response => response || network));
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("range")) return;
  if (url.pathname.startsWith("/api/v1/")) {
    serveApi(event, url);
    return;
  }
  const navigation = request.mode === "navigate" && (shellRoutes.has(url.pathname) || url.pathname.startsWith("/almoxarifado/"));
  const assetType = assetTypes.get(url.pathname);
  if (!navigation && !assetType) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = navigation ? shellPath : request;
    try {
      const response = await fetch(request, {cache: "no-cache"});
      if (!navigation && hasType(response, assetType)) await cache.put(key, response.clone()).catch(() => {});
      return response;
    } catch {
      const saved = await cache.match(key);
      if (!saved) return Response.error();
      // O servidor pode redirecionar /index.html para /. Em uma navegação
      // offline, respondWith rejeita respostas com histórico de redirect.
      if (navigation && saved.redirected) {
        const headers = new Headers(saved.headers);
        headers.delete("Content-Encoding");
        headers.delete("Content-Length");
        return new Response(saved.body, {status: saved.status, headers});
      }
      return saved;
    }
  })());
});
