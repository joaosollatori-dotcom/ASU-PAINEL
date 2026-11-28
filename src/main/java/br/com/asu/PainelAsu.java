package br.com.asu;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;

public final class PainelAsu {
    private static final long WRITE_LOCK = 287014315L;
    private static final List<String> ENROLLMENT_STATUS = List.of("Ativa", "Cancelada", "Transferida", "Evadida");
    private static final Set<String> GLOBAL = Set.of("units", "roles", "sectors");
    private static final Map<String, String> NAV = new LinkedHashMap<>();
    private static final Map<String, List<String>> NAV_GROUPS = new LinkedHashMap<>();
    private static final Map<String, Catalog> CATALOGS = new LinkedHashMap<>();
    private static String databaseUrl;

    record Field(String name, String label, String kind, List<String> values) {
        Field(String name, String label, String kind) { this(name, label, kind, List.of()); }
        Field(String name, String label, List<String> values) { this(name, label, "choice", values); }
    }

    record Catalog(String table, List<Field> fields) {}
    record Option(Object id, String label) {}
    record SubjectResult(String name, Map<Integer, Map<String, Object>> periods,
                         Double mean, Double attendance, String status) {}

    static {
        NAV.put("inicio", "Visão geral");
        NAV.put("unidades", "Unidades");
        NAV.put("pessoas", "Pessoas");
        NAV.put("vinculos", "Responsáveis");
        NAV.put("cargos", "Cargos e setores");
        NAV.put("equipe", "Equipe");
        NAV.put("anos", "Anos letivos");
        NAV.put("turmas", "Turmas e vagas");
        NAV.put("disciplinas", "Disciplinas");
        NAV.put("matriculas", "Matrículas");
        NAV.put("diario", "Diário de classe");
        NAV.put("resultados", "Resultados");
        NAV.put("acervo", "Obras");
        NAV.put("exemplares", "Exemplares");
        NAV.put("emprestimos", "Empréstimos");
        NAV.put("materiais", "Materiais");
        NAV.put("almoxarifado", "Almoxarifado");

        NAV_GROUPS.put("Gestão escolar", List.of("inicio", "unidades", "pessoas", "vinculos", "cargos", "equipe"));
        NAV_GROUPS.put("Acadêmico", List.of("anos", "turmas", "disciplinas", "matriculas", "diario", "resultados"));
        NAV_GROUPS.put("Operações", List.of("acervo", "exemplares", "emprestimos", "materiais", "almoxarifado"));

        CATALOGS.put("unidades", catalog("units",
                field("name", "Nome", "text"), field("address", "Endereço", "optional"), field("logo", "URL da logomarca", "optional")));
        CATALOGS.put("pessoas", catalog("people",
                choice("category", "Categoria", "Aluno", "Responsável", "Professor", "Funcionário", "Fornecedor"),
                field("name", "Nome", "text"), field("email", "E-mail", "optional"), field("phone", "Celular", "optional"),
                field("birth", "Nascimento", "date"), field("education", "Formação", "optional"),
                field("contract", "Regime de contratação", "optional")));
        CATALOGS.put("vinculos", catalog("guardians",
                field("student", "Aluno", "@students"), field("guardian", "Responsável", "@guardian_people"),
                field("relationship", "Parentesco ou vínculo", "text")));
        CATALOGS.put("cargos", catalog("roles",
                field("name", "Cargo", "text"), field("sector", "Setor", "@sectors"),
                field("parent", "Reporta a", "?roles"), choice("scope", "Abrangência", "Unidade", "Rede")));
        CATALOGS.put("equipe", catalog("assignments",
                field("person", "Profissional", "@staff"), field("role", "Cargo", "@roles"),
                field("job", "Função profissional", "optional")));
        CATALOGS.put("anos", catalog("years",
                field("name", "Ano letivo", "text"), field("periods", "Etapas avaliativas", "number"),
                field("min_grade", "Média mínima (0–10)", "decimal"), field("min_attendance", "Frequência mínima (%)", "decimal")));
        CATALOGS.put("turmas", catalog("classes",
                field("name", "Turma", "text"), field("year", "Ano letivo", "@years"), field("course", "Curso", "text"),
                field("stage", "Etapa de ensino", "text"), field("grade", "Série", "text"),
                field("shift", "Turno", "text"), field("capacity", "Capacidade", "number")));
        CATALOGS.put("disciplinas", catalog("subjects",
                field("name", "Disciplina", "text"), field("class", "Turma", "@classes"),
                field("teacher", "Professor", "?teachers")));
        CATALOGS.put("acervo", catalog("books",
                field("name", "Título", "text"), field("author", "Autor", "text"),
                field("publisher", "Editora", "optional"), field("media", "Mídia", "optional"),
                field("language", "Idioma", "optional"), field("collection", "Coleção", "optional"),
                field("subject", "Assunto ou gênero", "optional"), field("digital_url", "Link digital", "optional"),
                field("video_url", "Link de vídeo", "optional")));
        CATALOGS.put("exemplares", catalog("book_copies",
                field("name", "Número de tombo", "text"), field("book", "Obra", "@books")));
        CATALOGS.put("materiais", catalog("stock_items",
                field("name", "Material", "text"), field("code", "Código", "text"),
                field("measure", "Unidade de medida", "text")));
    }

    private PainelAsu() {}

    public static void main(String[] args) throws Exception {
        databaseUrl = System.getenv("DATABASE_URL");
        if (databaseUrl == null || databaseUrl.isBlank()) {
            throw new IllegalStateException("Defina DATABASE_URL com a conexão PostgreSQL do Supabase.");
        }
        if (List.of(args).contains("--init-db")) {
            try (Connection db = connect()) {
                applyMigrations(db);
            }
            System.out.println("Migrações do Painel ASU aplicadas.");
            return;
        }
        int port = integerArgument(args, "--port", Integer.parseInt(System.getenv().getOrDefault("PORT", "8080")));
        try (Connection db = connect()) {
            queryOne(db, "SELECT id FROM units LIMIT 1");
        }
        HttpServer server = HttpServer.create(new InetSocketAddress("0.0.0.0", port), 0);
        server.createContext("/", PainelAsu::handle);
        server.setExecutor(null);
        server.start();
        System.out.printf("Painel ASU em http://0.0.0.0:%d%n", port);
    }

    private static int integerArgument(String[] args, String name, int defaultValue) {
        for (int index = 0; index < args.length - 1; index++) {
            if (name.equals(args[index])) return Integer.parseInt(args[index + 1]);
        }
        return defaultValue;
    }

    private static Connection connect() throws SQLException {
        Connection db;
        if (databaseUrl.startsWith("jdbc:postgresql:")) {
            db = DriverManager.getConnection(databaseUrl);
        } else {
            URI uri = URI.create(databaseUrl);
            if (!Set.of("postgres", "postgresql").contains(uri.getScheme()) || uri.getHost() == null) {
                throw new SQLException("DATABASE_URL não é uma conexão PostgreSQL válida.");
            }
            String host = uri.getHost().contains(":") ? "[" + uri.getHost() + "]" : uri.getHost();
            String jdbc = "jdbc:postgresql://" + host + (uri.getPort() > 0 ? ":" + uri.getPort() : "") + uri.getRawPath();
            if (uri.getRawQuery() != null) jdbc += "?" + uri.getRawQuery();
            Properties properties = new Properties();
            if (uri.getRawUserInfo() != null) {
                String[] credentials = uri.getRawUserInfo().split(":", 2);
                properties.setProperty("user", decodeUriComponent(credentials[0]));
                if (credentials.length == 2) properties.setProperty("password", decodeUriComponent(credentials[1]));
            }
            db = DriverManager.getConnection(jdbc, properties);
        }
        try (Statement statement = db.createStatement()) {
            statement.execute("SET search_path TO asu");
        }
        return db;
    }

