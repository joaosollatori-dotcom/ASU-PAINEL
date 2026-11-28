# Teste de stress HTTP real

`tests/stress.cjs` usa somente `node` (versão 22 ou superior), sem Playwright, mocks ou servidor de prévia. Requer o backend Java real, todas as migrações aplicadas e um PostgreSQL local descartável. O programa recusa destinos fora de loopback e exige confirmação explícita de isolamento:

```sh
STRESS_ISOLATED=yes STRESS_URL=http://127.0.0.1:8080 node tests/stress.cjs
```

O workflow manual **Isolated HTTP stress** cria seu próprio PostgreSQL 17, migra o banco, compila e inicia a aplicação Java e arquiva JSON de evidências e log do servidor. Não usa segredos nem conexão do Supabase. O banco desaparece ao terminar o job. Em execução local, descarte o banco inteiro depois; o programa deixa os dados sintéticos disponíveis para auditoria.

O mesmo workflow habilita os testes Java de concorrência contra PostgreSQL real antes da carga e executa `tests/browser-stress.js` depois dela: vinte contextos de navegador, navegação, gravação, CSV e impressão. Esses percursos têm sua própria unidade e seu próprio relatório. Os arquivos JavaScript e CSS da cópia de trabalho são servidos ao navegador pelo teste; chamadas de API continuam atingindo o backend Java, e qualquer chamada de API externa é bloqueada.

O teste cria uma unidade exclusiva, 1.000 participantes, 200 matrículas, estoque e biblioteca. O perfil padrão `massive` executa 10 trabalhadores/1.000 operações, 50/2.000, 100/4.000, 200/8.000, 500/20.000 e 1.000/30.000; conclui com 200/20.000 para observar carga mantida após os picos. Os 85.000 pedidos misturam painel, buscas, listas, edições, entradas e baixas fracionárias e exportação CSV. `STRESS_PROFILE=standard` executa somente os quatro primeiros patamares (15.000 pedidos). Cada trabalhador aguarda sua resposta antes da próxima operação: trata-se de carga em circuito fechado, não de uma taxa constante de chegadas. CSVs são consumidos por completo e verificados; cada relatório deve conter exatamente 200 matrículas, além dos metadados.

Além da carga mista, 100 pedidos disputam um exemplar, 100 tentam devolvê-lo e 100 baixas disputam saldo de dez unidades. Rejeições de negócio esperadas são registradas separadamente por status HTTP; qualquer HTTP inesperado, timeout ou violação de persistência reprova a execução. O teste exige um único empréstimo, uma única devolução, dez baixas aceitas, saldo correto, todos os movimentos confirmados persistidos e a última edição confirmada de cada pessoa preservada. Cinquenta consultas de saúde medem recuperação após o pico.

Cada fase registra pedidos, concorrência, duração, pedidos por segundo, p50/p95/p99, distribuição de status e exemplos de falhas. Esses percentis representam tempo HTTP completo observado pelo gerador, incluindo download, sem o custo de parsing JSON. O JSON final contém as asserções e identifica a unidade sintética para inspeção.

Resultados locais descrevem os recursos e a configuração usados. Não comprovam capacidade do Render ou do Supabase de produção, não medem múltiplos servidores e não substituem testes prolongados. O pico configurado é 1.000 operações simultâneas, limitado pela velocidade do gerador e do servidor; não é uma alegação de 1.000 pessoas reais navegando.
