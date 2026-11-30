# Correções do relatório de 28/11/2026

Base examinada: `4c89feb`. Alterações em branch própria; não foram usados cadastros reais para os testes de gravação. Não há publicação em produção nesta entrega.

## Cobertura

| Achados | Implementação e limite |
|---|---|
| 01–02, 26 | Identidade de projeto social; financeiro retirado dos percursos e do CSV; novos processos não exigem etapa financeira. Dados legados conservados. Regime de contratação retirado do formulário; formação aparece para educador. |
| 03–04, 38 | Atividade/curso da turma, nível e etapa opcionais; modalidade explícita de acompanhamento (notas, frequência, descritivo, sem classificação). Turmas anteriores conservam notas para não reinterpretar lançamentos existentes. |
| 05, 49 | Distribuição como saída de estoque; destinatário escolhido entre pessoa, referência familiar, grupo, evento ou outro; identificação obrigatória na entrega. Não exige inscrição em aula. |
| 06 | Responsáveis e referências familiares admitidos; **não existe cadastro de núcleo familiar**. Integrantes, mudanças de composição e regra de atendimento familiar dependem da definição indicada no relatório. |
| 07–08, 52 | Papéis adicionais na mesma identidade; criação de participante concentrada em Participantes; pessoas têm detalhe/edição. Papéis são adicionados sem remover vínculos históricos. |
| 09–11, 13, 15 | Identidade na navegação contextual, código e nascimento nos seletores; documentos sem seleção automática; mudança de seleção atualiza o destino; mudança de unidade limpa parâmetros incompatíveis. |
| 12 | Aviso antes de navegação, troca de unidade e fechamento com formulário alterado; cancelamento conserva o formulário. Não há armazenamento persistente de rascunhos. |
| 14, 16–18 | Ficha de consulta reúne vínculos e acessos; edição deliberada; criação recolhida; atalho contextual; cadastro começa por nome e nascimento, complementos em seções expansíveis. |
| 19 | Pré-inscrição dividida visualmente em seções; navegação protegida. Continua tendo uma submissão final: separação em solicitações independentes depende do processo de ingresso a validar. |
| 20–21, 25 | Obrigatoriedade visível, erros junto aos campos quando fornecidos pela API, exemplos de CPF/CEP/telefone/UF, informação sobre campos escolares opcionais. |
| 22–24 | Responsáveis de qualquer vínculo, selecionando pessoa existente; autorização não vem marcada; saúde distingue não informado, não perguntado, desconhecimento, ausência declarada e descrição. Estados são guardados explicitamente no texto dos campos existentes, preservando compatibilidade. |
| 27, 51 | Filtro de pessoas separado do cadastro; busca nas listas; filtros de data e movimento no histórico de estoque. Busca textual usa os registros carregados, sem paginação remota nova. |
| 28–30 | Checklist de exigências, pendência ou dispensa sem arquivo, upload separado; limite explicado; pessoa no título; arquivos anteriores acessíveis quando preservados. |
| 31 | Exigências existentes podem ser revistas, desativadas ou tornadas opcionais e dispensadas por atendimento. **Aplicabilidade por atividade ainda não foi definida**; a configuração continua por unidade. Não foram desativadas exigências reais automaticamente. |
| 32–35 | Operações recolhidas e abertas a partir da inscrição, identidade visível, destinos filtrados por unidade/período/vagas; dependências vazias bloqueiam envio e explicam o impedimento. Portal e documentação governam as operações correspondentes no servidor. |
| 36–37 | Ficha da turma com inscritos, educadores e atalhos; edição de períodos, turmas e atividades pela linha. Proteções contra capacidade inferior à ocupação e mudança de período/turma incompatível com históricos. |
| 39–42 | Etapas válidas no cliente e no servidor; mudança de turma limpa seleção de atividade; estados vazios explicados; encontros datados com chamada e anotações, sem presença presumida; histórico de correções; resultados classificatórios somente para modalidade Notas. |
| 43–46 | Dados completos da obra, links, exemplares contextuais e empréstimo por exemplar; estados vazios com ação; prazo deliberado, datas brasileiras e confirmação da data selecionada. |
| 47–48 | Material criado em diálogo dentro do movimento, conservando o formulário; quantidades decimais com até três casas, medida apresentada. Essa precisão é um limite técnico, não uma afirmação sobre as medidas usadas pelo projeto. |
| 50 | Estoque de uniforme opcional por solicitação; quando selecionado, entrega e devolução movimentam saldo na mesma transação, com proteção contra entrega repetida. |
| 53–54 | Cartões da unidade selecionada, destino de participantes compatível e definição dos contadores; recorte “todos os períodos” explícito. Novos indicadores de impacto social dependem da definição solicitada no relatório. |
| 55–58 | Carregamento visível, renderização antiga descartada, acesso direto às áreas, atalho de indicadores corrigido; erros de regra/contexto separados da indisponibilidade; estado de conexão atualizado. |
| 59 | Resultado parcial enquanto faltarem etapas ou encerramento; encerramento disponível no diário e verificado no servidor. |
| 60–61 | Notas/observações, vínculo documental e valores legados preservados quando omitidos na edição. |
| 62–63 | Gerar convite não marca envio nem depende de clipboard; cancelar prompts interrompe antes da gravação. |
| 64 | Portal fechado impede inscrição; rematrícula depende de habilitação; deferimento e conversão verificam exigências configuradas e documentos validados ou dispensados com motivo. Arquivos da pré-inscrição são conservados na conversão. |
| 65 | Conversão escolhe turma pelo nome, período e vagas em diálogo; servidor confere período. |
| 66 | Troca de arquivo conserva bytes anteriores com bloqueio transacional e oferece histórico/download. Arquivos sobrescritos antes desta mudança não são recuperáveis pela migração. |

