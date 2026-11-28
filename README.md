# Painel ASU

Primeira versão para ASU - Mutuns e ASU - R. de Palha. Interface desktop em HTML e CSS, servidor em Python 3.10+ e banco PostgreSQL no Supabase.

## Executar com Supabase

1. No projeto Supabase, abra **Connect** e escolha **Session pooler**. A conexão direta também funciona quando a rede alcança o host do banco. Use a senha do banco e mantenha `sslmode=require` ou um modo mais restritivo na URI.
2. Configure a URI de conexão como `DATABASE_URL` no ambiente do servidor. No Bash, `read -rs DATABASE_URL && export DATABASE_URL` permite informar a URI sem gravá-la no histórico. Trate a URI como um segredo.
3. Instale a dependência, aplique as migrações e inicie o painel.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
python3 app.py --init-db
python3 app.py
```

Abra http://127.0.0.1:8000. Use `--port 8001` para mudar a porta.

A migração cria o esquema `asu` e cadastra as duas unidades, os setores e os cargos iniciais. Mantenha o esquema fora da lista de esquemas expostos pela Data API do Supabase. A aplicação acessa o PostgreSQL pelo servidor. Os cargos descrevem a estrutura organizacional. A interface ainda roda localmente e usa dados fictícios nesta fase, pois ainda não há login nem permissões por usuário.

## Operação acadêmica

1. Selecione a unidade no cabeçalho e cadastre alunos, responsáveis e professores em **Pessoas**. Vincule responsáveis aos alunos e profissionais aos cargos.
2. Cadastre o ano letivo com a quantidade de etapas e os mínimos de média e presença. Depois cadastre turmas, vagas e disciplinas.
3. Em **Matrículas**, enturme o aluno. A rematrícula cria um registro em outro ano. A transferência entre unidades preserva a matrícula original no histórico e cria uma nova na unidade de destino.
4. No **Diário de classe**, registre nota, aulas e faltas por aluno, disciplina e etapa. O fechamento valida todos os lançamentos esperados e bloqueia correções naquela etapa.
5. Em **Resultados**, consulte a turma, filtre por disciplina ou abra o boletim individual para imprimir ou salvar como PDF pelo navegador.

A média é aritmética, com o mesmo peso para cada etapa. A frequência é calculada pelo total de aulas e faltas de cada disciplina. Após o fechamento de todas as etapas, o aluno precisa atingir ambos os mínimos em todas as disciplinas para ser aprovado. Transferências de turma com lançamentos e novas enturmações em turmas com etapa fechada ainda exigem um fluxo próprio.

## Biblioteca e almoxarifado

- Em **Obras**, registre título, autor, editora, mídia, idioma, coleção, assunto e links. Pesquise pelo título, autor ou assunto.
- Em **Exemplares**, associe cada tombo a uma obra da unidade. Em **Empréstimos**, informe o tombo, escolha o aluno e defina o prazo. O histórico permite consultar os atrasos e registrar a devolução.
- Em **Materiais**, cadastre o código e a unidade de medida. Em **Almoxarifado**, registre entradas e saídas, consulte o saldo e filtre o histórico. Uma saída acima do saldo é recusada.

Aplique as migrações com `python3 app.py --init-db` ao atualizar uma instalação. Os novos dados ficam separados por unidade.

### Cobertura desta etapa

| Área | Itens do catálogo | Fluxo entregue |
| --- | --- | --- |
| Biblioteca | ASU-251, ASU-253, ASU-262 a ASU-266, ASU-269, ASU-274, ASU-276 | Obras e exemplares, exclusão de obra sem exemplares, pesquisa, acesso por link ao conteúdo digital, empréstimo por tombo, devolução e consulta de pendências. |
| Almoxarifado | ASU-278 a ASU-281 | Cadastro de materiais de consumo, entradas, saídas, saldo e histórico. |

## Próximos módulos

Os códigos ASU do catálogo são a referência de escopo. A lista recebida contém códigos repetidos e saltos de numeração. Nesta etapa, o núcleo acadêmico foi ampliado com circulação básica de biblioteca e controle de materiais de consumo. Cadastros independentes de autores e editoras, reservas e relatórios da biblioteca ainda fazem parte da expansão. Pré-matrícula, secretaria avançada, portais, financeiro, compras, patrimônio, comunicação, acesso físico e integrações também continuam pendentes.
