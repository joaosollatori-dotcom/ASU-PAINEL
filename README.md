# Now — Gestão de projetos sociais

Plataforma web de gestão dos projetos sociais da **Associação Somos Um**, usada pelas unidades **ASU - Mutuns** e **ASU - R. de Palha**. O backend roda 100% no **Cloudflare Workers** (V8 Isolates), sem cold start de servidor e sem hospedagem paga, preservando o frontend estático que já existia.

O desenvolvimento segue [DDD e engenharia de requisitos orientada a valor](docs/DDD_E_REQUISITOS.md).

## Stack

| Camada | Ferramenta |
| --- | --- |
| Framework HTTP | [Hono](https://hono.dev) |
| ORM / SQL | [Drizzle ORM](https://orm.drizzle.team) + `postgres` |
| Pool de conexões | Cloudflare Hyperdrive |
| Validação | Zod |
| Autenticação | Supabase Auth + `jose` (JWT local/JWKS) |
| Frontend | Cloudflare Workers Static Assets (`public/`) |
| Testes | `node:test`, PGlite e Playwright |

## Estrutura

```
src/
  index.ts              montagem do Worker, CORS, erros e assets
  env.ts                leitura das variáveis de ambiente
  types.ts              bindings e variáveis do Hono
  auth/                 sessão, contexto, permissões e Supabase
  db/                   cliente Drizzle/postgres.js e schema
  lib/                  erros, validação Zod e utilidades HTTP
  routes/               rotas Hono por domínio
  services/             regras de negócio e SQL
public/                 frontend estático preservado
supabase/migrations/    fonte de verdade do banco (esquema asu)
tests/                  banco (PGlite), serviços e fluxos de navegador
```

## Pré-requisitos

- Node.js 22+
- Conta Cloudflare com Workers e Hyperdrive
- Projeto Supabase com PostgreSQL

## Banco de dados

Aplique as migrações versionadas no Supabase antes do primeiro deploy. A API usa o esquema `asu`.

```sh
# com a CLI do Supabase linkada ao projeto
supabase db push
```

Crie o Hyperdrive apontando para o **Session pooler** do Supabase:

```sh
npx wrangler hyperdrive create asu-painel \
  --connection-string="postgres://postgres.PROJETO:SENHA@aws-0-REGIAO.pooler.supabase.com:5432/postgres"
```

Copie o `id` retornado para `hyperdrive[0].id` em `wrangler.jsonc`.

## Desenvolvimento local

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

O `wrangler dev` exige uma conexão PostgreSQL local para emular o Hyperdrive:

```sh
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE='postgres://usuario:senha@127.0.0.1:5432/postgres'
npm run dev
```

Abra `http://localhost:8787`.

## Variáveis e secrets

Em produção, configure os valores sensíveis como secrets:

```sh
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SUPABASE_JWT_SECRET   # opcional, validação local HS256
```

As demais variáveis ficam em `wrangler.jsonc`:

| Variável | Uso |
| --- | --- |
| `AUTH_ENABLED` | `true` em produção |
| `AUTH_COOKIE_SECURE` / `AUTH_COOKIE_SAME_SITE` | cookies de sessão |
| `AUTH_EMAIL_VERIFICATION_ENABLED` | exige link/código por e-mail |
| `AUTH_OTP_EXPIRY_MINUTES` | validade do código |
| `AUTH_SESSION_HOURS` | duração da sessão |
| `AUTH_INVITE_EXPIRY_DAYS` | validade de convites |
| `CORS_ALLOWED_ORIGINS` | origens permitidas, separadas por vírgula |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Supabase Auth |

## Deploy

```sh
npm run typecheck
npm test
npx wrangler deploy
```

O Worker publica a API e os arquivos de `public/` no mesmo domínio. O frontend continua consumindo `/api/v1/*`.

## Autenticação e acesso

A autenticação usa o Supabase Auth (e-mail, senha e confirmação por link mágico ou código). O Worker valida a sessão, mantém a sessão em `user_sessions` e aplica perfis/permissões por unidade. Para validar JWTs na borda sem chamada HTTP, configure `SUPABASE_JWT_SECRET` (HS256) ou deixe o Worker usar o JWKS público do Supabase; em último caso há fallback para `/auth/v1/user`.

Primeiro administrador da rede:

```sql
SET search_path TO asu;

INSERT INTO app_users(user_id, display_name, status)
VALUES ('UUID_DO_USUARIO_AUTH', 'Administrador da rede', 'ACTIVE')
RETURNING id;

INSERT INTO user_access(user_id, app_user, profile, unit, active, status, scope)
SELECT 'UUID_DO_USUARIO_AUTH', <ID_RETORNADO_ACIMA>, id, 1, true, 'ACTIVE', 'NETWORK'
FROM access_profiles WHERE code = 'NETWORK_ADMIN';
```

Com `AUTH_ENABLED=false` o painel usa um contexto de desenvolvimento e não deve ser publicado.

## Testes

```sh
npm test            # tipagem + migrações + serviços com PGlite
npm run test:browser
```

- `tests/database.cjs`: aplica todas as migrações em PGlite e valida invariantes do banco.
- `tests/services.test.ts`: executa as regras de negócio reais contra PGlite (Drizzle).
- `tests/flows.cjs`: fluxos do frontend com Playwright.

## API

- `GET /api/v1/dashboard`
- `/api/v1/units` e `/api/v1/units/{unit}/...`
- `/api/v1/units/{unit}/people` e `/students`
- `/api/v1/units/{unit}/academic/*`
- `/api/v1/units/{unit}/enrollments`
- `/api/v1/units/{unit}/enrollment-applications`
- `/api/v1/units/{unit}/classes/{class}/diary`
- `/api/v1/units/{unit}/classes/{class}/results`
- `/api/v1/units/{unit}/classes/{class}/meetings`
- `/api/v1/units/{unit}/library/*`, `/stock/*`, `/events`, `/gallery`, `/lesson-plans`
- `/api/v1/auth/*`
- `/api/v1/access/*`

O endpoint de saúde é `GET /health`.

## Observações

- As migrações SQL continuam sendo a única fonte de verdade do esquema.
- `src/db/schema.ts` existe para o `drizzle-kit generate`; o runtime usa SQL tipado.
- O Supabase Advisor ainda aponta tabelas de negócio sem RLS; a API valida sessão e permissões no Worker, e a habilitação de RLS segue como pendência planejada.
- Consulte [correções e decisões pendentes](docs/CORRECOES_RELATORIO_SOCIAL.md).
