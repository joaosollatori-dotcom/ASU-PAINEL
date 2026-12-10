# Prompts de wireframe — NOW mobile-first

Prompts usados para gerar os wireframes listados em `docs/WIREFRAMES_MOBILE.md`, na ordem de execução do `plan_mobile_first.MD` (Fases 2 e 3). Cada prompt abaixo deve ser enviado junto do **prelúdio comum**.

## Prelúdio comum (obrigatório em todo prompt)

```text
Gere wireframes de baixa fidelidade (estilo fio, preto e branco) do app web NOW — plataforma de gestão de projetos sociais da Associação Somos Um (pt-BR), mobile-first, viewport 375×667.

REGRAS DE PROPORÇÃO (obrigatórias):
- Cada tela é uma moldura de celular com proporção FIXA de 375:667 — a altura é exatamente 1,78 × a largura (proporção 9:16, como um celular real). NUNCA desenhe celulares alongados ou mais altos que essa proporção.
- Se o conteúdo da tela não couber em 667px de altura, corte o conteúdo ou indique continuação com um degradê/linha de rolagem na borda inferior — jamais estique a moldura.
- Quando houver duas telas no mesmo prompt, desenhe as DUAS MOLDURAS COM O MESMO TAMANHO, lado a lado, sobre a folha.

REGRAS GLOBAIS: alvo de toque ≥ 44px, safe area do iOS indicada, barra de navegação inferior conforme definida em wireframes anteriores, rótulos em pt-BR, anotações curtas nas bordas sem invadir as molduras. Máximo de 5 blocos de conteúdo por tela.
```

## Etapa 1 — Barra de navegação inferior (um prompt por perfil)

**N1 — TEACHER (Educador)**

```text
Especifique apenas a barra de navegação inferior, com 5 itens, nesta ordem:
1. Início (agenda do dia e pendências) — ícone: casa
2. Aulas (planejamentos de aula) — ícone: livro aberto
3. Diário (notas e frequência) — ícone: prancheta/checklist
4. Busca (busca universal) — ícone: lupa
5. Perfil (conta, trocar unidade, sair) — ícone: pessoa

Estado ativo com preenchimento sólido + rótulo (item "Início" ativo); inativos em traço; versão menor ao lado com badge numérico no item Diário (2 pendências). Anote altura da barra e tamanho do alvo.
```

**N2 — STUDENT / GUARDIAN (Aluno e Responsável)**

```text
Especifique apenas a barra de navegação inferior, com 5 itens, nesta ordem:
1. Início (minhas matérias, resumo do portal) — ícone: casa
2. Notas (notas e frequência) — ícone: estrela/emblema
3. Eventos — ícone: calendário
4. Galeria (fotos e vídeos) — ícone: imagem
5. Perfil (conta, sair) — ícone: pessoa

Estado ativo com preenchimento sólido + rótulo (item "Notas" ativo); versão menor com anotação de troca de papel aluno↔responsável em Perfil.
```

**N3 — SECRETARY (Secretaria)**

```text
Especifique apenas a barra de navegação inferior, com 5 itens, nesta ordem:
1. Início (fila do dia: documentos pendentes, matrículas) — ícone: casa
2. Participantes (busca e ficha) — ícone: grupo de pessoas
3. Matrículas — ícone: formulário/documento com check
4. Documentos — ícone: pasta
5. Perfil (conta, trocar unidade, sair) — ícone: pessoa

Estado ativo em "Matrículas"; a busca universal fica na topbar para este perfil (anotar); versão menor com badge de pendências em Documentos.
```

**N4 — UNIT_DIRECTOR / PEDAGOGICAL (Direção e Coordenação pedagógica)**

```text
Especifique apenas a barra de navegação inferior, com 5 itens, nesta ordem:
1. Início (visão geral + pontos de atenção) — ícone: casa
2. Revisão (planejamentos a aprovar/devolver) — ícone: carimbo/lupa sobre documento
3. Resultados (notas por turma/disciplina) — ícone: gráfico de barras
4. Eventos — ícone: calendário
5. Perfil (conta, trocar unidade, sair) — ícone: pessoa

Estado ativo em "Início"; versão menor com badge na Revisão.
```

**N5 — STOCK / LIBRARIAN (Almoxarifado e Biblioteca)**

```text
Especifique apenas a barra de navegação inferior, com 4 itens, nesta ordem:
1. Início (solicitações abertas, alertas de estoque) — ícone: casa
2. Almoxarifado (movimentos, estoque, materiais) — ícone: caixa
3. Uniformes (solicitações, entrega/devolução) — ícone: camiseta
4. Perfil (conta, trocar unidade, sair) — ícone: pessoa

Estado ativo em "Almoxarifado"; busca na topbar (anotar); versão menor com badge de solicitações.
```