    private static void handle(HttpExchange exchange) throws IOException {
        try {
            URI uri = exchange.getRequestURI();
            if ("/style.css".equals(uri.getPath()) && "GET".equals(exchange.getRequestMethod())) {
                byte[] css = resource("/style.css").getBytes(StandardCharsets.UTF_8);
                send(exchange, 200, "text/css; charset=utf-8", css, null);
                return;
            }
            if (!"/".equals(uri.getPath())) {
                sendText(exchange, 404, "text/plain; charset=utf-8", "Página não encontrada.");
                return;
            }
            Map<String, String> params = parameters(uri.getRawQuery());
            String page = params.getOrDefault("page", "inicio");
            if (!NAV.containsKey(page)) {
                sendText(exchange, 404, "text/plain; charset=utf-8", "Página não encontrada.");
                return;
            }
            int unit = integer(params.getOrDefault("unit", "1"), "Unidade indisponível.");
            try (Connection db = connect()) {
                if (queryOne(db, "SELECT id FROM units WHERE id=?", unit) == null) {
                    sendText(exchange, 404, "text/plain; charset=utf-8", "Unidade indisponível.");
                    return;
                }
                Panel panel = new Panel(db, unit);
                if ("POST".equals(exchange.getRequestMethod())) {
                    Map<String, String> data = parameters(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                    db.setAutoCommit(false);
                    try {
                        queryOne(db, "SELECT pg_advisory_xact_lock(?)", WRITE_LOCK);
                        if (CATALOGS.containsKey(page)) panel.saveCatalog(page, data);
                        else if ("matriculas".equals(page)) panel.saveEnrollment(data);
                        else if ("diario".equals(page)) panel.saveDiary(data);
                        else if ("emprestimos".equals(page)) panel.saveLoan(data);
                        else if ("almoxarifado".equals(page)) panel.saveStock(data);
                        else throw new IllegalArgumentException("Operação indisponível.");
                        db.commit();
                    } catch (Exception error) {
                        db.rollback();
                        throw error;
                    }
                    String location = panel.url(page, Map.of("saved", "1"));
                    if ("diario".equals(page) && data.containsKey("class")) {
                        location = panel.url(page, Map.of("saved", "1", "class", data.get("class")));
                    }
                    exchange.getResponseHeaders().set("Location", location);
                    exchange.sendResponseHeaders(303, -1);
                    return;
                }
                if ("matriculas".equals(page) && "csv".equals(params.get("export"))) {
                    byte[] csv = panel.enrollmentsCsv().getBytes(StandardCharsets.UTF_8);
                    send(exchange, 200, "text/csv; charset=utf-8", csv, "matriculas-asu.csv");
                    return;
                }
                String content = panel.view(page, params);
                String html = panel.render(page, content, params.containsKey("saved") ? "Operação concluída." : "", false);
                sendText(exchange, 200, "text/html; charset=utf-8", html);
            }
        } catch (IllegalArgumentException | SQLException error) {
            String message = error instanceof SQLException
                    ? "Registro duplicado ou campos fora dos limites permitidos."
                    : error.getMessage();
            Map<String, String> params = parameters(exchange.getRequestURI().getRawQuery());
            String page = params.getOrDefault("page", "inicio");
            int unit = safeInteger(params.get("unit"), 1);
            try (Connection db = connect()) {
                Panel panel = new Panel(db, unit);
                sendText(exchange, 400, "text/html; charset=utf-8",
                        panel.render(page, "<p>Revise os dados informados.</p>", message, true));
            } catch (Exception secondary) {
                sendText(exchange, 400, "text/plain; charset=utf-8", message);
            }
        } catch (Exception error) {
            error.printStackTrace();
            sendText(exchange, 500, "text/plain; charset=utf-8", "Falha interna no Painel ASU.");
        }
    }

    static final class Panel {
        private final Connection db;
        private final int unit;

        Panel(Connection db, int unit) { this.db = db; this.unit = unit; }

        String view(String page, Map<String, String> params) throws SQLException {
            if (CATALOGS.containsKey(page)) return catalogView(page, params);
            return switch (page) {
                case "inicio" -> dashboard();
                case "matriculas" -> enrollmentView(params);
                case "diario" -> diaryView(params);
                case "resultados" -> resultsView(params);
                case "emprestimos" -> loansView(params);
                case "almoxarifado" -> stockView(params);
                default -> throw new IllegalArgumentException("Página indisponível.");
            };
        }

        List<Map<String, Object>> records(String source) throws SQLException {
            if (Set.of("students", "guardian_people", "teachers", "staff").contains(source)) {
                String category = Map.of("students", "Aluno", "guardian_people", "Responsável", "teachers", "Professor")
                        .get(source);
                if (category != null) return query(db, "SELECT * FROM people WHERE unit=? AND category=? ORDER BY name", unit, category);
                return query(db, "SELECT * FROM people WHERE unit=? AND category IN ('Professor','Funcionário') ORDER BY name", unit);
            }
            if (GLOBAL.contains(source)) return query(db, "SELECT * FROM " + source + " ORDER BY name");
            String order = Set.of("assignments", "guardians").contains(source) ? "id" : "name";
            return query(db, "SELECT * FROM " + source + " WHERE unit=? ORDER BY " + order, unit);
        }

        List<Option> options(String source) throws SQLException {
            if ("classes".equals(source)) {
                return query(db, "SELECT c.id,c.name,y.name AS year_name FROM classes c JOIN years y ON y.id=c.year " +
                                "WHERE c.unit=? ORDER BY y.name DESC,c.name", unit).stream()
                        .map(row -> new Option(row.get("id"), row.get("name") + " — " + row.get("year_name"))).toList();
            }
            return records(source).stream().map(row -> new Option(row.get("id"), string(row.get("name")))).toList();
        }

        String url(String page) { return url(page, Map.of()); }

        String url(String page, Map<String, String> extra) {
            Map<String, String> values = new LinkedHashMap<>();
            values.put("unit", String.valueOf(unit));
            values.put("page", page);
            values.putAll(extra);
            return "/?" + formEncode(values);
        }

        String link(String page, String label) { return link(page, label, Map.of()); }

        String link(String page, String label, Map<String, String> extra) {
            return "<a href=\"" + esc(url(page, extra)) + "\">" + esc(label) + "</a>";
        }

        String field(Field field, Object value) throws SQLException {
            String kind = field.kind();
            if (kind.startsWith("@") || kind.startsWith("?")) {
                return select(field.name(), field.label(), options(kind.substring(1)), value, kind.startsWith("@"));
            }
            if ("choice".equals(kind)) {
                return select(field.name(), field.label(), field.values().stream().map(v -> new Option(v, v)).toList(), value, true);
            }
            String type = switch (kind) {
                case "number", "decimal" -> "number";
                case "date" -> "date";
                default -> "text";
            };
            String step = "decimal".equals(kind) ? " step=\"any\"" : "";
            String required = Set.of("optional", "date").contains(kind) ? "" : " required";
            return "<label>" + esc(field.label()) + "<input name=\"" + esc(field.name()) + "\" type=\"" + type +
                    "\" value=\"" + esc(value) + "\"" + step + required + "></label>";
        }

        String select(String name, String label, List<Option> options, Object value, boolean required) {
            StringBuilder html = new StringBuilder("<label>").append(esc(label)).append("<select name=\"")
                    .append(esc(name)).append("\"").append(required ? " required" : "").append("><option value=\"\">Selecione</option>");
            for (Option option : options) {
                html.append("<option value=\"").append(esc(option.id())).append("\"");
                if (Objects.equals(string(option.id()), string(value))) html.append(" selected");
                html.append(">").append(esc(option.label())).append("</option>");
            }
            return html.append("</select></label>").toString();
        }

        String form(String page, String fields, String action, String label, Map<String, String> hidden) {
            StringBuilder html = new StringBuilder("<form class=\"panel\" method=\"post\" action=\"")
                    .append(esc(url(page))).append("\"><input type=\"hidden\" name=\"action\" value=\"")
                    .append(esc(action)).append("\">");
            hidden.forEach((key, value) -> html.append("<input type=\"hidden\" name=\"").append(esc(key))
                    .append("\" value=\"").append(esc(value)).append("\">"));
            return html.append(fields).append("<button>").append(esc(label)).append("</button></form>").toString();
        }

        Map<String, Object> row(String table, Object id) throws SQLException {
            Map<String, Object> row = GLOBAL.contains(table)
                    ? queryOne(db, "SELECT * FROM " + table + " WHERE id=?", id)
                    : queryOne(db, "SELECT * FROM " + table + " WHERE id=? AND unit=?", id, unit);
            if (row == null) throw new IllegalArgumentException("Registro indisponível nesta unidade.");
            return row;
        }

        String catalogView(String page, Map<String, String> params) throws SQLException {
            Catalog catalog = CATALOGS.get(page);
            Map<String, Object> edited = params.containsKey("edit") ? row(catalog.table(), integer(params.get("edit"), "Registro inválido.")) : Map.of();
            StringBuilder controls = new StringBuilder();
            for (Field field : catalog.fields()) controls.append(field(field, edited.get(field.name())));

            List<Map<String, Object>> rows = new ArrayList<>(records(catalog.table()));
            String filters = "";
            if ("pessoas".equals(page)) {
                String term = lower(params.get("q"));
                String mode = params.getOrDefault("filter", "");
                Map<String, Integer> tokens = new LinkedHashMap<>();
                for (Map<String, Object> person : rows) {
                    for (String key : List.of("email", "phone")) {
                        String value = lower(person.get(key));
                        if (!value.isBlank()) tokens.merge(key + ":" + value, 1, Integer::sum);
                    }
                }
                rows.removeIf(person -> !term.isBlank() && List.of("name", "email", "phone", "category").stream()
                        .noneMatch(key -> lower(person.get(key)).contains(term))
                        || "email".equals(mode) && !string(person.get("email")).isBlank()
                        || "phone".equals(mode) && !string(person.get("phone")).isBlank()
                        || "duplicate".equals(mode) && List.of("email", "phone").stream().noneMatch(key ->
                        tokens.getOrDefault(key + ":" + lower(person.get(key)), 0) > 1));
                filters = filterForm(page, field(new Field("q", "Pesquisa", "optional"), params.get("q")) +
                        select("filter", "Filtro", List.of(new Option("email", "Sem e-mail"), new Option("phone", "Sem celular"),
                                new Option("duplicate", "Contato duplicado")), mode, false));
            }
            if ("acervo".equals(page)) {
                String term = lower(params.get("q"));
                rows.removeIf(book -> List.of("name", "author", "subject").stream().noneMatch(key -> lower(book.get(key)).contains(term)));
                filters = filterForm(page, field(new Field("q", "Título, autor ou assunto", "optional"), params.get("q")));
            }
            if ("acervo".equals(page) && params.containsKey("remove")) {
                Map<String, Object> book = row("books", integer(params.get("remove"), "Obra inválida."));
                return "<p>Excluir a obra <strong>" + esc(book.get("name")) + "</strong>?</p>" +
                        form(page, "", "delete", "Confirmar exclusão", Map.of("id", string(book.get("id"))));
            }

            Map<String, Map<String, String>> captions = new LinkedHashMap<>();
            for (Field field : catalog.fields()) {
                if (field.kind().startsWith("@") || field.kind().startsWith("?")) {
                    Map<String, String> values = new LinkedHashMap<>();
                    for (Option option : options(field.kind().substring(1))) values.put(string(option.id()), option.label());
                    captions.put(field.name(), values);
                }
            }
            List<List<String>> tableRows = new ArrayList<>();
            for (Map<String, Object> data : rows) {
                List<String> cells = new ArrayList<>();
                for (Field field : catalog.fields()) {
                    Object value = data.get(field.name());
                    cells.add(esc(captions.containsKey(field.name()) ? captions.get(field.name()).get(string(value)) : value));
                }
                if ("turmas".equals(page)) {
                    long occupied = number(queryOne(db, "SELECT count(*) AS total FROM enrollments WHERE class=? AND status='Ativa'", data.get("id")).get("total"));
                    cells.add(String.valueOf(Math.max(0, number(data.get("capacity")) - occupied)));
                }
                String action = link(page, "Editar", Map.of("edit", string(data.get("id"))));
                if ("acervo".equals(page)) {
                    for (Map.Entry<String, String> item : Map.of("digital_url", "Abrir obra", "video_url", "Ver vídeo").entrySet()) {
                        String value = string(data.get(item.getKey()));
                        if (validHttpUrl(value)) action += " · <a href=\"" + esc(value) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + item.getValue() + "</a>";
                    }
                    action += " · " + link(page, "Excluir", Map.of("remove", string(data.get("id"))));
                }
                cells.add(action);
                tableRows.add(cells);
            }
            List<String> headers = catalog.fields().stream().map(Field::label).collect(java.util.stream.Collectors.toCollection(ArrayList::new));
            if ("turmas".equals(page)) headers.add("Vagas livres");
            headers.add("Ações");
            String extra = "cargos".equals(page)
                    ? form(page, field(new Field("name", "Novo setor", "text"), ""), "sector", "Cadastrar setor", Map.of()) : "";
            return "<h2>" + (edited.isEmpty() ? "Novo registro" : "Editar registro") + "</h2>" +
                    form(page, controls.toString(), "save", "Salvar", Map.of("id", string(edited.get("id")))) +
                    extra + filters + table(headers, tableRows);
        }

        void saveCatalog(String page, Map<String, String> data) throws SQLException {
            Catalog catalog = CATALOGS.get(page);
            if ("acervo".equals(page) && "delete".equals(data.get("action"))) {
                Map<String, Object> book = row("books", integer(data.get("id"), "Obra inválida."));
                if (queryOne(db, "SELECT 1 FROM book_copies WHERE book=?", book.get("id")) != null)
                    throw new IllegalArgumentException("Esta obra tem exemplares cadastrados.");
                execute(db, "DELETE FROM books WHERE id=?", book.get("id"));
                return;
            }
            if ("cargos".equals(page) && "sector".equals(data.get("action"))) {
                require(data.get("name"), "Informe o nome do setor.");
                execute(db, "INSERT INTO sectors(name) VALUES (?)", data.get("name").trim());
                return;
            }
            Integer id = data.getOrDefault("id", "").isBlank() ? null : integer(data.get("id"), "Registro inválido.");
            Map<String, Object> existing = id == null ? null : row(catalog.table(), id);
            Map<String, Object> values = new LinkedHashMap<>();
            for (Field field : catalog.fields()) {
                String raw = data.getOrDefault(field.name(), "").trim();
                Object value;
                if (field.kind().startsWith("@") || field.kind().startsWith("?")) {
                    value = raw.isBlank() && field.kind().startsWith("?") ? null : integer(raw, "Selecione " + field.label() + ".");
                    if (value != null && options(field.kind().substring(1)).stream().noneMatch(option -> string(option.id()).equals(string(value))))
                        throw new IllegalArgumentException("Selecione um registro válido para " + field.label() + ".");
                } else if ("choice".equals(field.kind())) {
                    if (!field.values().contains(raw)) throw new IllegalArgumentException("Selecione " + field.label() + ".");
                    value = raw;
                } else if ("number".equals(field.kind())) value = integer(raw, "Informe " + field.label() + ".");
                else if ("decimal".equals(field.kind())) value = decimal(raw, "Informe " + field.label() + ".");
                else {
                    if ("text".equals(field.kind())) require(raw, "Preencha " + field.label() + ".");
                    value = "date".equals(field.kind()) && raw.isBlank() ? null : raw;
                }
                values.put(field.name(), value);
            }
            validateCatalog(catalog.table(), existing, values);
            if (existing == null) {
                if (!GLOBAL.contains(catalog.table())) values.put("unit", unit);
                String columns = String.join(",", values.keySet());
                String placeholders = String.join(",", java.util.Collections.nCopies(values.size(), "?"));
                execute(db, "INSERT INTO " + catalog.table() + " (" + columns + ") VALUES (" + placeholders + ")", values.values().toArray());
            } else {
                String setters = values.keySet().stream().map(key -> key + "=?").collect(java.util.stream.Collectors.joining(","));
                List<Object> args = new ArrayList<>(values.values());
                args.add(id);
                execute(db, "UPDATE " + catalog.table() + " SET " + setters + " WHERE id=?", args.toArray());
            }
        }

        void validateCatalog(String table, Map<String, Object> existing, Map<String, Object> values) throws SQLException {
            if ("books".equals(table)) {
                for (String key : List.of("digital_url", "video_url")) {
                    String value = string(values.get(key));
                    if (!value.isBlank() && !validHttpUrl(value)) throw new IllegalArgumentException("Informe um link completo começando por http:// ou https://.");
                }
            }
            if ("book_copies".equals(table) && existing != null && !Objects.equals(number(values.get("book")), number(existing.get("book")))
                    && queryOne(db, "SELECT 1 FROM book_loans WHERE copy=?", existing.get("id")) != null)
                throw new IllegalArgumentException("O exemplar tem empréstimos registrados.");
            if ("people".equals(table) && existing != null && !Objects.equals(values.get("category"), existing.get("category")))
                throw new IllegalArgumentException("A categoria de uma pessoa cadastrada é fixa.");
            if ("roles".equals(table)) {
                Object parent = values.get("parent");
                while (parent != null) {
                    if (existing != null && number(parent) == number(existing.get("id")))
                        throw new IllegalArgumentException("A hierarquia do cargo contém um ciclo.");
                    parent = row("roles", parent).get("parent");
                }
            }
            if ("years".equals(table) && existing != null) {
                if (number(values.get("periods")) != number(existing.get("periods")) && queryOne(db,
                        "SELECT 1 FROM classes c WHERE c.year=? AND (EXISTS (SELECT 1 FROM closures z WHERE z.class=c.id) " +
                                "OR EXISTS (SELECT 1 FROM enrollments e JOIN marks m ON m.enrollment=e.id WHERE e.class=c.id))",
                        existing.get("id")) != null)
                    throw new IllegalArgumentException("As etapas estão fixadas após o primeiro lançamento ou fechamento.");
                boolean criteriaChanged = Double.compare(((Number) values.get("min_grade")).doubleValue(),
                        ((Number) existing.get("min_grade")).doubleValue()) != 0 ||
                        Double.compare(((Number) values.get("min_attendance")).doubleValue(),
                                ((Number) existing.get("min_attendance")).doubleValue()) != 0;
                if (criteriaChanged && queryOne(db, "SELECT 1 FROM closures z JOIN classes c ON c.id=z.class WHERE c.year=?", existing.get("id")) != null)
                    throw new IllegalArgumentException("Os critérios ficam fixos após o primeiro fechamento.");
            }
            if ("classes".equals(table) && existing != null) {
                if (number(values.get("year")) != number(existing.get("year")) &&
                        queryOne(db, "SELECT 1 FROM enrollments WHERE class=?", existing.get("id")) != null)
                    throw new IllegalArgumentException("A turma já tem matrículas neste ano letivo.");
                long occupied = number(queryOne(db, "SELECT count(*) AS total FROM enrollments WHERE class=? AND status='Ativa'", existing.get("id")).get("total"));
                if (number(values.get("capacity")) < occupied) throw new IllegalArgumentException("A capacidade deve comportar as matrículas ativas.");
            }
            if ("subjects".equals(table) && existing != null && number(values.get("class")) != number(existing.get("class")))
                throw new IllegalArgumentException("Cadastre uma disciplina na turma de destino.");
            if ("subjects".equals(table) && existing == null && queryOne(db, "SELECT 1 FROM closures WHERE class=?", values.get("class")) != null)
                throw new IllegalArgumentException("A turma possui etapa fechada.");
        }

        List<Map<String, Object>> enrollments() throws SQLException {
            return query(db, "SELECT e.*,p.name AS student_name,c.name AS class_name,y.name AS year_name " +
                    "FROM enrollments e JOIN people p ON p.id=e.student JOIN classes c ON c.id=e.class " +
                    "JOIN years y ON y.id=e.year WHERE e.unit=? ORDER BY y.name DESC,p.name", unit);
        }

        String enrollmentView(Map<String, String> params) throws SQLException {
            String form;
            if (params.containsKey("edit")) {
                Map<String, Object> enrollment = row("enrollments", integer(params.get("edit"), "Matrícula inválida."));
                form = form("matriculas", field(new Field("class", "Turma", "@classes"), enrollment.get("class")) +
                                field(new Field("origin", "Origem", "text"), enrollment.get("origin")) +
                                select("status", "Situação", ENROLLMENT_STATUS.stream().map(v -> new Option(v, v)).toList(), enrollment.get("status"), true),
                        "save", "Atualizar matrícula", Map.of("id", string(enrollment.get("id"))));
            } else {
                form = form("matriculas", field(new Field("student", "Aluno", "@students"), "") +
                                field(new Field("class", "Turma", "@classes"), "") + field(new Field("origin", "Origem", "text"), "Secretaria"),
                        "save", "Matricular", Map.of());
            }
            List<Map<String, Object>> records = enrollments();
            List<Option> active = records.stream().filter(item -> "Ativa".equals(item.get("status")))
                    .map(item -> new Option(item.get("id"), item.get("student_name") + " — " + item.get("year_name") + " / " + item.get("class_name"))).toList();
            String renew = form("matriculas", select("previous", "Matrícula anterior", active, "", true) +
                    field(new Field("class", "Nova turma", "@classes"), ""), "renew", "Rematricular", Map.of());
            List<Option> destinations = query(db, "SELECT c.id,c.name,u.name AS unit_name,y.name AS year_name FROM classes c " +
                    "JOIN units u ON u.id=c.unit JOIN years y ON y.id=c.year WHERE c.unit<>? ORDER BY u.name,y.name,c.name", unit).stream()
                    .map(item -> new Option(item.get("id"), item.get("unit_name") + " — " + item.get("year_name") + " / " + item.get("name"))).toList();
            String transfer = form("matriculas", select("previous", "Matrícula de origem", active, "", true) +
                    select("class", "Turma de destino", destinations, "", true), "transfer", "Transferir unidade", Map.of());
            List<List<String>> rows = new ArrayList<>();
            for (Map<String, Object> enrollment : records) {
                String action = link("matriculas", "Editar", Map.of("edit", string(enrollment.get("id"))));
                if (enrollment.get("previous") != null && "Rematrícula".equals(enrollment.get("origin")) && "Ativa".equals(enrollment.get("status"))) {
                    action += " · " + link("matriculas", "Desfazer rematrícula", Map.of("undo", string(enrollment.get("id"))));
                }
                rows.add(List.of(esc(enrollment.get("student_name")), esc(enrollment.get("year_name")), esc(enrollment.get("class_name")),
                        esc(enrollment.get("origin")), esc(enrollment.get("status")), action));
            }
            String undo = "";
            if (params.containsKey("undo")) {
                Map<String, Object> enrollment = row("enrollments", integer(params.get("undo"), "Matrícula inválida."));
                Map<String, Object> student = queryOne(db, "SELECT name FROM people WHERE id=?", enrollment.get("student"));
                undo = "<h2>Desfazer rematrícula de " + esc(student.get("name")) + "</h2>" +
                        form("matriculas", "", "undo", "Confirmar cancelamento", Map.of("id", string(enrollment.get("id"))));
            }
            return undo + "<h2>Matrícula</h2>" + form + "<h2>Rematrícula em outro ano</h2>" + renew +
                    "<h2>Transferência entre unidades</h2>" + transfer + "<p>" +
                    link("matriculas", "Exportar matrículas em CSV", Map.of("export", "csv")) +
                    "</p>" + table(List.of("Aluno", "Ano", "Turma", "Origem", "Situação", "Ações"), rows);
        }

        void saveEnrollment(Map<String, String> data) throws SQLException {
            String action = data.getOrDefault("action", "save");
            if ("undo".equals(action)) {
                Map<String, Object> enrollment = row("enrollments", integer(data.get("id"), "Matrícula inválida."));
                if (!"Rematrícula".equals(enrollment.get("origin")) || !"Ativa".equals(enrollment.get("status")) ||
                        queryOne(db, "SELECT 1 FROM marks WHERE enrollment=?", enrollment.get("id")) != null)
                    throw new IllegalArgumentException("A rematrícula precisa estar ativa e sem lançamentos.");
                if (queryOne(db, "SELECT 1 FROM enrollments WHERE previous=?", enrollment.get("id")) != null)
                    throw new IllegalArgumentException("Há uma matrícula posterior vinculada a esta rematrícula.");
                execute(db, "UPDATE enrollments SET status='Cancelada' WHERE id=?", enrollment.get("id"));
                return;
            }
            Map<String, Object> previous = null;
            if (Set.of("renew", "transfer").contains(action)) {
                previous = row("enrollments", integer(data.get("previous"), "Matrícula anterior inválida."));
                if (!"Ativa".equals(previous.get("status"))) throw new IllegalArgumentException("A matrícula de origem precisa estar ativa.");
            }
            if ("transfer".equals(action)) {
                Map<String, Object> classroom = queryOne(db, "SELECT * FROM classes WHERE id=? AND unit<>?",
                        integer(data.get("class"), "Turma de destino inválida."), unit);
                if (classroom == null) throw new IllegalArgumentException("Selecione uma turma de outra unidade.");
                Map<String, Object> originYear = row("years", previous.get("year"));
                Map<String, Object> targetYear = queryOne(db, "SELECT * FROM years WHERE id=?", classroom.get("year"));
                if (!Objects.equals(originYear.get("name"), targetYear.get("name")))
                    throw new IllegalArgumentException("Selecione uma turma do mesmo ano letivo para transferir.");
                checkSeat(classroom, 0);
                Map<String, Object> student = row("people", previous.get("student"));
                execute(db, "UPDATE enrollments SET status='Transferida' WHERE id=?", previous.get("id"));
                execute(db, "UPDATE people SET unit=? WHERE id=?", classroom.get("unit"), student.get("id"));
                for (Map<String, Object> guardian : query(db, "SELECT p.*,g.relationship FROM guardians g JOIN people p ON p.id=g.guardian " +
                        "WHERE g.student=? AND g.unit=?", student.get("id"), unit)) {
                    Map<String, Object> existing = null;
                    if (!string(guardian.get("email")).isBlank() || !string(guardian.get("phone")).isBlank()) {
                        existing = queryOne(db, "SELECT id FROM people WHERE unit=? AND category='Responsável' AND name=? " +
                                        "AND coalesce(email,'')=? AND coalesce(phone,'')=?", classroom.get("unit"), guardian.get("name"),
                                string(guardian.get("email")), string(guardian.get("phone")));
                    }
                    Object guardianId = existing != null ? existing.get("id") : insertReturningId(db,
                            "INSERT INTO people(unit,name,category,email,phone,birth) VALUES (?,?,?,?,?,?) RETURNING id",
                            classroom.get("unit"), guardian.get("name"), guardian.get("category"), guardian.get("email"), guardian.get("phone"), guardian.get("birth"));
                    execute(db, "INSERT INTO guardians(unit,student,guardian,relationship) VALUES (?,?,?,?) ON CONFLICT(student,guardian) DO NOTHING",
                            classroom.get("unit"), student.get("id"), guardianId, guardian.get("relationship"));
                }
                execute(db, "INSERT INTO enrollments(unit,student,class,year,origin,status,previous) VALUES (?,?,?,?,'Transferência','Ativa',?)",
                        classroom.get("unit"), student.get("id"), classroom.get("id"), classroom.get("year"), previous.get("id"));
                return;
            }
            if (data.containsKey("id") && !data.get("id").isBlank()) {
                Map<String, Object> enrollment = row("enrollments", integer(data.get("id"), "Matrícula inválida."));
                Map<String, Object> classroom = row("classes", integer(data.get("class"), "Turma inválida."));
                if (number(classroom.get("year")) != number(enrollment.get("year")))
                    throw new IllegalArgumentException("Mantenha o ano letivo da matrícula.");
                String status = data.get("status");
                if (!ENROLLMENT_STATUS.contains(status)) throw new IllegalArgumentException("Situação inválida.");
                if ("Transferida".equals(enrollment.get("status")) && !"Transferida".equals(status))
                    throw new IllegalArgumentException("Uma matrícula transferida permanece no histórico da unidade de origem.");
                if (number(classroom.get("id")) != number(enrollment.get("class")) &&
                        queryOne(db, "SELECT 1 FROM marks WHERE enrollment=?", enrollment.get("id")) != null)
                    throw new IllegalArgumentException("A transferência de turma exige uma matrícula sem lançamentos.");
                if ("Ativa".equals(status) && (!"Ativa".equals(enrollment.get("status")) ||
                        number(classroom.get("id")) != number(enrollment.get("class")))) checkSeat(classroom, (int) number(enrollment.get("id")));
                execute(db, "UPDATE enrollments SET class=?,origin=?,status=? WHERE id=?", classroom.get("id"),
                        require(data.get("origin"), "Informe a origem."), status, enrollment.get("id"));
                return;
            }
            Map<String, Object> student = row("people", previous != null ? previous.get("student") : integer(data.get("student"), "Aluno inválido."));
            Map<String, Object> classroom = row("classes", integer(data.get("class"), "Turma inválida."));
            if (!"Aluno".equals(student.get("category"))) throw new IllegalArgumentException("Selecione um aluno.");
            if (previous != null && number(previous.get("year")) == number(classroom.get("year")))
                throw new IllegalArgumentException("A rematrícula deve ser feita em outro ano letivo.");
            checkSeat(classroom, 0);
            String origin = previous != null ? "Rematrícula" : require(data.get("origin"), "Informe a origem.");
            execute(db, "INSERT INTO enrollments(unit,student,class,year,origin,status,previous) VALUES (?,?,?,?,?,'Ativa',?)",
                    unit, student.get("id"), classroom.get("id"), classroom.get("year"), origin, previous == null ? null : previous.get("id"));
        }

        void checkSeat(Map<String, Object> classroom, int exclude) throws SQLException {
            if (queryOne(db, "SELECT 1 FROM closures WHERE class=?", classroom.get("id")) != null)
                throw new IllegalArgumentException("A turma tem etapa fechada.");
            long occupied = number(queryOne(db, "SELECT count(*) AS total FROM enrollments WHERE class=? AND status='Ativa' AND id<>?",
                    classroom.get("id"), exclude).get("total"));
            if (occupied >= number(classroom.get("capacity"))) throw new IllegalArgumentException("A turma está sem vagas.");
        }

        String classPicker(String page, Map<String, String> params) throws SQLException {
            return "<form class=\"actions\"><input type=\"hidden\" name=\"unit\" value=\"" + unit +
                    "\"><input type=\"hidden\" name=\"page\" value=\"" + page + "\">" +
                    field(new Field("class", "Turma", "@classes"), params.get("class")) + "<button>Consultar</button></form>";
        }

        List<Map<String, Object>> classStudents(Object classId, boolean activeOnly) throws SQLException {
            return query(db, "SELECT e.*,p.name FROM enrollments e JOIN people p ON p.id=e.student WHERE e.class=?" +
                    (activeOnly ? " AND e.status='Ativa'" : "") + " ORDER BY p.name", classId);
        }

        String diaryView(Map<String, String> params) throws SQLException {
            String content = classPicker("diario", params);
            if (!params.containsKey("class") || params.get("class").isBlank()) return content;
            Map<String, Object> classroom = row("classes", integer(params.get("class"), "Turma inválida."));
            Map<String, Object> year = row("years", classroom.get("year"));
            List<Map<String, Object>> students = classStudents(classroom.get("id"), true);
            List<Map<String, Object>> subjects = query(db, "SELECT * FROM subjects WHERE class=? ORDER BY name", classroom.get("id"));
            Set<Integer> closed = new LinkedHashSet<>();
            for (Map<String, Object> item : query(db, "SELECT period FROM closures WHERE class=?", classroom.get("id"))) closed.add((int) number(item.get("period")));
            List<Option> periods = new ArrayList<>();
            for (int period = 1; period <= number(year.get("periods")); period++) if (!closed.contains(period)) periods.add(new Option(period, period + "ª etapa"));
            content += "<p>Etapas fechadas: " + (closed.isEmpty() ? "nenhuma" : closed) + ".</p>";
            if (!students.isEmpty() && !subjects.isEmpty() && !periods.isEmpty()) {
                String fields = select("enrollment", "Aluno", students.stream().map(row -> new Option(row.get("id"), string(row.get("name")))).toList(), "", true) +
                        select("subject", "Disciplina", subjects.stream().map(row -> new Option(row.get("id"), string(row.get("name")))).toList(), "", true) +
                        select("period", "Etapa", periods, "", true) +
                        field(new Field("grade", "Nota (0–10)", "decimal"), "") + field(new Field("lessons", "Aulas dadas", "number"), "") +
                        field(new Field("absences", "Faltas", "number"), "");
                content += "<h2>Lançar nota e frequência</h2>" + form("diario", fields, "save", "Salvar lançamento", Map.of("class", string(classroom.get("id")))) +
                        "<h2>Fechamento</h2>" + form("diario", select("period", "Etapa a fechar", periods, "", true), "close", "Validar e fechar etapa", Map.of("class", string(classroom.get("id"))));
            }
            List<List<String>> rows = new ArrayList<>();
            for (Map<String, Object> mark : query(db, "SELECT p.name AS student_name,s.name AS subject_name,m.* FROM marks m " +
                    "JOIN enrollments e ON e.id=m.enrollment JOIN people p ON p.id=e.student JOIN subjects s ON s.id=m.subject " +
                    "WHERE e.class=? ORDER BY p.name,s.name,m.period", classroom.get("id"))) {
                rows.add(List.of(esc(mark.get("student_name")), esc(mark.get("subject_name")), esc(mark.get("period")),
                        esc(mark.get("grade")), esc(mark.get("lessons")), esc(mark.get("absences"))));
            }
            return content + "<h2>Lançamentos</h2>" + table(List.of("Aluno", "Disciplina", "Etapa", "Nota", "Aulas", "Faltas"), rows);
        }

        void saveDiary(Map<String, String> data) throws SQLException {
            Map<String, Object> classroom = row("classes", integer(data.get("class"), "Turma inválida."));
            Map<String, Object> year = row("years", classroom.get("year"));
            int period = integer(data.get("period"), "Etapa inválida.");
            if (period < 1 || period > number(year.get("periods"))) throw new IllegalArgumentException("Etapa inválida.");
            if (queryOne(db, "SELECT 1 FROM closures WHERE class=? AND period=?", classroom.get("id"), period) != null)
                throw new IllegalArgumentException("A etapa está fechada.");
            if ("close".equals(data.get("action"))) {
                long missing = number(queryOne(db, "SELECT count(*) AS total FROM enrollments e JOIN subjects s ON s.class=e.class " +
                        "LEFT JOIN marks m ON m.enrollment=e.id AND m.subject=s.id AND m.period=? " +
                        "WHERE e.class=? AND e.status='Ativa' AND m.enrollment IS NULL", period, classroom.get("id")).get("total"));
                if (missing > 0) throw new IllegalArgumentException("Faltam " + missing + " lançamento(s) para fechar a etapa.");
                execute(db, "INSERT INTO closures(class,period) VALUES (?,?)", classroom.get("id"), period);
                return;
            }
            Map<String, Object> enrollment = row("enrollments", integer(data.get("enrollment"), "Aluno inválido."));
            Map<String, Object> subject = row("subjects", integer(data.get("subject"), "Disciplina inválida."));
            if (number(enrollment.get("class")) != number(classroom.get("id")) || number(subject.get("class")) != number(classroom.get("id")))
                throw new IllegalArgumentException("Aluno ou disciplina de outra turma.");
            double grade = decimal(data.get("grade"), "Nota inválida.");
            int lessons = integer(data.get("lessons"), "Aulas inválidas.");
            int absences = integer(data.get("absences"), "Faltas inválidas.");
            if (grade < 0 || grade > 10 || lessons <= 0 || absences < 0 || absences > lessons)
                throw new IllegalArgumentException("Confira nota, aulas e faltas.");
            execute(db, "INSERT INTO marks VALUES (?,?,?,?,?,?) ON CONFLICT(enrollment,subject,period) DO UPDATE SET " +
                            "grade=excluded.grade,lessons=excluded.lessons,absences=excluded.absences",
                    enrollment.get("id"), subject.get("id"), period, grade, lessons, absences);
        }

        List<SubjectResult> studentResults(Map<String, Object> enrollment, List<Map<String, Object>> subjects,
                                           Map<String, Object> year, Set<Integer> closed) throws SQLException {
            List<Map<String, Object>> marks = query(db, "SELECT * FROM marks WHERE enrollment=? ORDER BY period", enrollment.get("id"));
            List<SubjectResult> results = new ArrayList<>();
            for (Map<String, Object> subject : subjects) {
                Map<Integer, Map<String, Object>> periods = new LinkedHashMap<>();
                for (Map<String, Object> mark : marks) if (number(mark.get("subject")) == number(subject.get("id"))) periods.put((int) number(mark.get("period")), mark);
                double gradeTotal = periods.values().stream().mapToDouble(mark -> ((Number) mark.get("grade")).doubleValue()).sum();
                long lessons = periods.values().stream().mapToLong(mark -> number(mark.get("lessons"))).sum();
                long absences = periods.values().stream().mapToLong(mark -> number(mark.get("absences"))).sum();
                Double mean = periods.isEmpty() ? null : gradeTotal / periods.size();
                Double attendance = lessons == 0 ? null : 100d * (lessons - absences) / lessons;
                String status = string(enrollment.get("status"));
                if ("Ativa".equals(status)) {
                    status = "Em andamento";
                    if (closed.size() == number(year.get("periods")) && periods.size() == number(year.get("periods"))) {
                        status = mean >= ((Number) year.get("min_grade")).doubleValue() &&
                                attendance >= ((Number) year.get("min_attendance")).doubleValue() ? "Aprovado" : "Reprovado";
                    }
                }
                results.add(new SubjectResult(string(subject.get("name")), periods, mean, attendance, status));
            }
            return results;
        }

        String resultsView(Map<String, String> params) throws SQLException {
            String picker = classPicker("resultados", params);
            if (!params.containsKey("class") || params.get("class").isBlank()) return picker;
            Map<String, Object> classroom = row("classes", integer(params.get("class"), "Turma inválida."));
            Map<String, Object> year = row("years", classroom.get("year"));
            List<Map<String, Object>> subjects = query(db, "SELECT * FROM subjects WHERE class=? ORDER BY name", classroom.get("id"));
            Set<Integer> closed = new LinkedHashSet<>();
            for (Map<String, Object> item : query(db, "SELECT period FROM closures WHERE class=?", classroom.get("id"))) closed.add((int) number(item.get("period")));
            if (params.containsKey("enrollment")) {
                Map<String, Object> enrollment = row("enrollments", integer(params.get("enrollment"), "Matrícula inválida."));
                Map<String, Object> person = queryOne(db, "SELECT name FROM people WHERE id=?", enrollment.get("student"));
                List<SubjectResult> details = studentResults(enrollment, subjects, year, closed);
                List<String> headers = new ArrayList<>(List.of("Disciplina"));
                for (int period = 1; period <= number(year.get("periods")); period++) headers.add(period + "ª etapa (nota / faltas)");
                headers.addAll(List.of("Média", "Frequência", "Situação"));
                List<List<String>> rows = new ArrayList<>();
                for (SubjectResult result : details) {
                    List<String> cells = new ArrayList<>(List.of(esc(result.name())));
                    for (int period = 1; period <= number(year.get("periods")); period++) {
                        Map<String, Object> mark = result.periods().get(period);
                        cells.add(mark == null ? "—" : esc(mark.get("grade")) + " / " + esc(mark.get("absences")));
                    }
                    cells.add(result.mean() == null ? "—" : String.format(Locale.US, "%.2f", result.mean()));
                    cells.add(result.attendance() == null ? "—" : String.format(Locale.US, "%.2f%%", result.attendance()));
                    cells.add(esc(result.status()));
                    rows.add(cells);
                }
                return "<h2>Boletim de " + esc(person.get("name")) + "</h2>" + table(headers, rows) +
                        "<div class=\"actions\"><button onclick=\"window.print()\">Imprimir boletim</button></div>";
            }
            List<List<String>> rows = new ArrayList<>();
            for (Map<String, Object> enrollment : classStudents(classroom.get("id"), false)) {
                List<SubjectResult> details = studentResults(enrollment, subjects, year, closed);
                String status = details.stream().anyMatch(result -> "Reprovado".equals(result.status())) ? "Reprovado" :
                        details.isEmpty() || details.stream().anyMatch(result -> "Em andamento".equals(result.status())) ? "Em andamento" : "Aprovado";
                rows.add(List.of(esc(enrollment.get("name")), esc(status),
                        link("resultados", "Boletim", Map.of("class", string(classroom.get("id")), "enrollment", string(enrollment.get("id"))))));
            }
            return picker + table(List.of("Aluno", "Resultado", "Documento"), rows);
        }

        String filterForm(String page, String fields) {
            return "<form class=\"actions\" method=\"get\"><input type=\"hidden\" name=\"unit\" value=\"" + unit +
                    "\"><input type=\"hidden\" name=\"page\" value=\"" + page + "\">" + fields + "<button>Filtrar</button></form>";
        }

        String loansView(Map<String, String> params) throws SQLException {
            String fields = field(new Field("barcode", "Número de tombo", "text"), "") +
                    field(new Field("student", "Aluno", "@students"), "") +
                    "<label>Devolução prevista<input type=\"date\" name=\"due_on\" required></label>";
            String form = form("emprestimos", fields, "save", "Registrar empréstimo", Map.of());
            String search = filterForm("emprestimos", field(new Field("q", "Aluno, obra ou tombo", "optional"), params.get("q")) +
                    select("status", "Situação", List.of(new Option("open", "Em aberto"), new Option("late", "Atrasados"),
                            new Option("returned", "Devolvidos")), params.get("status"), false));
            List<List<String>> rows = new ArrayList<>();
            String term = lower(params.get("q"));
            for (Map<String, Object> loan : query(db, "SELECT l.*,p.name AS student_name,b.name AS title,c.name AS barcode," +
                    "l.due_on < (now() AT TIME ZONE 'America/Rio_Branco')::date AS overdue FROM book_loans l " +
                    "JOIN people p ON p.id=l.student JOIN book_copies c ON c.id=l.copy JOIN books b ON b.id=c.book " +
                    "WHERE l.unit=? ORDER BY l.loaned_at DESC,l.id DESC", unit)) {
                boolean returned = loan.get("returned_at") != null;
                String status = returned ? "returned" : Boolean.TRUE.equals(loan.get("overdue")) ? "late" : "open";
                String filter = params.getOrDefault("status", "");
                if (!filter.isBlank() && !filter.equals(status) && !("open".equals(filter) && "late".equals(status))) continue;
                if (List.of("student_name", "title", "barcode").stream().noneMatch(key -> lower(loan.get(key)).contains(term))) continue;
                String action = returned ? "" : form("emprestimos", "", "return", "Devolver", Map.of("id", string(loan.get("id"))));
                rows.add(List.of(esc(loan.get("barcode")), esc(loan.get("title")), esc(loan.get("student_name")),
                        esc(loan.get("due_on")), returned ? esc(string(loan.get("returned_at")).substring(0, 10)) : "",
                        switch (status) { case "returned" -> "Devolvido"; case "late" -> "Atrasado"; default -> "Em aberto"; }, action));
            }
            return form + "<h2>Histórico de empréstimos</h2>" + search +
                    table(List.of("Tombo", "Obra", "Aluno", "Devolução prevista", "Devolvido em", "Situação", "Ação"), rows);
        }

        void saveLoan(Map<String, String> data) throws SQLException {
            if ("return".equals(data.get("action"))) {
                Map<String, Object> loan = row("book_loans", integer(data.get("id"), "Empréstimo inválido."));
                if (loan.get("returned_at") != null) throw new IllegalArgumentException("Este exemplar já foi devolvido.");
                execute(db, "UPDATE book_loans SET returned_at=now() WHERE id=?", loan.get("id"));
                return;
            }
            Map<String, Object> copy = queryOne(db, "SELECT id FROM book_copies WHERE unit=? AND name=?", unit,
                    require(data.get("barcode"), "Informe o número de tombo."));
            if (copy == null) throw new IllegalArgumentException("Número de tombo indisponível nesta unidade.");
            Map<String, Object> student = row("people", integer(data.get("student"), "Aluno inválido."));
            if (queryOne(db, "SELECT 1 FROM book_loans WHERE copy=? AND returned_at IS NULL", copy.get("id")) != null)
                throw new IllegalArgumentException("Este exemplar já está emprestado.");
            LocalDate due = LocalDate.parse(data.get("due_on"));
            LocalDate today = LocalDate.parse(string(queryOne(db,
                    "SELECT (now() AT TIME ZONE 'America/Rio_Branco')::date AS today").get("today")));
            if (due.isBefore(today)) throw new IllegalArgumentException("A devolução deve ser hoje ou uma data futura.");
            execute(db, "INSERT INTO book_loans(unit,copy,student,due_on) VALUES (?,?,?,?)", unit, copy.get("id"), student.get("id"), due);
        }

        String stockView(Map<String, String> params) throws SQLException {
            String fields = field(new Field("item", "Material", "@stock_items"), "") +
                    select("direction", "Movimento", List.of(new Option("Entrada", "Entrada"), new Option("Saída", "Saída")), "", true) +
                    field(new Field("quantity", "Quantidade", "number"), "") + field(new Field("note", "Referência ou motivo", "optional"), "");
            List<List<String>> balances = query(db, "SELECT i.name,i.code,i.measure,coalesce(sum(m.delta),0) AS balance FROM stock_items i " +
                    "LEFT JOIN stock_movements m ON m.item=i.id WHERE i.unit=? GROUP BY i.id ORDER BY i.name", unit).stream()
                    .map(row -> List.of(esc(row.get("code")), esc(row.get("name")), esc(row.get("measure")), esc(row.get("balance")))).toList();
            Integer item = params.getOrDefault("item", "").isBlank() ? null : integer(params.get("item"), "Material inválido.");
            List<List<String>> history = query(db, "SELECT i.name,m.delta,m.note,to_char(m.created_at AT TIME ZONE 'America/Rio_Branco','DD/MM/YYYY HH24:MI') AS recorded " +
                    "FROM stock_movements m JOIN stock_items i ON i.id=m.item WHERE m.unit=? AND (?::integer IS NULL OR m.item=?) ORDER BY m.id DESC",
                    unit, item, item).stream().map(row -> List.of(esc(row.get("recorded")), esc(row.get("name")),
                    number(row.get("delta")) > 0 ? "Entrada" : "Saída", String.valueOf(Math.abs(number(row.get("delta")))), esc(row.get("note")))).toList();
            return form("almoxarifado", fields, "save", "Registrar movimento", Map.of()) +
                    "<h2>Saldo por material</h2>" + table(List.of("Código", "Material", "Unidade de medida", "Saldo"), balances) +
                    "<h2>Histórico de movimentações</h2>" + filterForm("almoxarifado", field(new Field("item", "Material", "?stock_items"), item)) +
                    table(List.of("Data", "Material", "Movimento", "Quantidade", "Referência"), history);
        }

        void saveStock(Map<String, String> data) throws SQLException {
            Map<String, Object> item = row("stock_items", integer(data.get("item"), "Material inválido."));
            int quantity = integer(data.get("quantity"), "Quantidade inválida.");
            String direction = data.get("direction");
            if (quantity <= 0 || !Set.of("Entrada", "Saída").contains(direction)) throw new IllegalArgumentException("Informe movimento e quantidade positiva.");
            if ("Saída".equals(direction)) {
                long balance = number(queryOne(db, "SELECT coalesce(sum(delta),0) AS total FROM stock_movements WHERE item=?", item.get("id")).get("total"));
                if (quantity > balance) throw new IllegalArgumentException("Saldo insuficiente. Disponível: " + balance + ".");
                quantity = -quantity;
            }
            execute(db, "INSERT INTO stock_movements(unit,item,delta,note) VALUES (?,?,?,?)", unit, item.get("id"), quantity, data.getOrDefault("note", "").trim());
        }

        String dashboard() throws SQLException {
            List<Map<String, Object>> units = query(db, "SELECT u.name," +
                    "(SELECT count(*) FROM people p WHERE p.unit=u.id AND p.category='Aluno') AS students," +
                    "(SELECT count(*) FROM classes c WHERE c.unit=u.id) AS classes," +
                    "(SELECT count(*) FROM enrollments e WHERE e.unit=u.id AND e.status='Ativa') AS enrollments," +
                    "(SELECT count(*) FROM subjects s WHERE s.unit=u.id AND s.teacher IS NULL) AS unassigned FROM units u ORDER BY u.id");
            List<List<String>> metrics = List.of(List.of("students", "Alunos cadastrados", "pessoas"),
                    List.of("classes", "Turmas", "turmas"), List.of("enrollments", "Matrículas ativas", "matriculas"),
                    List.of("unassigned", "Disciplinas sem professor", "disciplinas"));
            StringBuilder cards = new StringBuilder();
            for (List<String> metric : metrics) {
                long total = units.stream().mapToLong(row -> number(row.get(metric.get(0)))).sum();
                cards.append("<article class=\"metric\"><span>").append(metric.get(1)).append("</span><strong>")
                        .append(total).append("</strong>").append(link(metric.get(2), "Consultar")).append("</article>");
            }
            List<List<String>> rows = units.stream().map(row -> List.of(esc(row.get("name")), esc(row.get("students")),
                    esc(row.get("classes")), esc(row.get("enrollments")), esc(row.get("unassigned")))).toList();
            return "<section class=\"overview\">" + cards + "</section><section class=\"dashboard-block\"><h2>Resumo por unidade</h2>" +
                    table(List.of("Unidade", "Alunos cadastrados", "Turmas", "Matrículas ativas", "Disciplinas sem professor"), rows) +
                    "</section><section class=\"dashboard-block\"><h2>Ações rápidas</h2><div class=\"shortcuts\">" +
                    link("matriculas", "Registrar matrícula") + link("diario", "Abrir diário de classe") +
                    link("emprestimos", "Registrar empréstimo") + link("almoxarifado", "Movimentar estoque") + "</div></section>";
        }

        String enrollmentsCsv() throws SQLException {
            StringBuilder csv = new StringBuilder("\ufeffAluno;Ano;Turma;Origem;Situação\n");
            for (Map<String, Object> row : enrollments()) {
                for (String key : List.of("student_name", "year_name", "class_name", "origin", "status")) {
                    String value = string(row.get(key)).replace("\"", "\"\"");
                    csv.append('"').append(value).append('"').append("status".equals(key) ? '\n' : ';');
                }
            }
            return csv.toString();
        }

        String render(String page, String content, String message, boolean error) throws SQLException {
            Map<String, Object> selected = row("units", unit);
            StringBuilder nav = new StringBuilder();
            for (Map.Entry<String, List<String>> group : NAV_GROUPS.entrySet()) {
                nav.append("<section class=\"nav-group\"><h2>").append(esc(group.getKey())).append("</h2>");
                for (String key : group.getValue()) nav.append("<a href=\"").append(esc(url(key))).append("\"")
                        .append(key.equals(page) ? " aria-current=\"page\"" : "").append(">").append(esc(NAV.get(key))).append("</a>");
                nav.append("</section>");
            }
            StringBuilder units = new StringBuilder();
            for (Map<String, Object> item : records("units")) units.append("<option value=\"").append(item.get("id")).append("\"")
                    .append(number(item.get("id")) == unit ? " selected" : "").append(">").append(esc(item.get("name"))).append("</option>");
            String alert = message.isBlank() ? "" : "<p class=\"notice" + (error ? "" : " success") + "\" role=\"status\">" + esc(message) + "</p>";
            return """
                    <!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1">
                    <title>%s | Painel ASU</title><link rel="stylesheet" href="/style.css"></head><body>
                    <div class="layout"><aside class="sidebar"><a class="brand" href="%s"><span class="brand-mark">ASU</span><strong>Painel ASU</strong></a>
                    <nav aria-label="Menu principal">%s</nav></aside><div class="workspace"><header class="topbar">
                    <span class="current-school">%s</span><form class="school-switch" method="get"><input type="hidden" name="page" value="%s">
                    <label for="unit-picker">Unidade</label><select id="unit-picker" name="unit">%s</select><button>Trocar</button></form></header>
                    <main><h1>%s</h1>%s%s</main></div></div></body></html>
                    """.formatted(esc(NAV.get(page)), esc(url("inicio")), nav, esc(selected.get("name")), esc(page), units,
                    esc(NAV.get(page)), alert, content);
        }
    }

    private static Catalog catalog(String table, Field... fields) { return new Catalog(table, List.of(fields)); }
    private static Field field(String name, String label, String kind) { return new Field(name, label, kind); }
    private static Field choice(String name, String label, String... values) { return new Field(name, label, List.of(values)); }

    private static List<Map<String, Object>> query(Connection db, String sql, Object... args) throws SQLException {
        try (PreparedStatement statement = db.prepareStatement(sql)) {
            bind(statement, args);
            try (ResultSet result = statement.executeQuery()) {
                List<Map<String, Object>> rows = new ArrayList<>();
                ResultSetMetaData metadata = result.getMetaData();
                while (result.next()) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    for (int column = 1; column <= metadata.getColumnCount(); column++)
                        row.put(metadata.getColumnLabel(column).toLowerCase(Locale.ROOT), result.getObject(column));
                    rows.add(row);
                }
                return rows;
            }
        }
    }

