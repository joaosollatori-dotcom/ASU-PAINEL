# Arquitetura do Painel ASU

## Decisões

O sistema é um monólito modular. Essa escolha mantém implantação, transações e operação simples para duas unidades, sem impedir que módulos com carga própria sejam separados no futuro.

- O navegador chama a API Java; não acessa diretamente tabelas administrativas.
- O Java usa o Session Pooler do Supabase e transações PostgreSQL.
- Toda entidade de negócio pertence à rede ou a uma unidade.
- Transferências preservam o registro anterior e criam o vínculo de destino.
- Fechamentos acadêmicos são persistidos e bloqueiam alterações posteriores.
- Migrações SQL são a única fonte de verdade do esquema.

## Módulos

| Pacote | Responsabilidade | Códigos do catálogo iniciados |
|---|---|---|
| `network` | unidades e indicadores consolidados | ASU-001 a ASU-009 |
| `people` | pessoas, categorias, contatos e duplicidades | ASU-010 a ASU-022 |
| `academic` | anos, turmas, vagas e disciplinas | ASU-044 a ASU-064 |
| `enrollment` | matrícula, rematrícula e transferências | ASU-023 a ASU-043 |
| `grades` | diário, notas, frequência, fechamento e resultados | ASU-097 a ASU-118 |

## Regras de implementação

1. Cada função ASU recebe uma regra de negócio, endpoint, tela e teste de aceite rastreável.
2. Operações que alteram mais de uma tabela são transacionais.
3. Consultas sempre delimitam a unidade, exceto indicadores explicitamente consolidados.
4. Integrações externas ficam atrás de adaptadores e não são chamadas diretamente por controllers.
5. Auditoria e permissões serão transversais e não duplicadas em cada módulo.

## Próxima expansão de domínio

1. Usuários, perfis, permissões por unidade e auditoria.
2. Responsáveis, ficha de saúde e portais.
3. Currículo completo, horários, planos de aula e materiais.
4. Avaliações, banco de questões e documentos acadêmicos.
5. Contratos, financeiro, fiscal e contabilidade.
6. Comunicação, ocorrências, RH, biblioteca, patrimônio, transporte e alimentação.
