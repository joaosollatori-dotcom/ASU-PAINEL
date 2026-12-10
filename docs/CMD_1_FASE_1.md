# CMD 1 — Executar a Fase 1 do plano mobile-first: feature gating mobile

> Prompt único de execução da Fase 1 de `plan_mobile_first.MD`. Copie o bloco inteiro abaixo e entregue ao agente executor junto com acesso ao repositório.

```text
# CMD 1 — Executar a Fase 1 do plano mobile-first: feature gating mobile

## 0. Papel e objetivo

Você é o agente executor do repositório `ASU-PAINEL` (app web NOW — gestão de projetos sociais da Associação Somos Um). Sua tarefa é implementar EXATAMENTE a Fase 1 do plano `plan_mobile_first.MD` (raiz do repositório): o feature gating que, em telas pequenas, mostra a cada perfil apenas as rotas do seu dia a dia, conforme a matriz da Fase 0. Não implemente nenhuma outra fase. O objetivo desta fase é que, no mobile, cada perfil veja somente o que a matriz permite — sem mudar nada no desktop e sem mudar o backend.

## 1. Leitura obrigatória antes de escrever qualquer linha

Leia, nesta ordem:
1. `AGENTS.md` (raiz) — convenções do projeto: mensagens em pt-BR, proibição de rótulos "(opcional)", atualização do `?v=` em `public/index.html` ao alterar `public/app.js`/`public/style.css`/`public/preview-api.js`, estilo de commits, armadilhas.
2. `plan_mobile_first.MD` — plano completo; a Fase 0 (matriz por perfil) e a Fase 1 são a fonte de verdade desta tarefa.
3. `docs/WIREFRAMES_MOBILE.md` e `docs/PROMPTS_WIREFRAMES_MOBILE.md` — para entender o que as fases seguintes vão construir e NÃO construir aqui.
4. `docs/DDD_E_REQUISITOS.md` — contexto de stakeholders e perfis.
5. Código-alvo: `public/app.js` (preste atenção em: `mobileMedia` (~linha 37), `navGroups` (~678), `routePermission` (~707), `hasPermission` e `isNetworkAdmin` (~711), `resolveRoute`/roteador, comando de busca (~1389–1401), `renderNav` (~1759), listener de `mobileMedia` (~1698)); `public/index.html`; `tests/flows.cjs` (padrões de teste Playwright existentes); `public/preview-api.js` (como os testes simulam dados/sessão).

Antes de editar, rode `git status`, confirme que está na `main` atualizada (`git pull origin main`) e registre o SHA de partida.

## 2. Escopo exato — o que implementar

### 2.1 Fonte de verdade: objeto `mobileRoutes`

Crie, em `public/app.js`, um objeto único `mobileRoutes` que mapeia código de perfil → chaves de rota permitidas no mobile. Use EXATAMENTE a matriz abaixo (derivada da Fase 0 do plano; as chaves são as mesmas de `navGroups`/`routeTitle`):

```js
const mobileRoutes = {
  TEACHER:      ["inicio", "aulas", "diario", "registros"],
  STUDENT:      ["inicio", "eventos", "galeria"],
  GUARDIAN:     ["inicio", "eventos", "galeria"],
  SECRETARY:    ["inicio", "alunos", "pessoas", "prematriculas", "matriculas", "documentos-aluno", "historico-unidade"],
  UNIT_DIRECTOR:["inicio", "revisao", "resultados", "eventos"],
  PEDAGOGICAL:  ["inicio", "revisao", "resultados", "eventos"],
  STOCK:        ["inicio", "almoxarifado", "uniformes"],
  LIBRARIAN:    ["inicio", "almoxarifado", "uniformes"],
  NETWORK_ADMIN:["inicio"]
};
```

Regras do mapa:
- Chaves de rota que não existirem em `routeTitle`/roteador devem ser validadas contra o código real antes do commit — se "revisao" ou "registros" tiverem outro nome real no roteador, corrija no `mobileRoutes` e anote no relatório.
- Perfis AUSENTES do mapa (ex.: qualquer perfil futuro) NÃO são restringidos: mantêm o comportamento atual (tudo que `hasPermission` permite). A restrição só se aplica quando o perfil está explicitamente presente no mapa. Esta é a regra de falha segura — nunca trave um perfil por acidente.
- Usuário com vários perfis (ex.: TEACHER + SECRETARY): superfície mobile = UNIÃO das listas dos perfis presentes no mapa, sempre filtrada por `hasPermission`.

### 2.2 Detecção da superfície mobile

Crie `isMobileSurface()`:
- `true` quando `mobileMedia.matches` (já existe: `(max-width: 960px)`) E o aparelho é touch (`matchMedia("(pointer: coarse)").matches` OU `navigator.maxTouchPoints > 0`).
- Reavaliada no listener de `mobileMedia` que já existe em `app.js` (~linha 1698): ao mudar, recalcule navegação, busca e rota atual conforme as regras abaixo.
- Desktop (largura > 960px ou sem touch) NUNCA é restringido — comportamento atual intacto.

### 2.3 Pontos de integração (todos obrigatórios)

1. `renderNav()`: quando `isMobileSurface()` for verdadeiro, filtre os grupos e links aplicando, em cascata: (a) perfil tem entrada em `mobileRoutes`? se não, sem filtro de matriz; (b) rota está na união das listas dos perfis do usuário? (c) `hasPermission(routePermission[...])` continua valendo; (d) regra do `manutencao` (só NETWORK_ADMIN) continua valendo. Um link só aparece se passar por TODOS os filtros aplicáveis.
2. Busca universal / comando rápido (~linhas 1389–1401): os resultados devem passar pelo MESMO filtro — no mobile, rota bloqueada não aparece na busca.
3. Roteador: ao resolver a rota atual, se `isMobileSurface()`, o usuário tem entrada no `mobileRoutes` e a rota NÃO está na união permitida → redirecione para `#inicio` e exiba um toast: "Esta área está disponível apenas no desktop." O redirecionamento nunca pode gerar loop (se `#inicio` também estiver bloqueado — não acontece, `inicio` está em todas as listas — volte ao comportamento atual).
4. Acessos diretos por URL/hash (deep links, ex.: abrir `#usuarios` direto no celular) passam pela mesma checagem do roteador.
5. O seletor de unidade e a topbar não mudam nesta fase (Fase 2 cuida disso).

