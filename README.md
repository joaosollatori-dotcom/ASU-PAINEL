# Painel ASU

O desenvolvimento segue [DDD e engenharia de requisitos orientada a valor](docs/DDD_E_REQUISITOS.md), com contextos delimitados, vocabulário de domínio e validação por múltiplos stakeholders.

Plataforma web de atendimento do projeto social para **ASU - Mutuns** e **ASU - R. de Palha**. O projeto é uma aplicação Java real conectada ao PostgreSQL do Supabase; o navegador não usa dados fictícios nem localStorage como banco.

## Arquitetura

- Java 21 e Spring Boot 4.1.3.
- API REST Spring MVC com validação e transações.
- PostgreSQL no Supabase, no esquema `asu`.
- Frontend desktop em HTML, CSS e JavaScript, consumindo exclusivamente a API Java.
- Docker multi-stage, usuário não privilegiado e health check.
- Testes de contrato HTTP com JUnit, Spring MockMvc e Mockito.

O código está organizado por domínio em `src/main/java/br/com/asu/painel`: rede, pessoas, estrutura acadêmica, matrículas e notas/resultados. Os próximos domínios seguem o catálogo ASU informado pelo cliente.

## Executar

Use a conexão **Session pooler** do projeto Supabase. Não coloque credenciais no repositório.

```sh
export DATABASE_URL='jdbc:postgresql://HOST:PORT/postgres?sslmode=require'
export DATABASE_USER='USUARIO'
export DATABASE_PASSWORD='SENHA'
mvn clean test
mvn spring-boot:run
```

Abra `http://localhost:8080`. A aplicação configura o `search_path` como `asu` em cada conexão.

## Docker

```sh
docker build -t painel-asu .
docker run --rm -p 8080:8080 \
  -e DATABASE_URL \
  -e DATABASE_USER \
  -e DATABASE_PASSWORD \
  painel-asu
```

O endpoint de saúde é `GET /actuator/health`.

## API implementada

- `GET /api/v1/dashboard`: indicadores consolidados das unidades.
- `/api/v1/units`: cadastro, consulta e edição das unidades.
- `/api/v1/units/{unit}/people`: alunos, responsáveis, professores, funcionários e fornecedores; pesquisa, filtros e duplicidades.
- `/api/v1/units/{unit}/academic/*`: anos, turmas, vagas e disciplinas.
- `/api/v1/units/{unit}/enrollments`: matrícula, situação, rematrícula, transferência de turma e transferência entre unidades.
- `/api/v1/units/{unit}/classes/{class}/diary`: notas, aulas, faltas e bloqueio por fechamento.
- `/api/v1/units/{unit}/classes/{class}/results`: médias, frequência e resultado.

## Supabase

As migrações versionadas ficam em `supabase/migrations`. As duas migrações existentes estão aplicadas no projeto `cvhwcgdhvycbtyjrulbd`.

O esquema atual ainda contém tabelas antigas sem RLS e o Supabase Advisor classificou isso como crítico. Como habilitar RLS sem políticas bloquearia a aplicação, a correção será feita junto do módulo de usuários, perfis e permissões, em uma migração única e testada.

## GitHub Pages

GitHub Pages publica o frontend estático da raiz. Ele precisa da URL pública da API Java na tela **Conexão do servidor**. O backend Java não pode executar dentro do GitHub Pages e deve ser hospedado a partir do `Dockerfile`.

## Correções para o projeto social

Consulte [cobertura, migrações e decisões pendentes](docs/CORRECOES_RELATORIO_SOCIAL.md). O frontend passa a reunir atendimento por participante, responsáveis, inscrições, documentos, biblioteca, encontros e distribuição. Finanças e gestão trabalhista não fazem parte dos percursos.

Para verificar as alterações localmente:

```sh
mvn verify
npm ci
npx playwright install chromium
npm test
```

Os testes usam dados sintéticos. As novas migrações devem ser aplicadas antes da implantação; a aplicação não executa migrações automaticamente.
