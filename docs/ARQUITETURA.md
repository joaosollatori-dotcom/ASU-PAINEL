# Arquitetura do Painel ASU

## Decisões

O sistema é um monólito modular executado em Cloudflare Workers. Essa escolha mantém implantação, transações e operação simples para duas unidades, com arranque em milissegundos e sem servidor dedicado.

- O navegador chama a API Hono em `/api/v1/*`; não acessa tabelas administrativas.
- O Worker usa Cloudflare Hyperdrive para o PostgreSQL do Supabase e transações PostgreSQL.
- Toda entidade de negócio pertence à rede ou a uma unidade.
- Transferências preservam o registro anterior e criam o vínculo de destino.
- Fechamentos acadêmicos são persistidos e bloqueiam alterações posteriores.
- Migrações SQL são a única fonte de verdade do esquema.
- O frontend estático é publicado pelo mesmo Worker via Static Assets.

## Camadas

| Camada | Arquivo | Responsabilidade |
| --- | --- | --- |
| Entrada | `src/index.ts` | CORS, middlewares, rotas, erros e assets |
| Rotas | `src/routes/*` | contrato HTTP e permissões |
| Serviços | `src/services/*` | regras de negócio e SQL |
| Acesso | `src/auth/*` | sessão, perfis, permissões e Supabase |
| Dados | `src/db/*` | Drizzle, `postgres.js` e schema |
| Validação | `src/lib/validation.ts` | schemas Zod |

## Módulos

| Módulo | Responsabilidade |
|---|---|
| `network` | unidades e indicadores consolidados |
| `people` | pessoas, categorias, contatos e duplicidades |
| `academic` | anos, turmas, vagas e disciplinas |
| `enrollments` | matrícula, rematrícula e transferências |
| `enrollment-operations` | portal, fases, inscrições, documentos e links |
| `student-operations` | documentos, exigências e uniformes |
| `grades` | diário, notas, frequência, fechamento e resultados |
| `meetings` | encontros e presença |
| `library` | obras, exemplares e empréstimos |
| `stock` | materiais, saldo e distribuição |
| `events` | agenda da unidade |
| `gallery` | mídias da unidade |
| `lesson-plans` | planejamento pedagógico |
| `intelligence` | indicadores de atenção |

## Regras de implementação

1. Cada função ASU recebe uma regra de negócio, endpoint, tela e teste de aceite rastreável.
2. Operações que alteram mais de uma tabela são transacionais.
3. Consultas sempre delimitam a unidade, exceto indicadores explicitamente consolidados.
4. Integrações externas ficam atrás de adaptadores (`src/auth/supabase.ts`).
5. Auditoria e permissões são transversais, no middleware e nos serviços de acesso.
6. Toda entrada HTTP é validada com Zod antes de chegar ao serviço.
