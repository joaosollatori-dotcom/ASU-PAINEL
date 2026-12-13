# CMD 2 — Executar a Fase 6 do plano mobile-first: PWA completa

> Prompt único de execução da Fase 6 de `plan_mobile_first.MD`. Copie o bloco inteiro abaixo e entregue ao agente executor junto com acesso ao repositório.

```text
# CMD 2 — Executar a Fase 6 do plano mobile-first: PWA completa

## 0. Papel e objetivo

Você é o agente executor do repositório `ASU-PAINEL` (app web NOW — gestão de projetos sociais da Associação Somos Um). Sua tarefa é implementar EXATAMENTE a Fase 6 do plano `plan_mobile_first.MD` (raiz do repositório): completar a PWA criada na Fase 2 para que as telas principais abram com o último dado conhecido offline, com estados de erro/offline explícitos e prompt de instalação a partir da 2ª visita. NÃO implemente nenhuma outra fase. Distribuição é APENAS PWA instalável: nada de Play Store, TWA, Bubblewrap ou app nativo.

## 1. Leitura obrigatória antes de escrever qualquer linha

Leia, nesta ordem:
1. `AGENTS.md` (raiz) — convenções: mensagens em pt-BR, proibição de rótulos "(opcional)", atualização do `?v=` em `public/index.html` ao alterar `public/app.js`/`public/style.css`/`public/preview-api.js`, armadilhas.
2. `plan_mobile_first.MD` — a Fase 6 é a fonte de verdade; as decisões do dono (2ª visita; sem Play Store/TWA) já estão registradas nela e são vinculantes.
3. Código-alvo e ponto de partida da Fase 2: `public/sw.js` (cache `now-shell-<v>` versionado pela query `?v=` do registro, precache do shell e assets, fetch handler que intercepta só navegações e assets — HOJE os GETs de `/api/v1` NÃO são interceptados), `public/app.js` (registro do service worker no fim do arquivo, `connectionState()` ~linha 677, `request()` — cliente HTTP central, `renderMobileShell()`, tratamento de erro em `render()` com páginas "Não foi possível carregar"/"Não foi possível concluir"), `public/index.html`, `public/manifest.webmanifest` (já completo: nome, ícones 192/512/maskable, `start_url` `/inicio`, `display: standalone`).
4. `tests/flows.cjs` — padrões de teste Playwright (helpers `createPage`, `open`, `authProfiles`, viewport `mobileGatingViewport`, mocks de rota com `page.route`).

Antes de editar, rode `git status`, confirme que está na `main` atualizada (`git pull origin main`), registre o SHA de partida e abra a branch da fase (ex.: `feat/pwa-offline`).

## 2. Escopo exato — o que implementar

### 2.1 Cache stale-while-revalidate dos GETs da API em `public/sw.js`

Requisitos observáveis:
- O fetch handler passa a interceptar também `GET` de mesma origem cujo pathname começa com `/api/v1/`.
- Estratégia: responder o mais rápido possível com a resposta em cache (se existir) e revalidar em background (buscar a rede; se a resposta for `ok`, gravar no cache). Se não houver cache, aguardar a rede; se a rede falhar sem cache, deixar a falha seguir como hoje (o app trata).
- NUNCA cachear: respostas não-`ok` (status >= 400), respostas sem corpo JSON, nem requisições que não sejam GET. Mutações (POST/PUT/DELETE) continuam 100% online e fora do cache — o fetch handler não deve tocá-las.
- Resposta servida do cache ganha o header `X-Now-Cache` com o epoch (ms) da gravação no cache (guarde o timestamp junto do par request/response, por exemplo em um objeto separado em memória do SW ou em um header interno no momento do `cache.put` — escolha UMA abordagem simples e documente no código).
- Se a revalidação em background falhar (offline), nada quebra: o cache permanece e o SW não precisa notificar.
- Manter intacto o comportamento existente de shell/assets (cache versionado, activate limpando caches antigos).

### 2.2 Estados offline explícitos em `public/app.js`

Requisitos observáveis:
- Em `request()`, quando a resposta traz `X-Now-Cache` com idade maior que 60 segundos, sinalize via `connectionState("Exibindo dados salvos — reconecte para atualizar", false)`. Idade menor ou igual a 60s não gera aviso (dado considerado fresco).
- Quando um `GET /api/v1` falha sem cache (rede indisponível), a página renderizada deve ser uma variante clara de offline, não um erro genérico: título "Sem conexão agora", mensagem explicando que as telas visitadas recentemente continuam disponíveis e que os dados voltam a atualizar com a conexão, e um botão "Tentar novamente" que re-renderiza. Diferencie de `navigator.onLine === false` quando possível, mas o estado deve funcionar também quando o navegador acha que está online e a rede falhou.
- Quando uma MUTAÇÃO falha por rede, o erro atual (`reportError`) continua aparecendo, com texto deixando claro que nada foi gravado. Não implemente fila de sincronização offline.
- Tudo em pt-BR, sem rótulos "(opcional)".

### 2.3 Prompt de instalação a partir da 2ª visita (decisão do dono)

Requisitos observáveis:
- Capturar `beforeinstallprompt` em `public/app.js`: `preventDefault()` e guardar o evento.
- Contador de visitas com uso mobile: incrementar em `localStorage` (chave própria, prefixada, ex.: `now-visit-count`) a cada bootstrap em que `mobileRouteScope()` devolve escopo. A 1ª visita NUNCA mostra o prompt.
- A partir da 2ª visita, quando houver evento capturado E a página NÃO estiver em `display-mode: standalone` (nem `window.navigator.standalone`) E o visitante não tiver dispensado antes, apresentar um convite discreto e acessível (banner de rodapé sobre a barra inferior, sem bloquear conteúdo, com alvo de toque >= 44px): "Instalar o Now no celular" com botões "Instalar" e "Agora não".
- "Instalar" chama `prompt()` do evento capturado, trata `userChoice` com um `toast` do resultado e some. "Agora não" grava a recusa em `localStorage` (ex.: `now-install-dismissed`) e o convite não reaparece em visitas futuras — mas um caminho manual "Instalar o app" permanente fica disponível na página Perfil (`perfil`) enquanto houver evento capturado.
- iOS/Safari sem `beforeinstallprompt`: quando a superfície é mobile, o mesmo banner mostra a instrução manual "Toque em Compartilhar e depois em Adicionar à Tela de Início" em vez dos botões de instalação (sem contador de visitas bloqueando: mostre apenas a partir da 2ª visita também).
- Nenhuma referência a Play Store, TWA ou lojas.

### 2.4 Atualização de versão (`?v=`) sem prender o app

- O fluxo existente (SW novo por byte-check do `sw.js`, `activate` limpando caches `now-shell-*` antigos) deve continuar funcionando. Alterou `sw.js`? Bumpar também um `?v=` (`app.js`) para o registro mudar de URL e o novo SW assumir na próxima carga.
- Se após a ativação de um SW novo houver `clients.claim()` sobre uma página já carregada, o app continua utilizável (o registro já trata falhas com `console.warn` — preserve).

### 2.5 Testes Playwright (`tests/flows.cjs`)

Cubra, no padrão da suíte existente (helpers, `authProfiles`, mocks com `page.route`, mobile viewport quando fizer sentido):
1. **Shell offline**: carregue o app, aguarde `navigator.serviceWorker.ready`, `context.setOffline(true)`, recarregue — o shell renderiza (sem tela morta do navegador) e a navegação entre rotas continua funcionando com o que está em cache.
2. **Dados offline (SWR)**: com uma rota de API mockada, carregue uma tela online, `setOffline(true)`, force re-render/navegação — os dados do cache aparecem e o estado "Exibindo dados salvos" fica visível; de volta ao online, o dado revalidado substitui o cache.
3. **Primeira visita offline sem cache**: GET falha sem cache — página "Sem conexão agora" com botão "Tentar novamente"; mutação offline mostra erro sem gravar nada.
4. **Versão**: altere o `?v=` simulado no HTML (route interception, como nos testes existentes) e verifique que o app requisita os assets na versão nova e o cache antigo sai (valide pelos requests feitos).
5. **Prompt de instalação**: com `localStorage` de visitas em 2 e um `beforeinstallprompt` sintético (dispatch via `page.evaluate` com `prompt` espiável — o código deve tolerar evento sem `prompt`), o banner aparece; "Agora não" grava a recusa e o banner não volta; primeira visita nunca mostra; em `display-mode: standalone` (emule via `page.emulateMedia`/feature que a suíte já usar ou injeção de matchMedia) nunca mostra.
- Mantenha a suíte inteira verde: `npm run test:browser` com TODOS os testes anteriores passando.

## 3. Fora de escopo

- Play Store, TWA, Bubblewrap, PWABuilder, app nativo (React Native/Flutter).
- Fila de mutações offline / sincronização em background.
- Service worker para `lancamento.html`, `proprietario.html` ou rotas fora do escopo atual.
- Qualquer fase anterior ou do roadmap desktop.

## 4. Convenções e validação (obrigatórias antes de abrir o PR)

- Siga `AGENTS.md` na íntegra: pt-BR, sem "(opcional)", bump de `?v=` em `public/index.html` ao alterar `app.js`/`style.css`/`preview-api.js`.
- Ao terminar, rode na ordem: `npm run typecheck`; `npm test`; `npm run test:browser`; `npx wrangler deploy --dry-run --outdir=dist`. Todos devem passar.
- O check "Workers Builds: asu-painel" do Cloudflare falha por configuração externa (bloco `previews` no dashboard); ele é conhecido e dispensado — não tente corrigi-lo e não trate como regressão.
- Um único PR para a fase, branch própria (ex.: `feat/pwa-offline`), sem misturar correções alheias. Descrição do PR: resumo por item da Fase 6, evidências dos testes e menção explícita às decisões do dono (2ª visita; sem Play Store).

## 5. Critérios de aceite (checklist final)

- [ ] GET `/api/v1` responde offline com o último dado conhecido e revalida ao voltar a conexão.
- [ ] Mutações nunca são cacheadas nem simuladas offline.
- [ ] Aviso "Exibindo dados salvos" aparece com cache antigo (>60s) e não com dado fresco.
- [ ] Página "Sem conexão agora" com "Tentar novamente" quando não há cache.
- [ ] Prompt de instalação: nunca na 1ª visita; a partir da 2ª com shell mobile; some ao instalar, ao dispensar ou em standalone; instrução manual no iOS.
- [ ] Atualização de `?v=` entrega a versão nova sem prender cache antigo.
- [ ] typecheck, npm test, test:browser e dry-run do worker passam.
```
