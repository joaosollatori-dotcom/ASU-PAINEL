const cachePrefix = "now-shell-";
const version = new URL(self.location.href).searchParams.get("v");
const cacheName = cachePrefix + version;
const shellPath = "/index.html";
const assetTypes = new Map([
  ["/app.js", /javascript/],
  ["/style.css", /text\/css/],
  ["/preview-api.js", /javascript/],
  ["/favicon.svg", /image\/svg/],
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
})().catch(error => {
  console.warn("Não foi possível preparar o Now para uso offline.", error);
  throw error;
})));

self.addEventListener("activate", event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("range")) return;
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
      return (await cache.match(key)) || Response.error();
    }
  })());
});
