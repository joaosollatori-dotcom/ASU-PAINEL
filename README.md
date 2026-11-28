# Painel ASU

Sistema escolar em Java 21 para **ASU - Mutuns** e **ASU - R. de Palha**, com interface desktop em HTML e CSS e banco PostgreSQL no Supabase.

## Tecnologia

- Java 21 com servidor HTTP nativo
- JDBC PostgreSQL
- Maven para compilação e empacotamento
- Supabase PostgreSQL no esquema privado `asu`
- HTML e CSS gerados pelo servidor

## Executar

Copie no Supabase a URI do **Session pooler** e configure-a como variável secreta `DATABASE_URL`. A URI deve manter `sslmode=require` ou uma configuração mais restritiva.

```sh
mvn clean package
export DATABASE_URL='postgresql://usuario:senha@host:porta/postgres?sslmode=require'
java -jar target/painel-asu-1.0.0.jar --init-db
java -jar target/painel-asu-1.0.0.jar
```

O servidor usa a porta informada em `PORT`, com `8080` como padrão. Também é possível informar `--port 8081`.

## Executar com Docker

```sh
docker build -t painel-asu .
docker run --rm -p 8080:8080 -e DATABASE_URL painel-asu
```

As migrações já foram aplicadas ao projeto Supabase usado neste desenvolvimento. Em um banco novo, execute uma vez o comando com `--init-db`.

## Funções disponíveis

- Cadastro e alternância entre as duas unidades.
- Alunos, responsáveis, professores, funcionários, fornecedores, cargos, setores e vínculos profissionais.
- Anos letivos, turmas, vagas, disciplinas e professores por disciplina.
- Matrículas e exportação CSV.
- Diário de classe, notas, frequência, fechamento de etapas, cálculo de resultados e boletim imprimível.
- Obras, exemplares por tombo, empréstimos, devoluções e pendências da biblioteca.
- Materiais, entradas, saídas, saldo e histórico do almoxarifado.

## Estrutura

- `src/main/java/br/com/asu/PainelAsu.java` contém o servidor e os fluxos da aplicação.
- `style.css` contém o frontend branco, azul-claro e azul-marinho.
- `supabase/migrations` contém o esquema PostgreSQL versionado.
- `Dockerfile` prepara uma imagem pronta para hospedagem Java.

## GitHub Pages

GitHub Pages publica somente conteúdo estático. Ele não executa Java e, por isso, não hospeda o painel funcional. O repositório pode continuar no GitHub, enquanto a aplicação deve ser publicada em um serviço que execute o `Dockerfile` ou o arquivo JAR e permita configurar `DATABASE_URL`.
