package br.com.asu.painel.platform.operations;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import br.com.asu.painel.platform.catalog.FeatureRegistry;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import org.springframework.web.multipart.MultipartFile;

@Service
public class FeatureOperationsService {
    private static final long MAX_FILE_SIZE = 10 * 1024 * 1024;
    private static final List<String> PRIORITIES = List.of("BAIXA", "NORMAL", "ALTA", "URGENTE");
    private static final Map<String, List<String>> TRANSITIONS = Map.of(
            "ABERTO", List.of("EM_ANALISE", "CONCLUIDO", "ATIVO", "CANCELADO"),
            "EM_ANALISE", List.of("PENDENTE", "APROVADO", "CONCLUIDO", "CANCELADO"),
            "PENDENTE", List.of("EM_ANALISE", "CANCELADO"),
            "APROVADO", List.of("CONCLUIDO", "ATIVO", "CANCELADO"),
            "ATIVO", List.of("INATIVO", "CONCLUIDO", "CANCELADO"),
            "INATIVO", List.of("ATIVO", "CANCELADO"));

    private final JdbcClient jdbc;
    private final NetworkService network;
    private final ObjectMapper json;

    public FeatureOperationsService(JdbcClient jdbc, NetworkService network, ObjectMapper json) {
        this.jdbc = jdbc;
        this.network = network;
        this.json = json;
    }

