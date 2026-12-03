# AGENTS.md

## Projeto

Now — Gestão de projetos sociais: backend TypeScript em Cloudflare Workers (Hono + Drizzle + postgres.js + Hyperdrive) e frontend estático em `public/`. O antigo backend Java/Spring foi removido.

## Comandos

```sh
npm run typecheck
npm test                 # migrações em PGlite + serviços reais
npm run test:browser     # Playwright
npx wrangler deploy --dry-run --outdir=dist
```

## Convenções

- Serviços recebem `Database` de `src/db/client.ts` e usam `sql` do Drizzle.
- Rotas Hono ficam em `src/routes/*` e aplicam `requirePermission('...')`.
- Validação de entrada com Zod em `src/lib/validation.ts`.
- Erros de negócio usam `BusinessError`, `NotFoundError`, `AccessDeniedError`.
- Mensagens e comentários voltados ao usuário são em português do Brasil.
- Nunca use rótulos do tipo “(opcional)” em campos ou textos da interface. Campos obrigatórios levam apenas ` *`; os demais não recebem sufixo.
- Ao alterar `public/app.js`, `public/style.css` ou `public/preview-api.js`, atualize o `?v=` em `public/index.html`. O `public/_headers` marca HTML e assets de entrada como `max-age=0, must-revalidate` para o navegador não ficar preso na versão antiga.
- Sempre envie alterações direto para a `main`, exceto features ou modificações complexas.
- Formulários validam campos obrigatórios no navegador antes do envio: campo vazio recebe borda vermelha e “⚠ Campo obrigatório”, removido ao preencher; campos de itens (tags) seguem o mesmo padrão. Título de planejamento vazio vira “Planejamento sem título (XXXX)”, com 4 caracteres alfanuméricos.
- Aliases SQL em camelCase precisam de aspas (`AS "nome"`), pois o Postgres dobra identificadores sem aspas para minúsculas.
- Colunas `bigint`/`numeric` chegam como string pelo `postgres.js`; converta com `Number()`.
- `src/db/schema.ts` serve ao `drizzle-kit`; o runtime usa SQL tipado.
- Mutações que gravam em mais de uma tabela usam `withTransaction`/`transaction` de `src/db/client.ts`.
- O schema `asu` não é exposto pelo PostgREST (apenas `public`/`graphql_public`), então RLS nele não protege nada externamente e bloqueia o Worker, que usa um único usuário e valida permissões no código. `20261203120000_disable_asu_rls.sql` e o bootstrap (`ensurePedagogicalSchema`) desabilitam RLS no schema; não reative.
- Bancos antigos mantêm colunas legadas em `lesson_plans` (`school_class`, `period_type`, `starts_on`, `ends_on`). O serviço as preenche: `school_class` espelha `class` (nulo sem turma), `period_type` espelha `level` e `starts_on`/`ends_on` usam as datas de referência/agendada. `school_class` é anulável porque a turma é opcional. `20261203131000_lesson_plans_legacy_columns.sql` e o bootstrap criam as colunas onde faltam.
- No planejamento de aulas, título, nível, turma, matéria, educador, período, data da aula, objetivo, habilidades (BNCC), metodologia, atividades, pergunta provocadora, avaliação e observações são obrigatórios no formulário e na validação; as datas de referência são opcionais e alimentam `starts_on`/`ends_on`. `warmup`, `creation`, `sharing`, `resources` e `referencesText` são legados: ficam em inputs ocultos e não são exigidos. A matéria é filtrada pela turma escolhida. A classe fica em `lesson_plans.section`, derivada de `classes.section` da turma escolhida; o seletor Turma/Classe (`enhanceClassPickers`) exige a classe quando a turma tem variações e o backend rejeita turma sem classe nesse caso. A tabela de planejamentos mostra a coluna Classe.
- Cada requisição usa um cliente `postgres.js` com `max: 1`; não abra outra conexão dentro de uma transação.
- Testes de serviço usam PGlite com um adaptador que devolve `result.rows` (o `postgres.js` devolve array direto).

## Ambiente local

`wrangler dev` exige:

```sh
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE='postgres://...'
```

`AUTH_ENABLED=false` em `.dev.vars` usa contexto de desenvolvimento; em produção deve ser `true`.

## Armadilhas

