# NOW · Revisão final do frontend mobile

**15/12/2026** · Referências N1–N6 e B1–B24 · Base local `8267c3c` · Recursos `now-20261215-04`

Esta rodada altera o frontend e os testes de navegador. As telas foram verificadas em Chromium com toque e dados simulados. A galeria de evidências usa 375 × 667. A comparação é com os registros P01–P16 de produção e F01–F17 da cópia local. Alguns itens observados em produção já tinham correção no commit de base. A presença no repositório não comprova publicação.

## Resultado por grupo

| Referência | Achados | Resultado no frontend |
|---|---|---|
| N1–N6, B1–B2 | P04, P14, F02–F03 | Conferidos os nove perfis. Painel limitado à largura útil, contador visível, alertas lidos e não lidos e comando coletivo. Mantidas as permissões e a restrição de rotas da Fase 4. |
| B3–B6 | P07–P09, P13, F17 | A base local já inclui login com código, cartões das filas, estados vazios orientados e atalhos por perfil. Os totais vêm da API. A diferença entre as contagens reais da Secretaria e da Direção exige nova conferência após publicação. |
| B7–B10 | P01–P03, P05–P06, P15, F16 | A base redistribui filtros, amplia ações, mantém a matrícula em três etapas e separa idades implausíveis do filtro adulto. A ficha agora quebra o nome longo em linhas. A edição conserva o salvamento automático e o botão Salvar. O ano 0001 continua no registro de origem. |
| B11 | F04–F05 | A análise mostra os dados declarados disponíveis, com decisões de pelo menos 44 px e sem atalhos de teclado no celular. Recusar arquiva a inscrição. Devolver ao candidato não está disponível na API. |
| B12–B15, B23 | P02, P10–P12, F04, F12, F15 | Contador com concordância, turma resolvida pelo identificador, histórico de revisão em português e retorno de 44 × 44 px. A base já abre o detalhe pela fila e pelo plano do Início. Conferidas as quatro etapas com cancelamento. |
| B16–B19 | F04, F06–F09, F14 | Busca por material e código, variação e resumo antes do movimento. Estoque com variações, saldo, alertas, filtros abaixo das abas e estado vazio. Rótulos de datas em português em repouso. Campos de uniforme com 44 px e aviso de baixa. Solicitações para aluno pedem justificativa na aba de estoque. |
| B20–B21 | P03, P16, F10 | Busca na fila, linhas de situação e ações legíveis. Substituição com tipo, nome e situação. Prévia para imagens compatíveis e opção de visualizar PDF no navegador. Para outros formatos permanece Baixar. Se o arquivo for salvo e a alteração de dados falhar, a folha informa a etapa concluída e permite tentar de novo sem reenviar o arquivo. |
| B22–B24 | P14, F01, F11, F13 | Turma no cartão da matéria, grade por evento, indicação de vídeo e visualizador em tela cheia com deslize, botões e teclado. Vídeos externos sem URL direta de mídia mantêm o link para o provedor. |

## Limites funcionais

- **Estoque.** A API atual usa saldo agregado por material. A variação do movimento fica na observação e reaparece na edição. O cartão indica saldo zerado e compara com o mínimo se a API o informar. Solicitações usam o serviço de uniformes, que exige um aluno, item destinado a alunos e tamanho. Não existe pedido interno independente nesse contrato.
- **Documentos.** A API recebe o arquivo e as informações em chamadas separadas. A prévia PDF depende do suporte do aparelho. A câmera física e o compartilhamento nativo não foram exercitados.
- **Acesso.** Nenhuma permissão foi ampliada. O aviso ao entrar em rotas de desktop foi preservado. Não houve implantação, edição de registros reais ou nova autenticação em produção.

## Verificação

- Execução no navegador mobile com dados fictícios para Secretaria, Direção, Professor, Aluno, Responsável, Coordenação, Almoxarifado, Biblioteca e Administração de rede. A largura do documento ficou em 375 px nos estados medidos e os nove painéis de notificações ficaram dentro da área visível.
- Fluxos adicionais com API simulada confirmaram que a substituição envia um arquivo e os dados alterados, e que o movimento preserva a observação junto à variação. Nenhum desses testes usa a base de produção.
- Galeria de evidências com 43 capturas de 375 × 667. Os dois cenários de revisão da Galeria usam mídias fictícias e exercitam toque, deslize, retorno e fechamento.
- Regressões automatizadas em `tests/flows.cjs`. A suíte de navegador é executada com `npm run test:browser`. A verificação de tipos, banco e serviços é executada com `npm test`.

**Execução final** · 169 de 169 testes de navegador passaram. Tipos, banco e serviços passaram.
