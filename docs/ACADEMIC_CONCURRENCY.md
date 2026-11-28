# Concorrência acadêmica

As gravações de turmas, inscrições/matrículas, conversões, rematrículas, notas e fechamento adquirem um `pg_advisory_xact_lock` por unidade antes de consultar o estado mutável. O PostgreSQL libera o bloqueio ao confirmar ou reverter a transação. Transferências entre unidades adquirem os bloqueios em ordem numérica, evitando inversão da ordem entre transferências opostas.

A escolha prioriza integridade: gravações acadêmicas na mesma unidade ficam serializadas. Consultas e exportações continuam paralelas, assim como gravações em unidades diferentes. O bloqueio é cooperativo entre estes serviços; alterações SQL externas não seguem automaticamente esse protocolo. Isto não substitui controle de versão para detectar formulários antigos enviados por usuários diferentes.

As consultas de uma matrícula e de uma turma agora filtram pelo ID no banco, evitando carregar toda a unidade a cada gravação.

## Verificação reproduzível

`AcademicConcurrencyTest` usa PostgreSQL real, cria um esquema sintético aleatório para cada teste e o remove ao terminar. Executar somente contra uma instância local de teste:

```sh
ASU_TEST_JDBC_URL=jdbc:postgresql://127.0.0.1:55434/postgres \
ASU_TEST_DB_USER=postgres ASU_TEST_DB_PASSWORD='' \
mvn -Dtest=AcademicConcurrencyTest,ReportRegressionTest test
```

Sem `ASU_TEST_JDBC_URL`, os testes reais são explicitamente ignorados. Os testes cobrem:

- 40 solicitações simultâneas disputando 8 vagas: exatamente 8 inscrições ativas.
- Duas reativações simultâneas disputando uma vaga: exatamente uma aceita.
- Gravação de diário concorrente com fechamento: rejeita escrita após fechamento e preserva nota anterior.
- 20 aceites simultâneos do mesmo convite: exatamente uma rematrícula e convite encerrado como aceito.

Os quatro cenários passaram localmente, junto às três regressões existentes de `ReportRegressionTest`. São testes de integridade com disputa simultânea; não medem capacidade sustentada de matrículas/notas nem representam o ambiente de produção.
