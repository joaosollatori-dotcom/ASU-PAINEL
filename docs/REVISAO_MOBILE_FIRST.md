# NOW mobile · Correções da auditoria

**15 de dezembro de 2026 · Base f9224d7 · Verificação local**

Os 48 registros das três rodadas incluíam 5 bloqueadores, 25 divergências leves, 10 observações de robustez e 8 notas. A tabela mantém a numeração original. As decisões de acesso e os comportamentos que já funcionavam aparecem separados das mudanças de código.

## O que mudou em cada tela

| ID | Tela e referência | Resultado |
|---|---|---|
| 05, 33 | Cabeçalhos e navegação · N1, N3, N4 | Em Matrículas, Histórico, Aulas, Diário, Diário realizado e Resultados, os filtros ocupam uma área própria abaixo do título. A barra inferior permanece dentro da largura da tela. |
| 06, 07 | Matrículas e ações dos cartões · B2, B7–B10, B19–B21 | Nova matrícula, Operações, lançamento no Histórico e impressão cabem na largura útil. Os botões de participantes, matrículas e documentos comportam os rótulos inteiros. A edição de matrícula identifica a ação de salvar. |
| 11, 38 | Secretaria · `/matriculas` · B8–B9 | Indicador de situação com texto e cor. Mudanças rápidas de situação e classe aplicam a última combinação e atualizam a URL. Foram testadas as entradas pela lista, pela busca e por “Sem matrícula ativa”, além das três etapas e do cancelamento. |
| 36 | Gestos de borda · B8–B9, B15 | O conteúdo das folhas cabe sem arrastar para os lados. O gesto Voltar continua a cargo do sistema. A origem da ocorrência anterior permanece indeterminada. |
| 41 | Secretaria · `/historico-unidade` · B10, checklist §9 | Em ano sem turma, a folha explica onde cadastrar a turma pelo computador e oferece Fechar. Não há atalho para uma rota bloqueada. |
| 01 | Participantes · `/alunos` · B7 | A lista e a ficha indicam “Revisar nascimento” quando a data é inválida. Esses registros ficam fora das faixas etárias. A consulta evita converter datas inválidas diretamente no banco. |
| 08, 09, 47 | Lista e ficha · `/alunos?student=…` · B7 | Busca fixa, avatar, turma e situação, total filtrado sobre o geral e filtros por categoria, contato e ausência de foto. Idade mantém o seletor com a faixa legível. A turma depende de permissão para consultar matrículas. |
| 10 | Edição da ficha · B8 | Seções recolhíveis com acesso direto, progresso e Salvar fixo. O salvamento automático continua disponível. |
| 12 | Secretaria · `/prematriculas` · B10 | Origem combinada com situação, contagem por situação e acesso à fila de revisão. |
| 25, 44 | Busca e documentos · `/documentos-aluno` e `/prematriculas` · B2, B20–B21 | Folhas com 90% da largura e até 90% da altura visível. Anexos em uma coluna. Situação de cada documento na lista, incluindo dispensa, e “Trocar aluno” no detalhe. A consulta respeita a unidade e a permissão de leitura. |
| 02, 27 | Secretaria e Direção · `/inicio` · B4–B5 | Corrigidos os nomes das colunas lidos pelo serviço. Os painéis indicam o período e usam o mesmo critério para matrículas e pendências documentais. A fila inicial da Direção conta somente planos que aguardam decisão. |
| 15, 16, 17, 18 | Início por perfil · B4–B5 | Secretaria reúne os dois contadores e os atalhos “Ver fila” e “Revisar”. Educador vê até duas aulas e um cartão de pendências. Direção vê até dois alertas por gravidade antes da revisão e uma faixa com alunos, turmas e matrículas. Saudação e contexto na mesma linha. |
| 13, 42 | Professor · `/diario` · B11–B12 | Cartões de turma e matéria, campo decimal, presença e falta identificadas, ação coletiva e Salvar explícito sem duplicar o envio automático. A faixa de abas revela a seção selecionada. |
| 14, 45 | Professor · `/aulas` e `/registros` · B13 | Agenda por dia e horário com acesso ao Diário da aula. Diário realizado aceita matéria e data juntas. |
| 31, 48 | Professor · `/aulas?new=1` · B2, B14 | O educador pode vir do vínculo de matéria e turma, sem pedir acesso à lista de pessoas. O planejamento mantém as quatro etapas e separa campos roláveis dos comandos do rodapé. |
| 46 | Diário, Aulas, Histórico e edição do participante · B10–B14 | Campos de data em repouso mostram o mês por extenso em português. Ao editar, o seletor nativo segue a configuração do dispositivo. |
| 23, 24 | Direção · `/revisao` e `/eventos` · B15, B23 | Revisão usa situações em português e rótulos nas ações. Tocar no evento revela detalhes. Eventos futuros planejados aparecem como “Próximo” e concluídos como “Realizado”. |
| 34, 39 | Direção · `/resultados` · B15, B19 | Média da turma, prévia legível, formato A4, seleção de colunas e impressão. Quando o navegador aceita compartilhar arquivos, o aparelho gera o PDF para a opção “Compartilhar PDF”. |
| 19, 20, 28 | Acesso e `/perfil` · B1, B3 | “Entrar”, código com seis posições, “Reenviar código” e versão do aplicativo no Perfil. O campo aceita colagem e códigos mais longos. Dicas de teclado ficam ocultas no celular. |
| 21, 22, 40 | Carregamento e listas vazias · B3, B22 | A abertura usa blocos de carregamento até identificar o perfil. Há instruções nos estados vazios e “Tentar novamente” quando a consulta falha. |
| 26 | Ficha e Matrículas · B3, B7–B8 | **Mitigação.** A lista recuperou-se de erro 500 simulado. Também foi removida uma conversão de data que podia falhar. A origem dos erros intermitentes observados em produção continua sem confirmação. |
| 29, 30, 35 | Navegação e Notas do aluno · N1–N4, B22 | Destinos continuam condicionados ao acesso. Secretaria mantém Documentos em N3. Notas mostra o filtro quando há matérias e explica o estado vazio quando não há vínculo. Frequência ocupa uma linha. |
| 32, 43 | Aluno · `/inicio?view=notas` · B3 | A recarga sem rede reaproveita a página previamente armazenada mesmo após redirecionamento. A sessão só mostra as notas em cache depois de “Continuar offline”. |
| 37 | Resultados · B15 | Preservada a rota canônica `/aulas` com os parâmetros da consulta. A troca de endereço, por si só, é esperada. |
| 03, 04 | Direção e notificações · B2, B15, B23–B24 | Correções já presentes na base. A suíte verificou o toque no sino, a abertura do plano dentro da Revisão e a restrição da Galeria na Direção. |

