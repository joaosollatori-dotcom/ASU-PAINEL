# DDD e engenharia de requisitos orientada a valor

Este documento define o padrão de evolução do Painel ASU a partir de 28 de novembro de 2026. Novos módulos e alterações devem combinar Domain-Driven Design (DDD) com requisitos orientados a valor e validação por múltiplos stakeholders.

## Stakeholders

| Grupo | Valor esperado | Decisões que valida |
| --- | --- | --- |
| Direção e mantenedora | Visão consolidada, conformidade e sustentabilidade | Políticas da rede, indicadores, orçamento e prioridades |
| Secretaria | Cadastros íntegros e processos rápidos | Matrícula, rematrícula, documentos, transferências e histórico |
| Coordenação pedagógica | Consistência acadêmica e intervenção antecipada | Turmas, avaliações, frequência, conselho e resultados |
| Professores | Operação simples do diário e materiais | Planos, conteúdos, notas, faltas e atividades |
| Financeiro e contabilidade | Recebíveis, conciliação e rastreabilidade | Contratos, bolsas, cobrança, fiscal e orçamento |
| Alunos e responsáveis | Transparência, autonomia e atendimento | Portais, autorizações, comunicação, documentos e atualização cadastral |
| RH e operação | Pessoas, patrimônio e serviços organizados | Cargos, vínculos, estoque, transporte, alimentação e acesso |
| Administração do sistema | Controle de acesso e continuidade | Perfis, permissões, auditoria, integrações e recuperação |

## Contextos delimitados

1. **Rede e Identidade Escolar**: unidades, pessoas, responsáveis, profissionais, cargos e acesso.
2. **Admissão e Matrículas**: captação, pré-matrícula, matrícula, documentos, vagas, rematrícula e transferências.
3. **Acadêmico**: anos, cursos, etapas, séries, matrizes, turmas, disciplinas e horários.
4. **Ensino e Aprendizagem**: diário, planos, conteúdos, avaliações, notas, frequência e resultados.
5. **Secretaria e Documentos**: boletins, históricos, declarações, requerimentos, contratos e assinaturas.
6. **Financeiro e Fiscal**: preços, bolsas, faturamento, pagamentos, contas, conciliação, fiscal e orçamento.
7. **Comunicação e Atendimento**: chat, comunicados, calendário, enquetes, ocorrências e atendimento.
8. **Recursos Escolares**: patrimônio, estoque, compras, transporte, alimentação e acesso físico.
9. **Inteligência e Integrações**: indicadores, relatórios, portais, integrações, automações e IA.

Cada contexto deve possuir vocabulário próprio, regras de negócio explícitas e fronteiras de dados. Integrações entre contextos devem ocorrer por contratos de aplicação, sem acesso improvisado às tabelas internas de outro contexto.

## Fluxo de requisito orientado a valor

Todo item ASU deve ser refinado antes da implementação com:

- problema e resultado de negócio esperado;
- stakeholders beneficiados, operadores e aprovadores;
- regra de negócio e exceções;
- dados pessoais e documentos envolvidos;
- critérios de aceite observáveis;
- indicador de valor e risco operacional;
- dependências com outros contextos;
- trilha de auditoria necessária.

O incremento só é considerado concluído quando banco, API, interface, teste, documentação e evidência de funcionamento cobrem os mesmos critérios de aceite.

## Agregados iniciais de Admissão e Matrículas

- **Candidato**: inscrição, origem, dados declarados, análise e decisão.
- **Aluno**: identidade, ficha cadastral, saúde, endereço e responsáveis.
- **Matrícula**: ano, turma, origem, situação, requisitos financeiros/documentais e histórico.
- **Documento do aluno**: tipo, versão, arquivo, entrega, validação e devolução.
- **Processo de rematrícula**: convite, validade, aceite, turma de destino e vínculo anterior.
- **Solicitação de uniforme**: item, tamanho, quantidade, entrega, devolução e condição.

A matrícula é a raiz responsável por enturmação, mudança de situação, rematrícula e transferências. Alterações críticas geram eventos de domínio persistidos para auditoria.

## Requisitos mobile por perfil

O celular é a superfície primária do NOW. Cada perfil vê, em telas pequenas, apenas o que usa no dia a dia; o desktop mantém a superfície completa. A fonte de verdade é o objeto `mobileRoutes` em `public/app.js`, protegido por testes de regressão em `tests/flows.cjs`.

| Perfil | Módulos no celular |
| --- | --- |
| TEACHER | Visão geral, planejamento de aulas, diário de classe, diário realizado |
| STUDENT e GUARDIAN | Visão geral (portal), eventos, galeria |
| SECRETARY | Visão geral, participantes, pessoas, pré-matrículas, matrículas, documentos, histórico |
| UNIT_DIRECTOR e PEDAGOGICAL | Visão geral com pontos de atenção, revisão de planejamentos, resultados, eventos |
| STOCK e LIBRARIAN | Visão geral, almoxarifado, uniformes |
| NETWORK_ADMIN | Apenas visão geral; administração e gestão acadêmica ficam desktop-only |

Regras complementares: a rota `perfil` está disponível a qualquer perfil em qualquer superfície; rota fora da matriz redireciona para a visão geral com aviso; perfil ausente da matriz cai no comportamento padrão por permissões; os perfis FINANCE, HR e READ_ONLY não existem no produto (projeto social com trabalho voluntário, sem vínculo CLT).

## Priorização

Os próximos incrementos serão ordenados por valor, risco e dependência, não pela numeração do catálogo. A ordem padrão favorece: continuidade da operação escolar, obrigações legais, integridade dos dados, redução de trabalho manual e, por último, conveniência e refinamento visual.
