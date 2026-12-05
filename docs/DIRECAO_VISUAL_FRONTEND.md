# Direção visual do frontend

## Identidade visual atual

O Now usa uma interface clara e calma, adequada à gestão de projetos sociais e ao acompanhamento de participantes. O sistema já combina superfícies em tons de areia, texto escuro, azul para ações e a tipografia nativa de cada sistema operacional. As telas novas devem ampliar essa linguagem em vez de introduzir uma identidade paralela.

## Tokens de cor

| Uso | Token | Claro |
| --- | --- | --- |
| Fundo geral | `--bg` | `#f1ebdf` |
| Superfície principal | `--surface` | `#faf6ed` |
| Superfície secundária | `--surface-secondary` | `#f5eee1` |
| Superfície de apoio | `--surface-tertiary` | `#ebe2d2` |
| Texto principal | `--text` | `#29261f` |
| Texto secundário | `--text-secondary` | `#625c51` |
| Ação e foco | `--accent` | `#0b5cab` |

Usar os tokens CSS do tema, sem repetir valores hexadecimais nos componentes. A aparência escura já é definida no tema; componentes devem continuar usando tokens para acompanhá-la. Verde, laranja e vermelho ficam reservados aos estados semânticos existentes.

## Tipografia e hierarquia

- Usar `--font-sans`, com a fonte nativa da plataforma.
- Manter títulos em frase normal, com peso e tamanho que expressem sua hierarquia; evitar rótulos decorativos em caixa alta.
- Usar `--text-secondary` para contexto e metadados. Manter texto de leitura confortável e alinhado à esquerda.
- Preferir nomes claros de ações, com o mesmo termo no botão, confirmação e retorno do sistema.

## Layout e materiais

- Usar o espaço da página para mostrar relações entre dados, em vez de transformar cada grupo em um cartão idêntico.
- Reservar cartões para destinos ou conjuntos que possam ser abertos separadamente. Dentro de um formulário, agrupar os campos por assunto com títulos e divisores.
- Usar bordas discretas, superfícies de apoio e os raios já definidos em `--radius-*`; sombras leves indicam elevação real, como a topbar flutuante e os painéis.
- Alinhar títulos e ações de página no mesmo eixo horizontal. Ações em cabeçalhos, tabelas e cartões usam ícones, `aria-label` e `title`.
- Manter a topbar e a sidebar flutuantes como parte da estrutura global. O conteúdo continua alinhado à esquerda e usa o espaço disponível sem centralização decorativa.
- Aplicar o acento azul em pontos funcionais e limitados, como foco, ação principal e identificação de uma área ativa.

## Componentes e acessibilidade

- Preservar foco visível, contraste, navegação por teclado e rótulos acessíveis para ações por ícone.
- Usar controles com os alvos e alturas definidos pelos tokens globais.
- Em todos os modais, cada campo de informação preenche toda a largura da coluna que ocupa. As colunas se ajustam à quantidade de campos e ao espaço disponível, podendo acomodar um, dois, três ou mais campos por linha; em telas estreitas, os campos passam a uma coluna. Manter os controles dentro das margens e do padding do modal, sem rolagem horizontal.
- Respeitar `prefers-reduced-motion`; transições só devem explicar uma mudança causada pela interação.
- Situações em tabelas permanecem texto simples, sem pílulas, fundos ou indicadores decorativos.
- Campos obrigatórios usam apenas `*`, e mensagens de validação seguem o padrão global do formulário.

## Ficha e edição de participante

- A ficha começa com nome e nascimento no título, com ações contextuais alinhadas ao título.
- Separar dados de apoio, vida escolar, responsáveis e dados cadastrais. Não repetir ações que já têm módulo próprio.
- Pré-matrículas, documentos e uniformes podem ser apresentados como cards de acesso, com contagem e descrição curta.
- Vincular ou revisar responsáveis abre um modal a partir de uma ação do cabeçalho; não ocupa um cartão fixo na ficha.
- Na edição, exibir as informações por grupos reconhecíveis: identificação, endereço, saúde e emergência e responsáveis. Campos complementares continuam visíveis em telas grandes, sem uma introdução genérica sobre campos obrigatórios.
- A ação de salvar permanece explícita no formulário; o cabeçalho pode oferecer um atalho icon-only com `aria-label` e `title`.

## Visão geral e pontos de atenção

- Em desktop, distribuir os indicadores principais em uma linha de quatro colunas e manter “Pontos de atenção” como uma área própria, com cards clicáveis e descrições curtas.
- Cada card de atenção abre o relatório dos registros que compõem aquele alerta. A preparação de impressão já começa em A4 paisagem, com a tabela do relatório e seus metadados.
- Os cards mantêm cor e hierarquia semânticas existentes, texto de situação simples e foco visível. A composição específica para telas menores será definida em uma etapa posterior.

## Escopo responsivo

O foco inicial da reformulação é desktop, a partir de 1100 px quando a composição precisar de colunas amplas. A estrutura deve continuar legível em telas estreitas, mas a reorganização visual específica para tablet e celular será feita em uma etapa própria.