- A ferramenta `file_editor create` não sobrescreve arquivos existentes; use um arquivo em `/tmp` e `cp`.
- `wrangler.jsonc` precisa do `id` real do Hyperdrive.
- O bundle usa `nodejs_compat` por causa do `postgres.js`.
- Static Assets usam `not_found_handling: "none"`; o `notFound` do Worker entrega `index.html` para rotas SPA e JSON 404 para `/api/*`.
- A suíte atual tem 32 testes de serviço e 68 testes de navegador.
- Ao alterar `public/app.js`, `public/style.css` ou `public/preview-api.js`, atualize o `?v=` correspondente em `public/index.html`. O `public/_headers` marca HTML e assets de entrada como `max-age=0, must-revalidate` para o navegador não ficar preso na versão antiga.
- A topbar é flutuante como a sidebar e não tem título nem atalho de ação. Ela é universal: busca em todas as páginas, seletor de unidade sempre visível e painel de filtros avançados. Em `matriculas`, `disciplinas` e `alunos` o formulário específico é movido para o painel; nas demais páginas o painel oferece filtro genérico por coluna + texto, enquanto os filtros essenciais da página continuam visíveis. As opções do painel são compactas (140px) para caber mais campos.
- A sidebar não recolhe nem exibe logo/produto: começa direto nas sanfonas. Ao passar o mouse ou focar um grupo, um menu flutuante (`#nav-flyout`) mostra os links filhos daquele grupo.
- Em Matrículas, o filtro `#enrollment-history-filter` é movido para o widget `#advanced-search`; o botão de aplicar fica em `#advanced-filter-actions` e precisa ser reanexado a cada `syncShell`. O setup é idempotente: localize o formulário antes de limpar o slot e reaproveite o botão anterior. Limpe `#advanced-filter-slot` no início de `render()` para o `bind` encontrar o formulário novo.
- As ações de linha de matrícula são dois botões de ícone (operações e cancelar); a edição fica dentro de `#enrollment-action-card`, junto das operações da inscrição. O formulário inline de nova matrícula foi removido: o botão da página ou `?new=1` abre o modal `#enrollment-create-card`.
- Relatórios de matrículas usam `GET /enrollments/report.pdf` e o gerador leve em `src/lib/pdf.ts`; não há mais exportação CSV. Os atalhos de relatório e histórico no cabeçalho são apenas ícones.
- No Histórico, o filtro de ano letivo fica no cabeçalho, imediatamente à esquerda da impressão, com rótulo apenas “Ano letivo” (sem “(opcional)”); em largura apertada no mobile, `syncHeadingActions()` oculta a seleção. Imprimir, lançar participantes e encerrar o ano ficam no cabeçalho como ícones; o formulário de lançamento abre pela ação `data-open-history-bulk`.
- A Configuração de matrículas usa switches e listas de fases/documentos, sem os antigos cards de resumo. O título tem seletor de ano (sem rótulo visível), “+” para nova fase e impressão; o “+” e o seletor ficam no mesmo eixo, e o seletor some em telas menores. A troca de ano recarrega os dados automaticamente. Fases têm botão de ícone para ativar/desativar e “Nova fase” abre o modal `#phase-dialog`. Documentos usam botões de ícone para alternar obrigatório/opcional e ativo/inativo, sem botão de edição; “Novo documento” abre o modal `#required-document-dialog`. O antigo card “Visão geral”, os cards de resumo, os contadores de ativos e a dica lateral foram removidos.
- Unidades, Anos letivos e Turmas e vagas mantêm cadastro no modal do cabeçalho, aberto pelo “+” e com a impressão ao lado como ícone; a edição de anos e turmas usa o modal de `data-edit-academic`.
- Em Turmas e vagas, `classes.group_name` é a turma (ex.: Esmeralda) e `classes.section` é a classe (ex.: A/B); `classes.name` continua sendo o rótulo completo. O cadastro aceita `section` ou `variations: ["A","B"]`, criando as classes na mesma transação. Seletores de classe recebem `data-group`/`data-section` e `enhanceClassPickers()` revela o campo “Classe” quando a turma tem mais de uma classe; o select original continua no formulário com o id escolhido.
- Planejamento de aulas aceita anexos em `lesson_plan_attachments` (BYTEA, até 10 MB por arquivo). Rotas: `GET/POST /lesson-plans/:id/attachments`, `GET /lesson-plans/:id/attachments/:attachment/download` e `DELETE /lesson-plans/:id/attachments/:attachment`.
- Cabeçalhos com ações mantêm título e botões na mesma linha; `pageTitle` aceita um terceiro argumento com o título curto exibido até 720px (ex.: “Matrículas e histórico” → “Matrículas”).
- Em Documentos, a seleção de aluno é uma tabela com colunas Participante, uma coluna para cada documento ativo solicitado e Ações; quando o aluno tem o arquivo, a célula traz um ícone de download, e quando não tem mostra “—”. O “+” fica no cabeçalho ao lado da impressão em qualquer visão e abre o modal `#document-dialog`, cujo formulário escolhe o participante (texto/seleção) e recebe tipo, nome, arquivo, situação e observações. A página selecionada também oferece “Trocar aluno”. Cada documento tem ações de baixar, alterar, substituir, histórico, excluir (`DELETE /students/:studentId/documents/:documentId`) e alternar tipo/nome/situação no modal `#document-swap-dialog` (`PUT`). Na tabela de documentos esperados, pendência e dispensa são dois botões de ícone na coluna Ações, e a dispensa exige motivo. O modal de anexo usa uma coluna em telas pequenas, largura `calc(100vw - 16px)` e quebra do seletor de arquivo para não gerar rolagem horizontal.
- Em Histórico, o “+” abre o modal `#history-bulk-dialog` com o formulário de lançamento; o antigo `details` no fim da página foi removido.
- Regra de layout: o título da página e os botões de ação do cabeçalho, incluindo impressão e “+”, devem permanecer no mesmo eixo horizontal, inclusive em mobile (320–390 px), sem quebrar para uma linha abaixo. Em Matérias e educadores, o “+” vem antes do botão de imprimir no mesmo grupo `[data-heading-actions]`.
- Seed de demonstração: `supabase/seeds/uniformes_exemplo.sql` cria 5 materiais com variações, carga inicial de estoque e 5 solicitações; é idempotente e já foi executado no ambiente atual.
- Uniformes usa datalists para aluno, item e tamanho; o aluno aparece só pelo nome completo, e item e tamanho listam exclusivamente os materiais e as variações existentes no estoque. O cabeçalho mostra primeiro o “+” e depois a impressão; todas as ações e submits do fluxo usam apenas ícones com `aria-label` e `title`. O formulário de solicitação fica no modal `#uniform-dialog`, aberto pelo “+”. O vínculo de estoque é automático pelo nome do item e a solicitação já baixa o saldo; a entrega não baixa de novo e a devolução repõe. As ações Entregar, Devolver, Excluir e Alternar da tabela são ícones com `aria-label` e `title`; excluir repõe o saldo quando ainda não houve devolução, e alternar troca item/tamanho/quantidade no modal `#uniform-swap-dialog`, repondo o material antigo e baixando o novo (`PUT /uniforms/:id`).
- Materiais/estoque guardam `variations` (JSONB, até 50) e exibem a caixa “possui variações” com campo de uma por linha. No Estoque, imprimir e registrar movimentação ficam no cabeçalho; o “+” abre `#stock-movement-dialog`. Tabelas de estoque, uniformes e materiais mostram cabeçalhos e uma linha vazia quando não há dados. O serviço de estoque lê `variations` com `to_jsonb`, então continua funcionando antes da migration; ao salvar variações, tenta criar a coluna automaticamente e, se não tiver permissão, retorna erro pedindo a migration.
- Toda tabela gerada por `table()` tem cabeçalhos clicáveis; o primeiro clique ordena A-Z e o segundo Z-A, detectando números e datas automaticamente. As colunas Situação, Ação e Ações não são ordenáveis. A ordenação é feita no DOM e preserva os handlers das linhas.
- O papel principal de uma pessoa pode ser alterado em Participantes (lista ou ficha) por `PUT /people/:id/role`; sair de Aluno remove o cadastro da lista de participantes sem apagar ficha, matrículas ou documentos. Os papéis disponíveis incluem Voluntário e Outro.
- Os perfis de acesso (tipos de usuário) são exatamente cinco: Administrador do sistema (`NETWORK_ADMIN`), Diretor (`UNIT_DIRECTOR`), Secretário (`SECRETARY`), Professor (`TEACHER`) e Aluno (`STUDENT`). A migration `20261130230000_reduce_access_profiles.sql` reatribui perfis antigos, remove os demais e reconstrói `profile_management`. O provisionamento automático também só gera esses cinco códigos; responsáveis sem vínculo de aluno/professor não recebem acesso automático.
- A nova matrícula considera apenas pessoas com `category === "Aluno"`, mesmo que a API de alunos traga outros vínculos; educadores e demais papéis não aparecem no seletor nem na lista de sem matrícula.
- Participantes usa tabela no padrão de Matrículas: cabeçalho com `+` e imprimir, busca universal, filtros Idade/Responsável/Contato no painel avançado e ações de ficha/papel em ícones.
- Em todo o sistema, botões de ação em cabeçalho, tabela ou card devem ser icon-only, sempre com `aria-label` e `title`; texto fica reservado apenas a botões de confirmação extremamente importantes em formulários (ex.: salvar, registrar, enviar, confirmar).
- Em todo o sistema, ações iniciadas por “+”, impressão ou por botões de ação em cards e tabelas abrem um modal sobre a página atual; nunca navegam para outra página. A regra vale para páginas existentes e futuras.
- Seletores de ano letivo no eixo horizontal do título não exibem o texto “Ano letivo” nem “Ano letivo (opcional)”; o `select` leva apenas `aria-label="Ano letivo"`. Em telas menores, o seletor do título é ocultado. Ao trocar o ano, a página recarrega os dados automaticamente, sem botão “Abrir”.
- Situação em tabelas e cards é texto puro, no mesmo estilo do Ano: sem badge, fundo, pílula, bolinha, cor ou qualquer efeito. Vale para Ativa, Cancelada, Concluída, Pendente e demais valores.
- Códigos internos de pessoa, unidade e perfil não aparecem no frontend. Os IDs continuam no backend como chaves primárias/estrangeiras; para desambiguar homônimos use nome + data de nascimento.
- Na tabela de Participantes, a primeira coluna mostra somente o nome e a coluna Idade é calculada no frontend a partir do nascimento quando a API não enviar `age`. A busca por nome mantém todas as linhas correspondentes visíveis para escolha manual.
- Relatórios com ícone de impressão chamam `window.print()`; não baixam mais PDF. Em Pré-matrículas, a nova inscrição é o ícone `+` em modal e as colunas ordenáveis são Aluno, Tipo, Ano, Responsável e Situação; Telefone, Origem e Ações não são ordenáveis. Inscrições indeferidas viram “Arquivada”, ficam ocultas por padrão e só aparecem no filtro de Situação da barra universal; após deferir/indeferir, os botões de decisão somem. No filtro de arquivadas, o botão de desfazer torna a inscrição deferida novamente e volta para a tabela sem filtros, onde ela aparece normalmente. Os testes cobrem o fluxo real de atualização de situação.
- Em Pessoas e responsáveis, o formulário de cadastro/complemento abre pelo ícone `+` no título e o botão de imprimir fica ao lado.
- No modal de documentos da inscrição, o motivo da dispensa só aparece e é obrigatório com situação Dispensado; o seletor de arquivo usa o componente `.file-control` e o modal oculta a barra de rolagem vertical.
- A impressão passa por um diálogo de configuração (título, A4 retrato/paisagem, fonte, margens, cor e colunas) e inclui metadados de data, hora, usuário, unidade e filtros aplicados no cabeçalho.
- Pessoas e responsáveis usa busca/filtros na barra universal (categoria, contato, nascimento, e-mail e foto), tabela enxuta com nome/contato e ações em ícones; o cadastro abre em modal com contato e nascimento obrigatórios e upload de foto sem avatar circular.
- A nova inscrição é rápida: ano letivo (próximo ano por padrão), turma, tipo, origem, nome e CPF. Nome/CPF consultam `/students?query=`, preenchem o cadastro existente e exibem pendências; os demais dados são complementados na ficha do aluno. Inscrições mínimas usam `studentId` quando o aluno já existe e exigem a migração `20261130170000_allow_incomplete_applications.sql` para permitir `birth_date` nulo.
- Em Matrículas, `Nova matrícula` é o ícone `+`. O grupo `[data-heading-actions]` mantém 100px de distância do título; quando não cabe, `syncHeadingActions()` oculta relatório/histórico e só deixa o grupo quebrar linha se nem o `+` couber.
- `onError` desembrulha causas encadeadas do Drizzle/postgres.js (`error.cause.code`) para transformar violações 23505/23503/23514 em respostas 409. A criação de fases valida nome e ordem duplicados antes do INSERT; a migração `20261130160000_enrollment_phase_sequence.sql` sincroniza a sequência de `enrollment_phases`.
- O popover da conta é movido para `document.body` ao abrir para não ser cortado pelo `overflow`/`backdrop-filter` da sidebar.
- Zod 4.6+ passou a tratar `z.undefined()` dentro de `z.union([...])` como chave obrigatória em objetos (erro `expected nonoptional`). Campos opcionais usam `.nullish()`/`.optional()` (ver `optionalText`, `optionalInt`, `optionalDate` em `src/lib/validation.ts`); não volte a incluir `z.undefined()` no union.