## Decisões que não foram inventadas

- Cadastro e composição de núcleo familiar; convivência não é inferida do parentesco.
- Regra sobre várias inscrições ativas da mesma pessoa no mesmo período. A restrição existente permanece até essa definição; não foi convertida em regra nova nesta entrega.
- Público adulto e cadastro mínimo de ingresso: mantidas as validações existentes de nascimento e responsável na pré-inscrição, enquanto o projeto define sua aplicabilidade.
- Quais documentos e indicadores pertencem a cada atividade; períodos contínuos, ciclos e critérios de vagas específicos.
- A distribuição oferece referências explícitas; não presume que uma família equivale a uma pessoa nos indicadores.

## Aplicação

1. Fazer backup e aplicar, na ordem, as cinco migrações novas `20261128190000` até `20261128194000` no esquema `asu`, antes de implantar este código. As migrações não são aplicadas automaticamente no início da aplicação.
2. Executar `mvn verify`, `npm ci`, `npx playwright install chromium` e `npm test`.
3. Implantar backend e frontend juntos. Backend novo e banco antigo são incompatíveis devido às novas colunas/tabelas.
4. Validar com o projeto os atendimentos reais destacados no relatório antes de considerar encerradas as decisões de requisitos.

## Verificação

- 10 testes de contrato: contratos existentes, preservação de campos omitidos e rejeição de etapa/modalidade incompatível.
- 16 testes em Chromium: contextos, navegação, homônimos, cancelamento, convites, documentos, saúde, encontros e abertura das áreas, com API isolada e dados sintéticos.
- 1 teste de PostgreSQL via PGlite: aplica todas as migrações, conserva dados anteriores e exercita a consulta real de resultado parcial/final, precisão de estoque, arquivos anteriores, chamada sem presença presumida e exigências documentais.
- `mvn verify`: empacotamento concluído. CI ampliado com os testes de navegador e banco.

Não equivale a teste de gravação contra o Supabase de produção, medição com usuários, teste de concorrência completo ou validação de acessibilidade com leitor de tela.