### 2.4 Mensagens e texto

- Toast em português do Brasil, sem rótulos "(opcional)", texto exato sugerido: "Esta área está disponível apenas no desktop."
- Nenhum comentário novo no código, exceto se estritamente necessário; se criar, em pt-BR.

### 2.5 Cache de versão

- Ao final, atualize o `?v=` de `public/app.js` (e de `public/style.css`, se você alterar o CSS) em `public/index.html`, conforme `AGENTS.md`.

## 3. Restrições rígidas — o que NÃO fazer

- NÃO implemente a Fase 2: nenhuma barra de navegação inferior, nenhuma home por perfil, nenhum bottom-sheet, nenhuma mudança de layout/topbar.
- NÃO toque no backend (`src/`), migrações (`supabase/`), `wrangler.jsonc` ou variáveis de ambiente.
- NÃO remova os perfis FINANCE, HR e READ_ONLY do banco ou das rotas — a remoção é tarefa separada, fora do escopo.
- NÃO migre CSS para mobile-first (Fase 5).
- NÃO refactor código não relacionado; a mudança deve ser cirúrgica e localizada nos pontos da seção 2.3.
- NÃO altere permissões do backend nem `routePermission` do desktop.
- NÃO commite direto na `main` (isto é uma feature — veja seção 5).

## 4. Testes obrigatórios (todos verdes antes do PR)

