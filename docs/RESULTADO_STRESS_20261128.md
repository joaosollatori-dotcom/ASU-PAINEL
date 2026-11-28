# Painel ASU — teste massivo de 28/11/2026

Execução local com backend Java real e PostgreSQL 18.1 descartável. Cinco agentes especializados e coordenação: estoque/biblioteca, concorrência acadêmica, CSV/impressão, gerador HTTP e navegador. Nenhuma operação foi enviada ao banco de produção.

Resultado HTTP: **aprovado**. Foram **85.000 operações mistas**, além das disputas e recuperação abaixo; pico configurado de **1.000 trabalhadores concorrentes**. Cada trabalhador espera sua resposta antes da próxima operação; isso não equivale a 1.000 usuários navegando. Fixtures: 1.000 pessoas e 200 matrículas.

## Medições HTTP

| Fase | Concorrência | Requisições | req/s | p50 ms | p95 ms | p99 ms | Erros inesperados |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 empréstimos disputando um exemplar | 100 | 100 | 1260.5 | 63.7 | 76.2 | 78.1 | 0 |
| 100 devoluções simultâneas do mesmo empréstimo | 100 | 100 | 2812.3 | 24.7 | 32.5 | 33.6 | 0 |
| Carga mista 10 | 10 | 1,000 | 300.8 | 8.6 | 216.1 | 296.1 | 0 |
| Carga mista 50 | 50 | 2,000 | 350.5 | 114.0 | 352.7 | 469.2 | 0 |
| Carga mista 100 | 100 | 4,000 | 363.8 | 220.9 | 675.5 | 913.1 | 0 |
| Carga mista 200 | 200 | 8,000 | 324.4 | 501.9 | 1563.9 | 2280.9 | 0 |
| Carga mista 500 | 500 | 20,000 | 377.7 | 1197.0 | 2279.8 | 2948.2 | 0 |
| Carga mista 1000 | 1000 | 30,000 | 420.1 | 2267.1 | 3298.6 | 3936.7 | 0 |
| Carga mista 200 | 200 | 20,000 | 428.3 | 361.6 | 1198.5 | 1756.6 | 0 |
| 100 baixas disputando saldo de 10 | 100 | 100 | 1098.5 | 50.0 | 85.1 | 90.4 | 0 |
| Recuperação após pico | 1 | 50 | 1445.1 | 0.6 | 1.6 | 3.5 | 0 |

Rejeições esperadas de negócio estão separadas dos erros inesperados: falta de saldo, exemplar ocupado e empréstimo já devolvido. CSVs foram integralmente baixados e cada exportação validou 200 registros e os metadados. Foram 8500 edições confirmadas e 8.500 exportações durante a carga mista.

## Integridade persistida

- PASSOU: Um único empréstimo aceito por exemplar — observado 1; esperado 1.
- PASSOU: Uma devolução altera o empréstimo — observado 1; esperado 1.
- PASSOU: Nenhum empréstimo aberto após devolução — observado 0; esperado 0.
- PASSOU: Saldo corresponde a todas entradas e saídas confirmadas — observado 1000000; esperado 1000000.
- PASSOU: Número de movimentos persistidos — observado 17001; esperado 17001.
- PASSOU: 1000 pessoas preservadas após edição em massa — observado 1000; esperado 1000.
- PASSOU: Última edição confirmada de cada pessoa foi preservada — observado 0; esperado 0.
- PASSOU: 200 matrículas preservadas — observado 200; esperado 200.
- PASSOU: Exatamente 10 baixas aceitas — observado 10; esperado 10.
- PASSOU: Saldo nunca ultrapassa o disponível — observado 0; esperado 0.

## Navegador e regressões

Vinte contextos isolados de Chromium executaram navegação, edição persistida, download CSV e impressão PDF. Resultado: 20/20 sessões aprovadas, 0 falhas. APIs atingiram Java real; qualquer chamada a API externa foi bloqueada. O teste serviu JavaScript/CSS atuais da cópia de trabalho, com a API Java do artefato compilado.

A verificação final `mvn verify` passou 22 testes, sem falhas nem testes ignorados. A suíte contratual do navegador usa respostas controladas e passou 20 testes; sua evidência é distinta das sessões reais acima. A regressão de migrações também passou. As oito disputas Java com PostgreSQL real cobrem saldo fracionário, entradas/saídas simultâneas, saldo insuficiente, empréstimos/devoluções, vagas, reativação, convite único e fechamento versus diário.

## Correções

- Bloqueio do exemplar antes da verificação de empréstimo; consultas de retorno evitam carregar todo histórico.
- Gravações acadêmicas coordenadas por unidade, com ordem fixa entre unidades; reativação respeita vagas, convites são relidos após bloqueio e diário respeita fechamento concorrente.
- Consultas de matrícula/turma filtram por ID no banco.
- CSV e impressão recebem título, data, horário/fuso, unidade, usuário, filtros, total e identificador. Sem autenticação, o usuário consta como não identificado. CSV preserva Unicode e escapa separadores, aspas, quebras e fórmulas.
- Impressão oculta ações e avisos operacionais; o PDF foi inspecionado visualmente e teve seus metadados conferidos por extração de texto.
- Instalação própria usa seu servidor; configuração explícita tem prioridade. A URL padrão permanece disponível no GitHub Pages.

## Alcance e limites

Ambiente Linux x64, Java 21, Node 24; nove CPUs visíveis e aproximadamente 9,73 GiB de memória visível, sem garantia de exclusividade. Pool JDBC de dez conexões. Maior RSS Java amostrado: 930.5 MiB.

Os dados e o histórico crescem entre patamares; portanto, as diferenças de latência não isolam apenas concorrência. Gerador e servidor compartilham o ambiente. Os números não certificam a capacidade do Render/Supabase e não representam ensaio de horas ou dias. Gravações acadêmicas na mesma unidade são serializadas; os testes acadêmicos verificam integridade, sem medir throughput sustentado. Formulários antigos ainda seguem a política atual de sobrescrita, sem controle otimista de versão.

Pontos de escala ainda existentes: histórico de movimentos sem paginação, soma do histórico do item sob trava e procura repetida de itens/pessoas na renderização. A carga não demonstra que esses pontos causam cada latência observada; são limites identificados na revisão do código.

Reprodução: [STRESS.md](STRESS.md), [ACADEMIC_CONCURRENCY.md](ACADEMIC_CONCURRENCY.md), workflow manual `Isolated HTTP stress`. Evidência completa compacta: [stress-results-20261128.json](stress-results-20261128.json).