- Arquitetura pedagógica: `user_access.scope` e `permission_scopes` definem OWN/CLASS/UNIT/NETWORK; `user_permission_overrides` aceita `scope` e `resource_id`. `src/auth/authorization.ts` centraliza `scopeFor`, `permissionScopes`, `canAccessResource` e `requireResource`. Professor só acessa turmas em que leciona; aluno só os próprios registros; diretor a unidade; administrador a rede.
- No planejamento de aulas, Habilidades, Metodologia e Atividades usam `tagField`/`enhanceTagFields`: Enter adiciona um item, e cada item tem ações de editar e remover. Habilidades serializa em `bnccSkills` separado por vírgula; Metodologia e Atividades são texto com itens separados por quebra de linha.
- Recursos do planejamento: `resourceField`/`enhanceResourceFields` exibem duas abas — materiais cadastrados (seleção múltipla salva em `lesson_plan_materials`) e cadastro de novo material (`lesson_materials` + `lesson_material_files`; `GET/POST /lesson-materials`, download em `/lesson-materials/:id/files/:file/download`). Acolhida, Criação, Compartilhamento e Recursos necessários saíram do formulário; os valores antigos continuam preservados por campos ocultos.
- Estrutura acadêmica: `academic_periods` (criados/sincronizados por `syncPeriods` ao salvar anos), `academic_calendars` (eventos JSONB), `class_schedules` e `scheduled_lessons` (geradas a partir do horário semanal). Rotas em `/academic/periods`, `/academic/calendars`, `/academic/schedules` e `/academic/scheduled-lessons`.
- Planejamento multinível: `lesson_plans.level` (ANNUAL, PERIOD, MONTHLY, WEEKLY, LESSON), `parent`, `period`, `reference_start/end`, `bncc_skills`, `methodology`, `activities`, `current_version` e `approved_version`. Fluxo RASCUNHO → ENVIADO → EM_ANALISE → APROVADO/DEVOLVIDO com `lesson_plan_versions` e `lesson_plan_reviews`; ações em `/lesson-plans/:id/{submit,start-review,approve,return,comment,copy}` e fila em `/lesson-plans/queue`.
- No formulário de planejamento, o campo Educador exibe apenas Professor, Voluntário e Outro; o campo Matéria lista apenas as matérias vinculadas à turma/classe selecionada (`subjects.class`). Quando a turma tem variações, o seletor vira Turma + Classe, e Classe é obrigatória e lista apenas as classes da turma escolhida.
- Diário realizado: `lesson_records`, `homework_assignments` e `classroom_occurrences`; rotas `/lesson-records` e `/lesson-records/:id/{homework,occurrences}`. O retorno do serviço expõe `homework` e `occurrences` como listas e `homeworkText`/`occurrencesText` como textos.
- Portais por categoria: `GET /units/:unitId/portal` retorna visão de aluno, professor, secretário, diretor ou administrador; o dashboard do frontend acrescenta o bloco “Área do ...” sem remover os indicadores existentes.
- Frontend novo: `calendario` (períodos/calendários/horários), `revisao` (fila de aprovação) e `registros` (diário realizado). O formulário de planejamento inclui nível, superior, período, BNCC, metodologia, atividades e recursos; os botões de fluxo ficam fora do `<form>` para não conflitar com o submit.
- Migrações novas: `20261202150000_authorization_scopes.sql`, `20261202151000_academic_structure.sql`, `20261202152000_lesson_planning_workflow.sql` e `20261203130000_lesson_materials.sql`. As três primeiras habilitam RLS nas novas tabelas e usam `current_setting('request.jwt.claim.sub')` para não depender de `auth.uid()` no PGlite; a de materiais não habilita RLS.
- `src/db/schema-bootstrap.ts` replica as migrações pedagógicas e a de materiais em DDL idempotente e é executado uma vez por isolate em `databaseMiddleware`, com marcadores em `schema_bootstrap` (`lesson-materials-20261203` para os materiais). Isso mantém o deploy do Worker funcional quando a migração do Supabase ainda não foi aplicada. `GET /health/schema` informa se as tabelas novas existem.