1. `npm run typecheck`
2. `npm test`
3. `npm run test:browser` — estendendo `tests/flows.cjs` com novos casos em viewport 375×667 com toque emulado (Playwright: `viewport: { width: 375, height: 667 }, hasTouch: true`):

   - **Caso 1 (gating)**: usuário somente TEACHER — sidebar exibe apenas Início, Aulas, Diário e Diário realizado; nenhuma rota de administração ou almoxarifado aparece.
   - **Caso 2 (deep link bloqueado)**: mesmo usuário navega direto para uma rota bloqueada (ex.: `#usuarios`) — é redirecionado para `#inicio` com o toast da seção 2.3, sem tela quebrada ou vazia.
   - **Caso 3 (união de perfis)**: usuário TEACHER + SECRETARY — vê também Participantes, Matrículas, Documentos e Pré-matrículas.
   - **Caso 4 (falha segura)**: usuário com perfil ausente do `mobileRoutes` (ex.: perfil de teste) — nav completa conforme permissões, comportamento atual.
   - **Caso 5 (desktop inalterado)**: mesmo usuário TEACHER em viewport 1280×800 sem toque — nav completa conforme permissões (nenhum gating).
   - **Caso 6 (busca)**: no mobile, rota bloqueada não aparece nos resultados da busca universal.

   Siga os padrões existentes de `tests/flows.cjs` e a forma como `preview-api.js`/contexto de desenvolvimento simulam perfis e permissões. Se a simulação de um perfil específico não for viável com a infraestrutura atual, adapte usando os mocks existentes e explique a decisão no corpo do PR — não invente endpoints nem altere o backend para viabilizar o teste.

## 5. Fluxo de trabalho Git e Pull Request (obrigatório)

1. Parta da `main` atualizada. Crie a branch de trabalho:
   `git checkout -b feat/mobile-gating`
2. Commits pequenos e focados, em português, no estilo do histórico (ex.: "Adiciona mapa mobileRoutes por perfil", "Restringe navegação e busca no mobile", "Cobre gating mobile com testes Playwright"). Nunca `git add -A`/`git add .`: adicione apenas os arquivos da tarefa (`public/app.js`, `public/index.html`, `tests/flows.cjs` e só o que mais a tarefa realmente tocar).
3. Antes de cada commit, `git status --short` para garantir que nada além da tarefa está staged.
4. Rode a bateria completa da seção 4 antes de abrir o PR.
5. Push da branch: `git push -u origin feat/mobile-gating`.
6. Abra um DRAFT pull request contra a `main` usando `gh`, com título e corpo vindos de arquivos (nunca inline):
   - Título: `Feature gating mobile por perfil (Fase 1)`
   - Corpo em Markdown com as seções `## Summary` e `## Verification`:
     - Summary: bullets do que mudou (mapa `mobileRoutes`, `isMobileSurface`, filtros em `renderNav`/busca/roteador com redirecionamento + toast, `?v=` atualizado, testes novos) e referência ao `plan_mobile_first.MD` (Fase 1, matriz da Fase 0).
     - Verification: lista dos comandos rodados (`npm run typecheck`, `npm test`, `npm run test:browser`) com resultado, e os 6 casos de teste cobertos.
7. Marque o PR como ready-for-review somente quando tudo estiver verde. NÃO faça merge: o merge é decisão do dono do repositório.
8. Se algum check de CI falhar após o push: investigue os logs, reproduza localmente quando possível, corrija e envie novo commit para a MESMA branch (nunca abra PR substituto).

## 6. Critérios de aceite (checklist final — todos verdadeiros)

- [ ] `mobileRoutes` existe como único ponto de verdade, com a matriz da seção 2.1, validada contra as chaves reais do roteador.
- [ ] Perfis ausentes do mapa não são restringidos (falha segura verificada pelo Caso 4).
- [ ] Usuário multi-perfil recebe a união das superfícies (Caso 3).
- [ ] `renderNav`, busca universal, roteador e deep links aplicam o gating no mobile; desktop 100% inalterado (Caso 5).
- [ ] Rota bloqueada no mobile redireciona para `#inicio` com toast pt-BR, sem loop e sem tela quebrada (Caso 2).
- [ ] `?v=` atualizado em `public/index.html` para cada asset alterado.
- [ ] `npm run typecheck`, `npm test` e `npm run test:browser` passam, incluindo os 6 casos novos.
- [ ] Backend, migrações e permissões intocados; diff limitado ao escopo da seção 2.
- [ ] PR em draft aberto contra a `main`, com Summary/Verification preenchidos; nada mergeado.

## 7. Relatório final

Ao terminar, produza um resumo com: branch e SHA dos commits, link do PR, arquivos alterados com linhas relevantes (`caminho:linha`), resultado dos 3 comandos de teste, decisões tomadas (especialmente qualquer adaptação de chave de rota ou de mock de perfil) e pendências conhecidas para a Fase 2.
```