As rotas exclusivas do computador mantêm o contrato da Fase 4. O acesso direto no celular retorna ao Início com aviso temporário.

## Critérios adotados

- **Idade.** A idade é calculada em UTC. Novas datas de nascimento ou alterações de participantes devem resultar em idade de 0 a 125 anos. Dados antigos permanecem intactos e outros campos da ficha podem ser editados sem alterar o nascimento legado.
- **Indicadores.** Matrículas ativas abrangem todos os anos letivos da unidade. Cada matrícula ativa com documentação “Pendente” ou “Incompleto” conta uma vez, independentemente do número de arquivos. A fila de pré-matrículas considera “Recebida” e “Em análise”. Planos devolvidos aguardam o educador.
- **Resultados.** A média da turma é a média aritmética simples das médias numéricas da matéria selecionada. Ausências de nota ficam fora do cálculo.

## Verificação e limites

- Chromium com toque, agente de usuário móvel e tela de 375 × 667 para as capturas. As 37 imagens usam registros simulados, sem nomes ou arquivos de produção.
- `npm test` passou na verificação de tipos, nos 2 testes de banco e nos 49 testes de serviço. `npm run test:browser` passou nos 164 testes, incluindo 22 novos. O empacotamento do Worker passou em modo `--dry-run`.
- A recarga offline foi exercitada em Chromium com serviço de cache ativo. A instalação em aparelho físico e o gesto nativo de voltar ficaram fora desta execução. O compartilhamento foi simulado sem enviar arquivo. O PDF de teste com 80 registros gerou 8 páginas A4.
- A validação foi local. Não houve publicação, gravação em produção ou conferência dos totais reais após as mudanças.
