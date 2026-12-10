# Wireframes — NOW mobile-first

Checklist das telas que precisaram de wireframe antes da implementação, conforme `plan_mobile_first.MD` (Fases 2 e 3). Status de baixa fidelidade: **concluído**. Os prompts usados na geração estão em `docs/PROMPTS_WIREFRAMES_MOBILE.md`.

Perfis FINANCE, HR e READ_ONLY não existem no produto (decisão registrada no plano) e, por isso, não têm wireframe.

## 1. App shell (global)

- [x] Barra de navegação inferior (Início, módulo principal, Busca, Perfil) — variações por perfil
- [x] Topbar compacta: quando aparece busca, quando aparece seletor de unidade
- [x] Tela "Perfil" (dados da conta, trocar unidade, sair)
- [x] Notificações (painel aberto a partir da topbar)
- [x] Padrão de bottom-sheet (modais em telas pequenas)
- [x] Estados globais: carregando, vazio, erro, offline
- [x] Login e verificação de acesso (código/OTP) em telas pequenas

## 2. Visão geral personalizada por perfil

- [x] Home TEACHER (agenda do dia, pendências, atalho p/ diário)
- [x] Home STUDENT / GUARDIAN (notas recentes, próximos eventos)
- [x] Home SECRETARY (fila de documentos pendentes, matrículas do dia)
- [x] Home UNIT_DIRECTOR / PEDAGOGICAL (pontos de atenção, fila de revisão)
- [x] Home STOCK / LIBRARIAN (solicitações abertas, alertas de estoque)
- [x] Home NETWORK_ADMIN (visão geral simplificada + estado "disponível apenas no desktop")

## 3. Participantes e Matrículas (prioridade 1)

- [x] Lista de participantes (cartões + busca + filtros)
- [x] Ficha do participante (dados, responsáveis, documentos, matrículas)
- [x] Edição de ficha do participante
- [x] Lista de matrículas (cartões por ano/turma/situação)
- [x] Nova matrícula — formulário em etapas
- [x] Operações da matrícula (mudar situação, origem, documentos)
- [x] Histórico do ano (filtro de turma/classe, lançamento em lote)
- [x] Pré-matrículas: lista + tela de revisão/aprovação com dados do candidato

## 4. Diário e Planejamento de aulas (prioridade 2)

- [x] Seleção de turma/disciplina/data
- [x] Lançamento de notas
- [x] Lançamento de frequência (presença/falta por participante)
- [x] "Diário realizado" (consulta de lançamentos)
- [x] Lista "minhas aulas" (professor)
- [x] Planejamento de aulas — formulário em etapas (objetivo, habilidades, metodologia, atividades)
- [x] Planejamento — detalhe e anexos (download/upload)
- [x] Revisão pedagógica: aprovar/devolver planejamento (UNIT_DIRECTOR/PEDAGOGICAL)

## 5. Almoxarifado e Uniformes (prioridade 3)

- [x] Abas do almoxarifado em mobile (Materiais, Movimentos, Solicitações, Estoque)
- [x] Novo movimento de estoque
- [x] Nova solicitação de material
- [x] Estoque em cartões (com variações)
- [x] Uniformes: lista de solicitações, nova solicitação, entrega/devolução

## 6. Documentos (prioridade 4)

- [x] Lista de pendências por participante (tabela → cartões)
- [x] Anexo de documento com câmera (`capture`) ou arquivo
- [x] Validar / dispensar documento (com motivo) / histórico
- [x] Trocar aluno / substituir documento

## 7. Portal e conteúdo (STUDENT / GUARDIAN)

- [x] Portal do aluno: minhas matérias
- [x] Portal do aluno: notas e frequência
- [x] Eventos: lista e detalhe
- [x] Galeria: grade de mídias por evento, visualizador, upload (foto/vídeo)

## 8. Resultados (UNIT_DIRECTOR / PEDAGOGICAL)

- [x] Resultados por turma/disciplina em mobile
- [x] Relatórios imprimíveis: como acionar no mobile (visualização antes de imprimir)

## 9. Desktop-only (estado de bloqueio no mobile)

- [x] Estado "disponível apenas no desktop" para administração completa, gestão acadêmica (anos, turmas, matérias, horários, calendário), config-matriculas, manutenção, auditoria e unidades — definido junto com a Home NETWORK_ADMIN (prompt B6)
