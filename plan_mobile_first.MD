# Plano — NOW mobile-first

Objetivo: transformar o NOW (Painel ASU) em um produto mobile-first, em que cada perfil vê, em telas pequenas, apenas o que usa no dia a dia. O desktop mantém a superfície completa. Este plano será executado por um agente: siga as fases em ordem, com um PR por fase, e trate a Fase 0 como fonte de verdade do escopo.

## Estado atual (levantado em dezembro/2026)

- Frontend estático sem build: `public/index.html`, `public/app.js` (~5.400 linhas, SPA por rotas hash), `public/style.css` (~4.100 linhas).
- Responsividade parcial existente: sidebar vira acordeão abaixo de 960px (`mobileMedia` em `app.js:37`), tabelas viram cartões em telas pequenas, modais com 90% da viewport, `syncCompactControls()` reage a `mobileMedia` (`app.js:1698`).
- 12 perfis em `access_profiles`; cada rota já tem permissão no mapa `routePermission` (frontend) e `requirePermission` no backend.
- Backend (Cloudflare Workers, Hono, API `/api/v1`) **não precisa de mudanças** para este objetivo: permissões já são aplicadas no servidor. O trabalho é quase todo em `public/`.

## Decisões de arquitetura

### 1. Não migrar de rotas hash para framework

Mantém-se o roteamento por hash. Justificativas:

- O frontend é servido como Static Assets sem pipeline de build; introduzir framework (React, Vue, SvelteKit) exige build step, reescreve ~5.400 linhas de `app.js` e traz risco alto sem ganho proporcional.
- O roteamento já é centralizado: `resolveRoute()`, `renderNav()`, `routePermission` e `navGroups` em `app.js`. O feature gating e o app shell da Fase 2 funcionam sobre hash sem mudança de arquitetura.
- Se no futuro o app shell crescer a ponto de justificar componentes, adotar **Preact + HTM** (sem build step, compatível com o modelo atual) antes de qualquer framework completo. Essa decisão fica registrada aqui e deve ser reavaliada somente após a Fase 3.

### 2. Financeiro, RH e somente leitura não existem no produto

Os perfis FINANCE, HR e READ_ONLY são removidos do produto por inteiro (desktop e mobile): a associação é de projeto social com trabalho voluntário, sem vínculo CLT, e não há demanda real para esses módulos. Detalhe na Fase 0; a migração de remoção é tarefa própria, fora do escopo deste plano.

## Fase 0 — Matriz de escopo mobile por perfil (fonte de verdade)

Definição do que cada perfil vê em telas pequenas. **O desktop continua com tudo.**

| Perfil | Visível no mobile |
| --- | --- |
| TEACHER | Agenda do dia, minhas turmas, planejamento de aulas (criar/editar), diário (notas/frequência), pendências |
| STUDENT / GUARDIAN | Portal (matérias, notas, frequência), eventos, galeria |
| SECRETARY | Participantes (busca + ficha), matrículas (nova, mudar situação), documentos (pendência/anexo), pré-matrículas (revisar/aprovar) |
| UNIT_DIRECTOR / PEDAGOGICAL | Visão geral + pontos de atenção, revisão de planejamentos, resultados, eventos |
| STOCK / LIBRARIAN | Almoxarifado (movimentos, solicitações, estoque), uniformes |
| NETWORK_ADMIN | Apenas visão geral. Administração (usuários, convites, perfis, permissões, auditoria, manutenção, config-matriculas), gestão acadêmica completa e almoxarifado ficam desktop-only |

Perfis que **não existem no produto** (decisão do dono do projeto, dezembro/2026): **FINANCE**, **HR** e **READ_ONLY**. A associação é de projeto social com trabalho voluntário, sem vínculo CLT: não há módulo financeiro, de RH ou de somente leitura, em desktop ou mobile. A remoção definitiva desses perfis (migração em `access_profiles`, permissões e seeds) é uma tarefa própria fora do escopo deste plano, mas nenhum wireframe, rota mobile ou matriz deve considerá-los.

Perfis não listados explicitamente recebem o comportamento padrão: visão geral + o que já é permitido por `routePermission` (comportamento atual), até a matriz ser estendida.

## Fase 1 — Feature gating mobile (~1–2 dias)

- Um único ponto de verdade: objeto `mobileRoutes` (perfil → chaves de rota permitidas no mobile), consultado em `renderNav()`, no comando de busca e no roteador.
- Acessar rota bloqueada no mobile redireciona para a visão geral com aviso (toast) — nunca tela quebrada ou vazia.
- `isMobileSurface()` baseado em `mobileMedia` + `navigator.maxTouchPoints`, reavaliado no listener de `mobileMedia` que já existe em `app.js:1698`.
- Falha segura: perfil ausente da matriz mantém o comportamento atual.
- Atualizar `?v=` em `public/index.html` (convenção do AGENTS.md).
- As correções de estoque, planejamento e configuração de matrículas do PR #18 foram necessárias para estabilizar testes que já falhavam na `main`. O gating está separado dessas correções no histórico de commits.

## Fase 2 — App shell mobile (~1 semana)