**N6 — NETWORK_ADMIN (Administração da rede)**

```text
Especifique apenas a barra de navegação inferior, com 3 itens, nesta ordem:
1. Início (visão geral de indicadores das unidades) — ícone: casa
2. Busca (busca universal) — ícone: lupa
3. Perfil (conta, trocar unidade, sair) — ícone: pessoa

Estado ativo em "Início"; incluir, acima da barra, banner em traço leve: "Gestão completa disponível no desktop".
```

## Etapa 2 — Telas em duplas (um prompt gera 2 wireframes)

**B1 — Topbar compacta + Tela Perfil**

```text
Wireframe A — Topbar compacta em duas variações lado a lado: (a) completa: busca universal + sino de notificações + seletor de unidade, para perfis SECRETARY, UNIT_DIRECTOR, NETWORK_ADMIN e STOCK; (b) mínima: logo NOW + sino + avatar, para TEACHER, STUDENT/GUARDIAN. Anotar a regra de quando a busca aparece.

Wireframe B — Tela "Perfil": avatar com iniciais, nome completo, perfis do usuário, seletor de unidade (visível só quando houver mais de uma), alternador de tema, ação "Sair", versão do app no rodapé.
```

**B2 — Notificações + Bottom-sheet**

```text
Wireframe A — Painel de notificações ancorado ao sino da topbar: lista de alertas por área (fotos pendentes, documentos pendentes, atividades sem educador, próximos eventos), estados lido/não lido, contador de não lidas, ação "marcar todas como lidas".

Wireframe B — Padrão de bottom-sheet (substitui modais em telas pequenas): folha abrindo de baixo, 90% da largura, altura máxima 90dvh, handle de arraste no topo, formulário interno de uma coluna, botões primário e secundário fixos no rodapé.
```

**B3 — Estados globais + Login**

```text
Wireframe A — Os 4 estados globais em mini-telas lado a lado: carregando (skeleton), vazio (ilustração leve + ação sugerida), erro (mensagem + "Tentar novamente"), offline (banner fixo + último dado em cache exibido).

Wireframe B — Login em duas etapas: (1) logo, e-mail, senha, botão "Entrar"; (2) verificação por código de 6 dígitos com auto-avanço entre campos e reenvio de código.
```

**B4 — Home do Educador + Home da Secretaria**

```text
Gere 2 wireframes lado a lado, molduras idênticas com proporção 375:667 (9:16). Cada tela deve caber no viewport real: no máximo 5 blocos por tela; o que não couber vira indicador de rolagem na base, nunca celular esticado.

Wireframe A — Home do EDUCADOR, com exatamente estes 5 blocos nesta ordem:
1. Topbar: logo NOW, sino com badge, avatar
2. Saudação em 1 linha: "Olá, Educador" + data curta
3. Agenda do dia: no máximo 2 cartões de aula (hora, turma, matéria)
4. Pendências: 1 cartão único e compacto com contador (ex.: "3 pendências: planejamentos e diários") — não liste itens individualmente
5. Barra de navegação inferior (Início ativo, Aulas, Diário, Busca, Perfil)

Wireframe B — Home da SECRETARIA, mesmas regras, 5 blocos:
1. Topbar: logo NOW, busca, sino com badge, avatar
2. Saudação em 1 linha: "Olá, Secretaria" + unidade
3. Documentos pendentes: 1 cartão com contador grande e ação "Ver fila"
4. Matrículas e pré-matrículas: 1 cartão único com dois contadores (ex.: "7 matrículas · 18 pré-matrículas") e ação "Revisar"
5. Barra de navegação inferior (Início ativo, Participantes, Matrículas, Busca, Perfil)

Anotação lateral única por tela (máx. 3 palavras), sem setas longas cruzando as molduras.
```

**B5 — Home do Aluno/Responsável + Home da Direção**

```text
Gere 2 wireframes lado a lado, molduras idênticas (9:16), máximo de 5 blocos por tela, continuação por indicador de rolagem.

Wireframe A — Home do ALUNO/RESPONSÁVEL: topbar mínima, próximos eventos (máx. 2), últimas notas lançadas (máx. 3), resumo de frequência em 1 linha, barra inferior.

Wireframe B — Home da DIREÇÃO/COORDENAÇÃO PEDAGÓGICA: pontos de atenção como 2 cards com severidade, fila de planejamentos a revisar (contador + 1 item), indicadores resumidos da unidade em 1 faixa (alunos, turmas, matrículas ativas), barra inferior.
```

