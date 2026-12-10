# Revisão desktop, auditoria funcional e latência — relatório e prompt de continuidade

## Resultado desta rodada

Repositório: `ASU-PAINEL`, branch `main`. As alterações listadas abaixo foram feitas nesta rodada e serão versionadas em `main`.

- Revistas visualmente as 83 referências em `REFS-UI/`, usando folhas de contato e capturas desktop das rotas e diálogos principais. As instruções posteriores do usuário prevalecem sobre referências antigas (autosave, sidebar só com ícones, impressão ampliada, sessões ativas e filtros automáticos).
- Corrigido o formulário do modal “Novo planejamento”: o formulário principal agora usa uma coluna de largura disponível, evitando as colunas estreitas e o espaço vazio causados pela regra global.
- Alinhados os filtros de Resultados ao título, removido “Consultar”, atualizada a URL automaticamente com turma, matéria e mês (para modo descritivo/frequência), e adicionadas ações de imprimir e exportar CSV.
- Implementado o relatório “Descritivo e Frequência” usando `diary_entries`: presenças, faltas, frequência, observações descritivas, status e resumo mensal. “Parecer” abre o conteúdo registrado. O modo “Notas” mantém a consulta classificatória existente.
- Comparado novamente o modal “Adicionar mídia”, edição e remoção na Galeria: arquivo/link e botões ocupam o espaço do diálogo; ações ficam à direita; remoção usa confirmação personalizada.
- Exportação, troca automática de mês/URL e abertura do diálogo “Parecer” foram verificadas manualmente na prévia desktop. Os dados da prévia são sintéticos e não provam conteúdo real no Supabase.
- `npm run typecheck` concluiu sem erro. Não rodei testes nem CI, conforme a instrução permanente do usuário de ignorar CI.
- O servidor temporário de prévia deve ser encerrado antes do fim da tarefa.

Capturas comparativas em `/workspace/shared/`:
- `asu-resultados-final.jpg` — captura desktop atual de Resultados.
- `asu-resultados-comparacao.jpg` — wireframe e implementação lado a lado.

## Limite funcional que permanece para confirmar

O banco não tem uma entidade separada chamada “parecer descritivo”; o dado disponível é `diary_entries.notes`. O relatório agrega essas observações diárias por aluno no mês, sem criar pareceres. Antes de afirmar que isso cobre a semântica pretendida pelo usuário, confirmar que os registros de `notes` são de fato o parecer que a escola quer apresentar. Se não forem, há uma lacuna de produto/schema que precisa ser definida; não inventar pareceres nem criar uma nova tabela automaticamente.

## Auditoria das telas e controles

A cobertura visual foi agrupada pelas 83 referências; fixtures diferentes nos wireframes e na prévia explicam diferenças de conteúdo. Não julgar como desvio visual quando só a massa de dados divergir. As referências de status da plataforma, estoque, matrículas, usuários e calendário devem ser conferidas com fixtures específicos antes de comparar contagens, estado saudável ou linhas vazias. Manter uma lista de evidências com arquivo da referência, rota, screenshot atual, divergência e decisão.

Concluir a auditoria funcional interativa por rota, registrando cada controle como: funcional (API/ação/navegação observada), parcial, sem ação real, ou bloqueado por permissão/dados. Incluir, no mínimo:
- Galeria: seleção de evento automática, adicionar/editar imagem e vídeo, remover mídia.
- Planejamentos: criar, editar campos permitidos, anexos, imprimir, reutilizar, enviar/revisar/aprovar/devolver/comentar/excluir.
- Diário e Resultados: filtros e URL, autosave, registro, impressão e exportação.
- Almoxarifado e Uniformes: materiais, movimentos, estoque, solicitações, devoluções e exclusões.
- Status/reset: histórico sem incidentes, estados de saúde e restrições de reset.
- Administração: usuários, convites (incluindo reenviar/cancelar), permissões granulares, auditoria.
- Perfil: autosave, sessões ativas/encerramento e busca global.

Ao terminar, atualizar este relatório com os resultados observados, não inferidos. Não afirmar fidelidade de 100% sem resolver toda divergência sustentada pelas referências. Não deixar servidor aberto.

## Próxima etapa — latência antes da migração

Investigar as consultas que chegam a aproximadamente 599 ms e medir os segmentos separadamente:
1. navegador → Worker e retorno;
2. autenticação/validações no Worker;
3. aquisição de conexão via Hyperdrive/pooler;
4. tempo SQL real e plano da consulta no PostgreSQL;
5. volume da resposta, round-trips e chamadas em série/N+1.

Repetir as medições em condições equivalentes e registrar p50/p95 antes/depois. Corrigir apenas gargalos demonstrados e buscar redução de pelo menos 80% da espera total. Não prometer 5 ms ponta a ponta sem medições. Não expor tokens, senhas ou dados pessoais. Se a causa dominante for limite do plano Supabase, apresentar evidências de CPU, memória, conexões, fila, cache e plano SQL antes de recomendar upgrade. CI permanece ignorado.

## Depois da análise de latência — Aiven

Somente após a medição, avaliar a oferta Aiven informada (1 vCPU/1 GB RAM) contra volume do banco, conexões simultâneas, cache hit, tamanho do banco, carga observada e margem operacional. Preparar scripts de migração reversíveis apenas então, com checagem de constraints/contagens, anexos, validação pós-cópia, cutover e rollback. Não remover Supabase nem trocar produção sem autorização explícita.