- Barra de navegação inferior (3–5 destinos: Início, módulo principal do perfil, Busca, Perfil) substituindo sidebar/acordeão em telas pequenas.
- Home personalizada por perfil no lugar da visão geral genérica: professor vê agenda e pendências; secretaria vê fila de documentos/matrículas; aluno vê notas e próximos eventos. A API `/portal` já entrega a maior parte.
- Topbar compacta: busca e seletor de unidade só para quem precisa (regra por perfil na Fase 0).
- Touch targets ≥ 44px, alturas em `100dvh`, modais viram bottom-sheets em telas pequenas.
- `perfil` é uma rota comum de conta e preferências em qualquer superfície, inclusive para os perfis da matriz. As permissões e o filtro da Fase 1 continuam valendo para os módulos.
- A home do professor considera atrasado um diário sem registro de uma aula agendada em um dia anterior no fuso `America/Sao_Paulo`, não cancelada, para matéria com notas e turma com matrícula ativa. A home do aluno mostra eventos. Comunicados dependem de um módulo e uma API próprios, ainda indisponíveis.
- **Base da PWA junto com o shell** (não deixar para depois): `manifest.webmanifest` com nome, ícones (incluindo 512px) e tema; service worker que cachearia o shell (HTML, CSS, JS, ícones) com estratégia network-first para HTML e assets versionados, para o app abrir offline em tela cheia com ícone próprio. O cache do service worker precisa respeitar a convenção de `?v=` do `AGENTS.md` (versão nova = cache novo). Dados da API continuam sempre da rede nesta fase.

## Fase 3 — Adaptação dos módulos prioritários (~2–3 semanas, um PR para a fase)

Ordem por valor de uso diário:

1. **Participantes/ficha e Matrículas** — área mais crítica da secretaria; formulários longos em etapas.
2. **Diário + Planejamento de aulas** — fluxo principal do professor; o editor já tem tratamento mobile (`style.css:1485`).
3. **Almoxarifado/Uniformes** — ações de ícone precisam de rótulos legíveis no toque.
4. **Documentos** — upload de foto/arquivo com `input capture` (câmera do celular).

Padrões por módulo: tabela → cartões (padrão já existente no estoque), validação de formulários no toque e testes por módulo.

## Fase 4 — Testes e proteção contra regressão (~3–4 dias)

- Estender `tests/flows.cjs` (Playwright) com viewport 375×667: navegação por perfil, gating de rotas, fluxos principais por perfil.
- Teste que falha se algum perfil ver módulo desktop-only no mobile.
- O job `browser` do workflow `Cloudflare Workers CI` executa `npm run test:browser` em cada PR para a `main`. Verificar o resultado desse job na revisão antes do merge.

## Fase 5 — Limpeza

- Migrar gradualmente o CSS para mobile-first (layout base em mobile, `min-width` para desktop) nos blocos de maior churn — os `@media` de 720/760/960px de `style.css` viram referência.
- Documentar a matriz de perfis no `AGENTS.md` e em `docs/DDD_E_REQUISITOS.md`.
- Executado: a camada do shell mobile (topbar compacta, navegação inferior, folhas, cartões de tabela, formulários em etapas) saiu dos `@media (max-width: 960px)` de `style.css` e virou layout base, governado somente pela classe `body.mobile-shell-active` — o mesmo interruptor que o JS já aplicava apenas em superfícies móveis (`(max-width: 960px)` + toque), reavaliado em `syncSurface`. O desktop não é mais atingido porque a classe não existe lá. Os demais blocos de 720/760/960px (diálogos e módulos desktop-first) permanecem como estão e servem de referência para migrações futuras. Matriz de perfis documentada em `AGENTS.md` (seção Mobile) e `docs/DDD_E_REQUISITOS.md` (Requisitos mobile por perfil).

## Fase 6 — PWA completa e distribuição

Refinamento da base de PWA criada na Fase 2:

- Estratégia de cache de leitura da API (`/api/v1` GETs) com stale-while-revalidate, para as telas principais abrirem com último dado conhecido offline e sincronizarem ao voltar a conexão. Mutações seguem sempre online; estados de erro/offline ficam explícitos na UI.
- Tela/página offline amigável quando não há dado em cache.
- Prompt de instalação (evento `beforeinstallprompt`) apresentado com critério (ex.: 2ª visita de um perfil com uso mobile).
- Testes Playwright cobrindo carregamento offline do shell e atualização de versão via `?v=`.
- Decisão de distribuição (dono do projeto, dezembro/2026): **PWA instalável apenas, sem Play Store e sem TWA**. O empacotamento com Bubblewrap/PWABuilder foi avaliado e descartado por ora; pode ser reaberto no futuro, mas nenhum trabalho desta fase deve depender dele.
- Critério do prompt de instalação (dono do projeto, dezembro/2026): apresentar a partir da **2ª visita** com uso mobile (shell ativo), nunca na primeira carga; respeitar quem já instalou (modo standalone) e quem dispensou.
- Prompt de execução desta fase: `docs/CMD_2_FASE_6.md`.
- Implementação no PR #23. A leitura offline funciona no celular e no desktop quando o aplicativo e a API usam a mesma origem. Com uma API externa configurada em **Conexão com a API**, as leituras dependem da rede. Quando apenas parte dos dados está disponível, o app exibe os dados que conseguiu carregar e sinaliza a limitação na tela.
- O cache é separado por sessão e unidade. Ao reabrir sem rede, é preciso escolher **Continuar offline** para ver os dados da última sessão validada neste navegador, por até 24 horas após a validação. Essa escolha confirma o uso da cópia local. Em dispositivos compartilhados, **Sair da conta** apaga o cache local da sessão.

## Convenções de execução

- Abrir um PR exclusivo para cada fase. A fase seguinte começa após o merge e o fechamento do PR anterior na `main`.
- Seguir `AGENTS.md` na íntegra (mensagens em pt-BR, sem rótulos "(opcional)", atualização de `?v=`, etc.).
- Features e mudanças complexas vão por PR; correções pequenas podem ir direto à `main`.
- Cada fase termina com `npm run typecheck`, `npm test` e, quando tocar frontend, `npm run test:browser`.
