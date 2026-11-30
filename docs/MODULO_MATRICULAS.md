# Módulo de matrículas e ficha do aluno

Este documento registra a cobertura funcional implementada para as duas unidades da rede ASU. O módulo usa o backend Cloudflare Workers (Hono + Drizzle), PostgreSQL no Supabase e a interface web do painel.

## Cobertura do catálogo ASU

| Código | Função | Implementação |
| --- | --- | --- |
| ASU-008 | Transferir alunos entre unidades | Transfere a matrícula ativa, cria o aluno na unidade de destino e preserva perfil, responsáveis, documentos e histórico. |
| ASU-010 | Cadastrar alunos | Ficha cadastral completa do aluno. |
| ASU-011 | Editar dados dos alunos | Edição da ficha, documentos pessoais, endereço, saúde, escola atual/anterior e observações. |
| ASU-012 | Pesquisar pessoas | Pesquisa de aluno por nome, CPF, mãe ou pai. |
| ASU-013 | Cadastrar responsáveis | Cadastro de mãe e pai com contatos, documentos, profissão e papéis legais/financeiros. |
| ASU-017 | Identificar contatos duplicados | Reutiliza responsável da mesma unidade por CPF ou e-mail e impede CPF duplicado de aluno. |
| ASU-018/019 | Contatos sem e-mail/celular | Os dados ficam disponíveis na ficha e nas consultas do módulo. |
| ASU-020/021 | Atualização cadastral por aluno/responsável | API de atualização da ficha preparada para os portais. |
| ASU-022 | Ficha de saúde | Tipo sanguíneo, alergias, medicamentos, deficiência, necessidades especiais e contato de emergência. |
| ASU-023 | Registrar matrícula | Matrícula do aluno em turma com validação de vagas. |
| ASU-024 | Editar matrícula | Turma, origem, situação, financeiro, documentos e observações. |
| ASU-025 | Consultar matrículas | Listagem por unidade e situação. |
| ASU-026 | Relatório de matrículas | Exportação CSV. |
| ASU-027 | Realizar rematrícula | Cria matrícula no novo ano/turma ligada à anterior. |
| ASU-028 | Desfazer rematrícula | Cancela sem apagar histórico e bloqueia se houver notas. |
| ASU-029 | Relatório de rematrícula | Consulta específica das matrículas originadas de rematrícula. |
| ASU-030 | Receber matrícula on-line | Formulário completo de pré-matrícula. |
| ASU-031/032 | Deferir/indeferir inscrição | Análise com situação e observação. |
| ASU-033 | Consultar vagas | Usa capacidade e ocupação das turmas antes de matricular. |
| ASU-034 | Configurar fases | Cadastro, edição e exclusão das fases ordenadas. |
| ASU-035 | Configurar portal de pré-matrícula | Habilitação, instruções e termos por ano letivo. |
| ASU-036 | Configurar rematrícula | Habilitação do processo por ano letivo. |
| ASU-037 | Etapa financeira | Exigência configurável e situação financeira por matrícula. |
| ASU-038 | Origem da matrícula | Origem registrada na inscrição e na matrícula. |
| ASU-039 | Matrícula on-line | Inscrição deferida vira aluno e matrícula reais. |
| ASU-040/041 | Rematrícula on-line e link | Convite com token, validade, canal e aceite pelo responsável. |
| ASU-042 | Enturmar aluno | Matrícula vinculada à turma escolhida. |
| ASU-043 | Transferir entre turmas | Transferência no mesmo ano com validação de vagas. |
| ASU-124 | Documentos exigidos | Configuração de tipos obrigatórios por unidade. |

## Dados da ficha do aluno

- Identificação: nome, nascimento e idade calculada, CPF, RG, órgão/UF/data de emissão, nacionalidade, naturalidade, gênero e raça/cor.
- Contato e endereço: telefone, e-mail, CEP, logradouro, número, complemento, bairro, cidade e UF.
- Vida escolar: escola atual e escola anterior.
- Saúde e apoio: contato de emergência, tipo sanguíneo, alergias, medicamentos, deficiência, necessidades especiais e transporte.
- Responsáveis: mãe e pai, CPF, RG, telefone, e-mail, profissão, local de trabalho e responsabilidades legal/financeira/retirada.
- Arquivos: tipo, nome de exibição, nome físico, versão, situação, data de recebimento/devolução, observações, substituição e download.
- Uniformes: item, tamanho, quantidade, solicitação, separação, entrega, devolução, condição e cancelamento.

## Integridade operacional

As operações críticas são transacionais. Transferências e conversão de pré-matrícula não deixam registros pela metade em caso de erro. Matrículas, rematrículas, inscrições e transferências gravam eventos para auditoria. Arquivos são limitados a 10 MB e permanecem privados no esquema `asu`, acessados somente pela API.
