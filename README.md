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

## Controle de acesso

A autenticação usa o Supabase Auth (e-mail, senha e confirmação por link mágico ou código de verificação enviado por e-mail). O backend valida a sessão e aplica perfis e permissões por unidade. Aplique a migração `supabase/migrations/20261129130000_access_control.sql` antes de ativar.

Variáveis de ambiente do backend:

```sh
export SUPABASE_URL='https://SEU-PROJETO.supabase.co'
export SUPABASE_ANON_KEY='...'
export SUPABASE_SERVICE_ROLE_KEY='...' # apenas no backend; usado para convites
export AUTH_ENABLED='true'
export AUTH_COOKIE_SECURE='true'        # obrigatório no Render/HTTPS
export AUTH_COOKIE_SAME_SITE='None'     # use None se o frontend estiver em outro domínio
export AUTH_EMAIL_VERIFICATION_ENABLED='true' # false = login temporário só com senha
export AUTH_OTP_EXPIRY_MINUTES='60'      # mantenha igual ao Email OTP Expiration do Supabase
export AUTH_SESSION_HOURS='24'           # mantém o login por 24h após a confirmação
```

O padrão é `AUTH_ENABLED=false` para não bloquear o painel durante a implantação. Ative com `AUTH_ENABLED=true` somente depois de aplicar a migração, criar o primeiro administrador e configurar as chaves.

Por padrão, o login exige o link/código por e-mail. Se o SMTP ainda não estiver configurado, defina `AUTH_EMAIL_VERIFICATION_ENABLED=false` para liberar temporariamente o login só com senha. Reative assim que o SMTP estiver funcionando.

Para criar o primeiro administrador da rede:

1. Crie o usuário em **Authentication > Users** no Supabase (e-mail e senha).
2. Copie o UUID do usuário e execute no SQL Editor:

```sql
SET search_path TO asu;

INSERT INTO app_users(user_id, display_name, status)
VALUES ('UUID_DO_USUARIO_AUTH', 'Administrador da rede', 'ACTIVE')
RETURNING id;

INSERT INTO user_access(user_id, app_user, profile, unit, active, status)
SELECT 'UUID_DO_USUARIO_AUTH', <ID_RETORNADO_ACIMA>, id, 1, true, 'ACTIVE'
FROM access_profiles WHERE code = 'NETWORK_ADMIN';
```

O template padrão **Magic Link** do Supabase já funciona: o usuário clica no link e entra. Se quiser oferecer também o código numérico, edite o template **Magic Link** e inclua `{{ .Token }}` como texto. O campo do painel aceita códigos de 6 a 10 dígitos, conforme a configuração de tamanho do OTP no Supabase. O desafio de login fica salvo no navegador pelo mesmo prazo de `AUTH_OTP_EXPIRY_MINUTES`, permitindo sair para abrir o e-mail e voltar sem perder a tela de confirmação.

Depois da confirmação, o login é renovado automaticamente por `AUTH_SESSION_HOURS` (padrão: 24 horas). Para isso funcionar por 24h, o **Refresh Token Expiration** do Supabase também precisa ser de pelo menos 24h.

Depois do login, o administrador pode convidar diretores, secretaria, educadores e responsáveis em **Acessos > Usuários**. O convite gera o vínculo e o e-mail de primeiro acesso. Se `SUPABASE_SERVICE_ROLE_KEY` não estiver configurada, o convite fica registrado e o código pode ser entregue manualmente; nesse caso, crie a conta em **Authentication > Users** com o mesmo e-mail.

Sem `AUTH_ENABLED=true`, o painel usa um contexto de desenvolvimento e não deve ser usado em produção.

## Pré-matrícula e histórico

Na ficha do aluno, o botão **Pré-matrícula [ano]** cria uma inscrição de rematrícula vinculada ao cadastro existente para o ano seguinte. A inscrição aparece em **Inscrições > Pré-matrículas** e pode ser deferida e convertida em matrícula. O histórico de matrículas fica preservado por ano na ficha e em **Inscrições > Histórico da unidade**, onde também é possível encerrar o ano letivo e lançar participantes que já frequentaram o ano.

A migração `20261129120000_pre_enrollment_and_history.sql` adiciona o vínculo da inscrição com o aluno existente e impede pré-matrículas duplicadas para o mesmo ano. A `20261129140000_student_pre_enrollment.sql` é idempotente e mantém compatibilidade com bancos que já tinham o vínculo. O `20261129130000_access_control.sql` já concede `academic.read` à secretaria e à leitura; o `20261129150000_secretary_academic_read.sql` mantém a compatibilidade.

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
- `POST /api/v1/units/{unit}/students/{student}/pre-enrollment`: registra a pré-matrícula do aluno para o ano seguinte.
- `/api/v1/units/{unit}/classes/{class}/diary`: notas, aulas, faltas e bloqueio por fechamento.
- `/api/v1/units/{unit}/classes/{class}/results`: médias, frequência e resultado.
- `/api/v1/auth/*`: login, verificação por código, reenvio, atualização de sessão, seleção de unidade, saída e solicitação pública de acesso.
- `/api/v1/access/*`: usuários, vínculos por unidade, convites, solicitações de acesso, perfis, permissões e auditoria.

## Supabase

As migrações versionadas ficam em `supabase/migrations` e devem ser aplicadas no projeto Supabase antes do deploy. A migração de controle de acesso cria as tabelas de usuários, vínculos, convites, solicitações e perfis, e revoga o acesso direto de `anon` e `authenticated` a elas.

O esquema atual ainda contém tabelas de negócio antigas sem RLS e o Supabase Advisor classificou isso como crítico. Como habilitar RLS sem políticas bloquearia a aplicação, a API Java valida a sessão e as permissões no backend; a habilitação de RLS nas tabelas de negócio continua como pendência planejada.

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