**B6 — Home do Almoxarifado + Home do Administrador da Rede**

```text
Gere 2 wireframes lado a lado, molduras idênticas (9:16), máximo de 5 blocos por tela.

Wireframe A — Home do ALMOXARIFADO/BIBLIOTECA: solicitações abertas (contador + ação), alertas de estoque baixo (contador + 1 item), ação rápida "Novo movimento", barra inferior.

Wireframe B — Home do NETWORK_ADMIN no mobile: visão geral simplificada (cards por unidade: alunos, turmas, matrículas ativas, sem educador) e banner em destaque "Gestão completa disponível no desktop". Este wireframe também define o estado desktop-only usado em toda a plataforma (administração completa, gestão acadêmica, config-matriculas, manutenção, auditoria e unidades não existem no mobile).
```

**B7 — Lista de Participantes + Ficha do Participante**

```text
Wireframe A — Lista de participantes em cartões: avatar, nome completo, turma, situação; busca fixa no topo; chips de filtro (categoria, com/sem contato, sem foto); botão "+" no cabeçalho; rolagem indicada após 3 cartões.

Wireframe B — Ficha do participante: cabeçalho com foto, nome e turma; seções empilhadas (dados pessoais, responsáveis, matrículas, documentos); ações de contato (ligar/WhatsApp) e editar.
```

**B8 — Edição de Ficha + Lista de Matrículas**

```text
Wireframe A — Edição da ficha em seções colapsáveis de uma coluna, validação inline (campo vazio com marcação), botão "Salvar" fixo no rodapé.

Wireframe B — Lista de matrículas em cartões: participante, turma/classe, ano, situação com indicador de cor; filtro por ano/situação; "+" abrindo bottom-sheet de nova matrícula.
```

**B9 — Nova Matrícula em Etapas + Operações da Matrícula**

```text
Wireframe A — Nova matrícula em 3 etapas com barra de progresso: (1) participante (busca ou cadastro), (2) turma e vínculo, (3) revisão e confirmação; navegação Voltar/Avançar fixa; mostrar apenas a etapa 2 em detalhe e as demais em miniatura.

Wireframe B — Folha de operações da matrícula: situação atual destacada, mudança de situação, origem, status de documentos; confirmação explícita antes de alterações críticas.
```

**B10 — Histórico do Ano + Pré-matrículas (lista)**

```text
Wireframe A — Histórico do ano: filtro Ano/Turma/Classe no topo, cartões por participante, ação "Lançar participantes" (seleção múltipla sem Ctrl) abrindo bottom-sheet.

Wireframe B — Pré-matrículas: lista com status (nova, em análise, convertida, cancelada), filtro por origem, contador por status.
```

**B11 — Pré-matrícula (revisão) + Seleção de contexto do diário**

```text
Wireframe A — Revisão/aprovação de pré-matrícula: dados do candidato em blocos (identificação, origem, dados declarados), ações "Aprovar" e "Devolver" com campo de observação.

Wireframe B — Primeira tela do diário: seleção de contexto com cartões grandes por turma (turma, classe, turno, matéria) e seletor de data; ao escolher, segue para lançamento.
```

**B12 — Lançamento de Notas + Lançamento de Frequência**

```text
Wireframe A — Lançamento de notas: lista de participantes com campo numérico por linha (teclado numérico), disciplina e data no topo, botão "Salvar" fixo, validação de nota inválida inline.

Wireframe B — Lançamento de frequência: toggle presente/falta por participante, contador automático de faltas, ação "Marcar todos presentes", observação por aula.
```

**B13 — Diário Realizado + Minhas Aulas**

```text
Wireframe A — Consulta de lançamentos realizados: filtro por data/disciplina, cartões por aula com resumo (conteúdo, presença média, notas lançadas).

Wireframe B — "Minhas aulas" do educador: agenda por dia em cartões (hora, turma, matéria, status do planejamento: sem plano/pendente/aprovado), ação direta para o diário do encontro.
```

**B14 — Planejamento em Etapas + Detalhe/Anexos**

```text
Wireframe A — Formulário de planejamento em etapas: (1) nível/turma/classe/matéria/data, (2) objetivo e habilidades (BNCC), (3) metodologia, atividades e observações, (4) revisão; título vazio vira "Planejamento sem título (XXXX)" anotado; mostrar a etapa 2 em detalhe e as demais em miniatura.

Wireframe B — Detalhe do planejamento: título, turma, data, campos em blocos; anexos (máx. 5, até 50 MB) com download e exclusão; botão editar.
```