    private static Map<String, Object> queryOne(Connection db, String sql, Object... args) throws SQLException {
        List<Map<String, Object>> rows = query(db, sql, args);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private static int execute(Connection db, String sql, Object... args) throws SQLException {
        try (PreparedStatement statement = db.prepareStatement(sql)) {
            bind(statement, args);
            return statement.executeUpdate();
        }
    }

    private static Object insertReturningId(Connection db, String sql, Object... args) throws SQLException {
        Map<String, Object> inserted = queryOne(db, sql, args);
        if (inserted == null || inserted.get("id") == null) throw new SQLException("O banco não retornou o identificador criado.");
        return inserted.get("id");
    }

    private static void bind(PreparedStatement statement, Object[] args) throws SQLException {
        for (int index = 0; index < args.length; index++) statement.setObject(index + 1, args[index]);
    }

    private static void applyMigrations(Connection db) throws Exception {
        db.setAutoCommit(false);
        try {
            queryOne(db, "SELECT pg_advisory_xact_lock(?)", WRITE_LOCK);
            try (Statement statement = db.createStatement()) {
                statement.execute("CREATE SCHEMA IF NOT EXISTS asu");
                statement.execute("REVOKE ALL ON SCHEMA asu FROM PUBLIC");
                statement.execute("CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY)");
            }
            for (String version : List.of("20261127000100_painel_asu", "20261128034201_biblioteca_almoxarifado")) {
                if (queryOne(db, "SELECT 1 FROM schema_migrations WHERE version=?", version) != null) continue;
                try (Statement statement = db.createStatement()) {
                    statement.execute(resource("/supabase/migrations/" + version + ".sql"));
                }
                execute(db, "INSERT INTO schema_migrations VALUES (?)", version);
            }
            db.commit();
        } catch (Exception error) {
            db.rollback();
            throw error;
        }
    }

    private static String resource(String path) throws IOException {
        InputStream packaged = PainelAsu.class.getResourceAsStream(path);
        if (packaged != null) {
            try (InputStream input = packaged) {
                return new String(input.readAllBytes(), StandardCharsets.UTF_8);
            }
        }
        Path local = Path.of(path.startsWith("/") ? path.substring(1) : path);
        if (Files.isRegularFile(local)) return Files.readString(local, StandardCharsets.UTF_8);
        throw new IOException("Recurso ausente: " + path);
    }

    private static Map<String, String> parameters(String encoded) {
        Map<String, String> values = new LinkedHashMap<>();
        if (encoded == null || encoded.isBlank()) return values;
        for (String pair : encoded.split("&")) {
            String[] parts = pair.split("=", 2);
            values.put(decode(parts[0]), parts.length == 1 ? "" : decode(parts[1]));
        }
        return values;
    }

    private static String formEncode(Map<String, String> values) {
        return values.entrySet().stream().map(entry -> encode(entry.getKey()) + "=" + encode(entry.getValue()))
                .collect(java.util.stream.Collectors.joining("&"));
    }

    private static String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8); }
    private static String decode(String value) { return URLDecoder.decode(value, StandardCharsets.UTF_8); }
    private static String decodeUriComponent(String value) { return URI.create("http://local/" + value).getPath().substring(1); }

    private static void sendText(HttpExchange exchange, int status, String type, String text) throws IOException {
        send(exchange, status, type, text.getBytes(StandardCharsets.UTF_8), null);
    }

    private static void send(HttpExchange exchange, int status, String type, byte[] content, String filename) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", type);
        if (filename != null) exchange.getResponseHeaders().set("Content-Disposition", "attachment; filename=\"" + filename + "\"");
        exchange.sendResponseHeaders(status, content.length);
        exchange.getResponseBody().write(content);
        exchange.close();
    }

    private static String table(List<String> headers, List<List<String>> rows) {
        StringBuilder html = new StringBuilder("<table><thead><tr>");
        headers.forEach(header -> html.append("<th>").append(esc(header)).append("</th>"));
        html.append("</tr></thead><tbody>");
        if (rows.isEmpty()) html.append("<tr><td colspan=\"").append(headers.size()).append("\">Nenhum registro.</td></tr>");
        else for (List<String> row : rows) {
            html.append("<tr>");
            row.forEach(cell -> html.append("<td>").append(cell == null ? "" : cell).append("</td>"));
            html.append("</tr>");
        }
        return html.append("</tbody></table>").toString();
    }

    private static String esc(Object value) {
        return string(value).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&#39;");
    }

    private static String string(Object value) { return value == null ? "" : String.valueOf(value); }
    private static String lower(Object value) { return string(value).trim().toLowerCase(Locale.ROOT); }
    private static long number(Object value) { return value == null ? 0 : ((Number) value).longValue(); }
    private static int safeInteger(String value, int fallback) { try { return Integer.parseInt(value); } catch (Exception ignored) { return fallback; } }
    private static int integer(String value, String message) { try { return Integer.parseInt(value); } catch (Exception error) { throw new IllegalArgumentException(message); } }
    private static double decimal(String value, String message) { try { return Double.parseDouble(value.replace(',', '.')); } catch (Exception error) { throw new IllegalArgumentException(message); } }
    private static String require(String value, String message) { if (value == null || value.isBlank()) throw new IllegalArgumentException(message); return value.trim(); }

    private static boolean validHttpUrl(String value) {
        try {
            URI uri = URI.create(value);
            return Set.of("http", "https").contains(uri.getScheme()) && uri.getHost() != null;
        } catch (Exception ignored) {
            return false;
        }
    }
}