    public record OperationRecord(long id, int unit, String featureCode, String title, String status,
            String priority, Integer person, Integer enrollment, Integer schoolClass, BigDecimal amount,
            LocalDate dueOn, Map<String, Object> data, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
    public record OperationInput(@NotBlank String title, String priority, Integer person, Integer enrollment,
            Integer schoolClass, @DecimalMin("0") BigDecimal amount, LocalDate dueOn, Map<String, Object> data) {}
    public record TransitionInput(@NotBlank String status, String description, Map<String, Object> details) {}
    public record OperationEvent(long id, long operation, String eventType, String fromStatus,
            String toStatus, String description, Map<String, Object> details, OffsetDateTime occurredAt) {}
    public record Attachment(long id, long operation, String displayName, String fileName,
            String mimeType, int sizeBytes, int version, OffsetDateTime updatedAt) {}
    public record StoredAttachment(String fileName, String mimeType, byte[] content) {}

    public List<OperationRecord> list(int unit, String featureCode, String status) {
        network.requireUnit(unit);
        requireFeature(featureCode);
        String sql = """
                SELECT id,unit,feature_code,title,status,priority,person,enrollment,school_class,amount,
                  due_on,data::text,created_at,updated_at
                FROM operation_records WHERE unit=:unit AND feature_code=:feature
                """;
        if (!clean(status).isEmpty()) sql += " AND status=:status";
        var statement = jdbc.sql(sql + " ORDER BY updated_at DESC,id DESC")
                .param("unit", unit).param("feature", featureCode);
        if (!clean(status).isEmpty()) statement.param("status", status);
        return statement.query(this::mapRecord).list();
    }

    public OperationRecord require(int unit, long id) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT id,unit,feature_code,title,status,priority,person,enrollment,school_class,amount,
                  due_on,data::text,created_at,updated_at
                FROM operation_records WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).query(this::mapRecord).optional()
                .orElseThrow(() -> new NotFoundException("Registro operacional não encontrado."));
    }

    @Transactional
    public OperationRecord create(int unit, String featureCode, OperationInput input) {
        network.requireUnit(unit);
        requireFeature(featureCode);
        validate(unit, input);
        long id = jdbc.sql("""
                INSERT INTO operation_records(unit,feature_code,title,priority,person,enrollment,school_class,
                  amount,due_on,data)
                VALUES (:unit,:feature,:title,:priority,:person,:enrollment,:class,:amount,:dueOn,CAST(:data AS jsonb))
                RETURNING id
                """).param("unit", unit).param("feature", featureCode).param("title", input.title().trim())
                .param("priority", priority(input.priority())).param("person", input.person())
                .param("enrollment", input.enrollment()).param("class", input.schoolClass())
                .param("amount", money(input.amount())).param("dueOn", input.dueOn())
                .param("data", write(input.data())).query(Long.class).single();
        event(id, "CRIADO", "", "ABERTO", "Registro criado", Map.of("featureCode", featureCode));
        return require(unit, id);
    }

    @Transactional
    public OperationRecord update(int unit, long id, OperationInput input) {
        OperationRecord current = require(unit, id);
        validate(unit, input);
        jdbc.sql("""
                UPDATE operation_records SET title=:title,priority=:priority,person=:person,enrollment=:enrollment,
                  school_class=:class,amount=:amount,due_on=:dueOn,data=CAST(:data AS jsonb),updated_at=now()
                WHERE unit=:unit AND id=:id
                """).param("title", input.title().trim()).param("priority", priority(input.priority()))
                .param("person", input.person()).param("enrollment", input.enrollment())
                .param("class", input.schoolClass()).param("amount", money(input.amount()))
                .param("dueOn", input.dueOn()).param("data", write(input.data()))
                .param("unit", unit).param("id", id).update();
        event(id, "EDITADO", current.status(), current.status(), "Dados operacionais atualizados", Map.of());
        return require(unit, id);
    }

    @Transactional
    public OperationRecord transition(int unit, long id, TransitionInput input) {
        OperationRecord current = require(unit, id);
        String target = clean(input.status()).toUpperCase();
        if (!TRANSITIONS.getOrDefault(current.status(), List.of()).contains(target))
            throw new BusinessException("Transição inválida: " + current.status() + " → " + target + ".");
        jdbc.sql("UPDATE operation_records SET status=:status,updated_at=now() WHERE unit=:unit AND id=:id")
                .param("status", target).param("unit", unit).param("id", id).update();
        event(id, "SITUACAO_ALTERADA", current.status(), target,
                defaulted(input.description(), "Situação atualizada"), safeMap(input.details()));
        return require(unit, id);
    }

    public List<OperationEvent> events(int unit, long operation) {
        require(unit, operation);
        return jdbc.sql("""
                SELECT id,operation,event_type,from_status,to_status,description,details::text,occurred_at
                FROM operation_events WHERE operation=:operation ORDER BY occurred_at DESC,id DESC
                """).param("operation", operation).query(this::mapEvent).list();
    }

    public byte[] reportCsv(int unit, String featureCode, String status) {
        StringBuilder csv = new StringBuilder("ID;Código;Título;Situação;Prioridade;Valor;Prazo;Atualizado em\n");
        for (OperationRecord record : list(unit, featureCode, status)) {
            csv.append(record.id()).append(';').append(record.featureCode()).append(';')
                    .append(csv(record.title())).append(';').append(record.status()).append(';')
                    .append(record.priority()).append(';').append(record.amount()).append(';')
                    .append(record.dueOn() == null ? "" : record.dueOn()).append(';')
                    .append(record.updatedAt()).append('\n');
        }
        return csv.toString().getBytes(StandardCharsets.UTF_8);
    }

    public List<Attachment> attachments(int unit, long operation) {
        require(unit, operation);
        return jdbc.sql("""
                SELECT id,operation,display_name,file_name,mime_type,size_bytes,version,updated_at
                FROM operation_attachments WHERE operation=:operation ORDER BY updated_at DESC,id DESC
                """).param("operation", operation).query(Attachment.class).list();
    }

    @Transactional
    public Attachment upload(int unit, long operation, String displayName, MultipartFile file) {
        require(unit, operation);
        validateFile(file);
        try {
            long id = jdbc.sql("""
                    INSERT INTO operation_attachments(operation,display_name,file_name,mime_type,size_bytes,content)
                    VALUES (:operation,:displayName,:fileName,:mimeType,:size,:content) RETURNING id
                    """).param("operation", operation).param("displayName", defaulted(displayName, safeFileName(file.getOriginalFilename())))
                    .param("fileName", safeFileName(file.getOriginalFilename()))
                    .param("mimeType", defaulted(file.getContentType(), "application/octet-stream"))
                    .param("size", Math.toIntExact(file.getSize())).param("content", file.getBytes())
                    .query(Long.class).single();
            event(operation, "ANEXO_INCLUIDO", "", "", "Evidência anexada", Map.of("attachment", id));
            return requireAttachment(unit, operation, id);
        } catch (IOException error) {
            throw new BusinessException("Não foi possível ler o arquivo enviado.");
        }
    }

    @Transactional
    public Attachment replaceAttachment(int unit, long operation, long attachment, MultipartFile file) {
        requireAttachment(unit, operation, attachment);
        validateFile(file);
        try {
            jdbc.sql("""
                    UPDATE operation_attachments SET file_name=:fileName,mime_type=:mimeType,size_bytes=:size,
                      content=:content,version=version+1,updated_at=now()
                    WHERE id=:id AND operation=:operation
                    """).param("fileName", safeFileName(file.getOriginalFilename()))
                    .param("mimeType", defaulted(file.getContentType(), "application/octet-stream"))
                    .param("size", Math.toIntExact(file.getSize())).param("content", file.getBytes())
                    .param("id", attachment).param("operation", operation).update();
            event(operation, "ANEXO_SUBSTITUIDO", "", "", "Nova versão do anexo", Map.of("attachment", attachment));
            return requireAttachment(unit, operation, attachment);
        } catch (IOException error) {
            throw new BusinessException("Não foi possível ler o arquivo enviado.");
        }
    }

    public StoredAttachment downloadAttachment(int unit, long operation, long attachment) {
        requireAttachment(unit, operation, attachment);
        return jdbc.sql("SELECT file_name,mime_type,content FROM operation_attachments WHERE id=:id AND operation=:operation")
                .param("id", attachment).param("operation", operation).query(StoredAttachment.class).single();
    }

    private Attachment requireAttachment(int unit, long operation, long attachment) {
        require(unit, operation);
        return jdbc.sql("""
                SELECT id,operation,display_name,file_name,mime_type,size_bytes,version,updated_at
                FROM operation_attachments WHERE id=:id AND operation=:operation
                """).param("id", attachment).param("operation", operation).query(Attachment.class).optional()
                .orElseThrow(() -> new NotFoundException("Anexo operacional não encontrado."));
    }

    private void validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new BusinessException("Selecione um arquivo.");
        if (file.getSize() > MAX_FILE_SIZE) throw new BusinessException("O arquivo deve possuir no máximo 10 MB.");
    }

    private void validate(int unit, OperationInput input) {
        if (!PRIORITIES.contains(priority(input.priority()))) throw new BusinessException("Prioridade inválida.");
        assertReference("people", input.person(), unit, "Pessoa");
        assertReference("enrollments", input.enrollment(), unit, "Matrícula");
        assertReference("classes", input.schoolClass(), unit, "Turma");
    }

    private void assertReference(String table, Integer id, int unit, String label) {
        if (id == null) return;
        boolean exists = jdbc.sql("SELECT EXISTS(SELECT 1 FROM " + table + " WHERE id=:id AND unit=:unit)")
                .param("id", id).param("unit", unit).query(Boolean.class).single();
        if (!exists) throw new BusinessException(label + " não pertence à unidade selecionada.");
    }

    private void requireFeature(String featureCode) {
        if (FeatureRegistry.find(featureCode).isEmpty()) throw new NotFoundException("Função ASU não encontrada.");
    }

    private void event(long operation, String type, String from, String to, String description,
            Map<String, Object> details) {
        jdbc.sql("""
                INSERT INTO operation_events(operation,event_type,from_status,to_status,description,details)
                VALUES (:operation,:type,:from,:to,:description,CAST(:details AS jsonb))
                """).param("operation", operation).param("type", type).param("from", from).param("to", to)
                .param("description", description).param("details", write(details)).update();
    }

    private OperationRecord mapRecord(ResultSet rs, int row) throws SQLException {
        return new OperationRecord(rs.getLong("id"), rs.getInt("unit"), rs.getString("feature_code"),
                rs.getString("title"), rs.getString("status"), rs.getString("priority"),
                integer(rs, "person"), integer(rs, "enrollment"), integer(rs, "school_class"),
                rs.getBigDecimal("amount"), rs.getObject("due_on", LocalDate.class), read(rs.getString("data")),
                rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class));
    }

    private OperationEvent mapEvent(ResultSet rs, int row) throws SQLException {
        return new OperationEvent(rs.getLong("id"), rs.getLong("operation"), rs.getString("event_type"),
                rs.getString("from_status"), rs.getString("to_status"), rs.getString("description"),
                read(rs.getString("details")), rs.getObject("occurred_at", OffsetDateTime.class));
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> read(String value) {
        try { return value == null ? Map.of() : json.readValue(value, Map.class); }
        catch (JacksonException error) { throw new BusinessException("Dados operacionais inválidos."); }
    }
    private String write(Map<String, Object> value) {
        try { return json.writeValueAsString(safeMap(value)); }
        catch (JacksonException error) { throw new BusinessException("Não foi possível salvar os dados operacionais."); }
    }
    private static Integer integer(ResultSet rs, String column) throws SQLException {
        int value = rs.getInt(column); return rs.wasNull() ? null : value;
    }
    private static Map<String, Object> safeMap(Map<String, Object> value) { return value == null ? Map.of() : value; }
    private static BigDecimal money(BigDecimal value) { return value == null ? BigDecimal.ZERO : value; }
    private static String priority(String value) { return clean(value).isEmpty() ? "NORMAL" : clean(value).toUpperCase(); }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private static String defaulted(String value, String fallback) { return clean(value).isEmpty() ? fallback : clean(value); }
    private static String csv(String value) { return '"' + clean(value).replace("\"", "\"\"") + '"'; }
    private static String safeFileName(String value) {
        String result = defaulted(value, "arquivo.bin").replace('\\', '_').replace('/', '_');
        return result.length() > 180 ? result.substring(result.length() - 180) : result;
    }
}