**B15 — Revisão Pedagógica + Resultados**

```text
Wireframe A — Fila de revisão (direção/pedagógico): cartões por planejamento (educador, turma, data, situação), aprovar/devolver com motivo obrigatório na devolução.

Wireframe B — Resultados por turma/disciplina: seletor de turma no topo, tabela convertida em cartões por participante (nota, frequência), indicador de média da turma.
```

**B16 — Abas do Almoxarifado + Novo Movimento**

```text
Wireframe A — Hub do almoxarifado com as 4 abas (Materiais, Movimentos, Solicitações, Estoque) em scroll horizontal no topo, conteúdo da aba em cartões de uma coluna.

Wireframe B — Novo movimento: tipo (entrada/saída/distribuição), material com busca, variação, quantidade, destino; resumo de confirmação antes de gravar.
```

**B17 — Nova Solicitação de Material + Estoque em Cartões**

```text
Wireframe A — Nova solicitação: material (busca/datalist), variação, quantidade, justificativa; código do material gerado automaticamente anotado.

Wireframe B — Estoque em cartões: item, variação, saldo atual, alerta de mínimo; filtros Desde/Até abaixo das abas com rótulo abaixo do campo.
```

**B18 — Uniformes: Lista + Nova Solicitação**

```text
Wireframe A — Lista de solicitações de uniforme: aluno (nome completo), item/tamanho, quantidade, status; ações de ícone com rótulo ao toque (entregar, devolver, excluir, alternar).

Wireframe B — Nova solicitação de uniforme: aluno (datalist), item e tamanho vindos do estoque, quantidade; aviso de que a solicitação baixa o saldo automaticamente.
```

**B19 — Entrega/Devolução de Uniforme + Relatório Imprimível no Mobile**

```text
Wireframe A — Fluxo de entrega/devolução: confirmação com resumo (item, tamanho, quantidade) e aviso de reposição de saldo na devolução; bloqueio de entrega duplicada anotado.

Wireframe B — Relatório imprimível no mobile: pré-visualização do relatório dentro da página, seletor de orientação retrato/paisagem, ações "Imprimir" e "Compartilhar PDF".
```

**B20 — Pendências de Documentos + Anexo com Câmera**

```text
Wireframe A — Documentos pendentes por participante: cartões com participante, colunas de documentos ativos convertidas em linhas de status (pendente/entregue/dispensado), ação "Trocar aluno".

Wireframe B — Anexo de documento: escolher participante, tipo/nome, capturar com câmera (input capture) ou escolher arquivo, situação, observações; largura 90% da viewport, formulário empilhado.
```

**B21 — Validação/Dispensa + Trocar/Substituir Documento**

```text
Wireframe A — Validar documento: pré-visualização do arquivo, aprovar ou solicitar correção, dispensa com motivo obrigatório, histórico de versões do documento.

Wireframe B — Trocar aluno/substituir documento: busca de aluno, substituição de arquivo, alteração de tipo/nome/situação no mesmo formulário.
```

**B22 — Portal: Matérias + Notas e Frequência**

```text
Wireframe A — "Minhas matérias" do aluno: cartões por matéria com nome do educador e turma.

Wireframe B — Notas e frequência: filtro por matéria, lançamentos recentes em cartões (data, nota, presença).
```

**B23 — Eventos: Lista + Detalhe**

```text
Wireframe A — Lista de eventos: cartões com data, título, local, estado (próximo/realizado); "+" só para perfis com permissão.

Wireframe B — Detalhe do evento: descrição, data/hora, local, mídias relacionadas; ações de editar para quem tem permissão.
```

**B24 — Galeria: Grade + Visualizador**

```text
Wireframe A — Galeria agrupada por evento: grade de miniaturas, filtro de evento no formulário da página, badge de vídeo nas mídias com vídeo.

Wireframe B — Visualizador: mídia em tela cheia, navegação por deslize, botão fechar; fluxo de upload de foto/vídeo (até 50 MB) por arquivo ou URL aberto pelo "+".
```

## Observações para execução

- Os prompts B4 a B6 juntam dois perfis por prompt; se a geração renderizar melhor um perfil por vez, dividir ao meio.
- B6 cobre também o estado desktop-only (bloco 9 do checklist), então ele não tem prompt próprio.
- Os prompts B12 a B15 (diário/planejamento) exigem que cada etapa de formulário caiba na moldura — usar miniaturas para as etapas não detalhadas.
