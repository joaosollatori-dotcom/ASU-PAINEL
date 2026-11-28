package br.com.asu.painel.enrollment;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import java.io.IOException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class StudentOperationsService {
    static final int MAX_FILE_SIZE = 10 * 1024 * 1024;
    private static final List<String> DOCUMENT_STATUSES =
            List.of("Pendente", "Entregue", "Validado", "Devolvido", "Rejeitado", "Arquivado");
    private static final List<String> UNIFORM_STATUSES =
            List.of("Solicitado", "Separado", "Entregue", "Devolvido", "Cancelado");

    private final JdbcClient jdbc;
    private final StudentService students;

    public StudentOperationsService(JdbcClient jdbc, StudentService students) {
        this.jdbc = jdbc;
        this.students = students;
    }

    public record RequiredDocument(int id, int unit, String name, String appliesTo,
            boolean required, boolean active, String notes) {}
    public record RequiredDocumentInput(@NotBlank String name, @NotBlank String appliesTo,
            boolean required, boolean active, String notes) {}

    public record Document(long id, int unit, int student, Integer enrollment, String documentType,
            String displayName, String fileName, String mimeType, int sizeBytes, int version,
            String status, LocalDate receivedOn, LocalDate returnedOn, String notes,
            OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
    public record DocumentInput(@NotBlank String documentType, @NotBlank String displayName,
            @NotBlank String status, LocalDate returnedOn, String notes, Integer enrollment) {}
    public record StoredFile(String fileName, String mimeType, byte[] content) {}

    public record UniformRequest(long id, int unit, int student, String studentName, Integer enrollment,
            String item, String size, int quantity, String status, LocalDate requestedOn,
            LocalDate deliveredOn, LocalDate returnedOn, String conditionOnReturn, String notes,
            OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
    public record UniformInput(@NotBlank String item, @NotBlank String size,
            @Min(1) @Max(20) int quantity, Integer enrollment, String notes) {}
    public record UniformStatusInput(@NotBlank String status, String conditionOnReturn, String notes) {}

    public List<RequiredDocument> requiredDocuments(int unit) {
        return jdbc.sql("""
                SELECT id,unit,name,applies_to appliesTo,required,active,notes
                FROM required_documents WHERE unit=:unit ORDER BY applies_to,name
                """).param("unit", unit).query(RequiredDocument.class).list();
    }

    @Transactional
    public RequiredDocument createRequiredDocument(int unit, RequiredDocumentInput input) {
        validateAppliesTo(input.appliesTo());
        int id = jdbc.sql("""
                INSERT INTO required_documents(unit,name,applies_to,required,active,notes)
                VALUES (:unit,:name,:appliesTo,:required,:active,:notes) RETURNING id
                """).param("unit", unit).param("name", input.name().trim())
                .param("appliesTo", input.appliesTo()).param("required", input.required())
                .param("active", input.active()).param("notes", clean(input.notes()))
                .query(Integer.class).single();
        return requiredDocument(unit, id);
    }

    @Transactional
    public RequiredDocument updateRequiredDocument(int unit, int id, RequiredDocumentInput input) {
        requiredDocument(unit, id);
        validateAppliesTo(input.appliesTo());
        jdbc.sql("""
                UPDATE required_documents SET name=:name,applies_to=:appliesTo,required=:required,
                  active=:active,notes=:notes WHERE unit=:unit AND id=:id
                """).param("name", input.name().trim()).param("appliesTo", input.appliesTo())
                .param("required", input.required()).param("active", input.active())
                .param("notes", clean(input.notes())).param("unit", unit).param("id", id).update();
        return requiredDocument(unit, id);
    }

    private RequiredDocument requiredDocument(int unit, int id) {
        return jdbc.sql("""
                SELECT id,unit,name,applies_to appliesTo,required,active,notes
                FROM required_documents WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).query(RequiredDocument.class).optional()
                .orElseThrow(() -> new NotFoundException("Tipo de documento não encontrado."));
    }

    public List<Document> documents(int unit, int student) {
        students.require(unit, student);
        return jdbc.sql("""
                SELECT id,unit,student,enrollment,document_type documentType,display_name displayName,
                  file_name fileName,mime_type mimeType,size_bytes sizeBytes,version,status,
                  received_on receivedOn,returned_on returnedOn,notes,created_at createdAt,updated_at updatedAt
                FROM student_documents WHERE unit=:unit AND student=:student ORDER BY updated_at DESC,id DESC
                """).param("unit", unit).param("student", student).query(Document.class).list();
    }

    @Transactional
    public Document upload(int unit, int student, DocumentInput input, MultipartFile file) {
        students.require(unit, student);
        validateDocument(input, file);
        try {
            long id = jdbc.sql("""
                    INSERT INTO student_documents(unit,student,enrollment,document_type,display_name,file_name,
                      mime_type,size_bytes,content,status,returned_on,notes)
                    VALUES (:unit,:student,:enrollment,:type,:displayName,:fileName,:mimeType,:size,:content,
                      :status,:returnedOn,:notes) RETURNING id
                    """).param("unit", unit).param("student", student).param("enrollment", input.enrollment())
                    .param("type", input.documentType().trim()).param("displayName", input.displayName().trim())
                    .param("fileName", safeFileName(file.getOriginalFilename()))
                    .param("mimeType", defaulted(file.getContentType(), "application/octet-stream"))
                    .param("size", Math.toIntExact(file.getSize())).param("content", file.getBytes())
                    .param("status", input.status()).param("returnedOn", input.returnedOn())
                    .param("notes", clean(input.notes())).query(Long.class).single();
            return requireDocument(unit, student, id);
        } catch (IOException error) {
            throw new BusinessException("Não foi possível ler o arquivo enviado.");
        }
    }

    @Transactional
    public Document updateDocument(int unit, int student, long documentId, DocumentInput input) {
        Document current = requireDocument(unit, student, documentId);
        validateDocumentStatus(input.status());
        jdbc.sql("""
                UPDATE student_documents SET enrollment=:enrollment,document_type=:type,
                  display_name=:displayName,status=:status,returned_on=:returnedOn,notes=:notes,updated_at=now()
                WHERE id=:id AND unit=:unit AND student=:student
                """).param("enrollment", input.enrollment() == null ? current.enrollment() : input.enrollment()).param("type", input.documentType().trim())
                .param("displayName", input.displayName().trim()).param("status", input.status())
                .param("returnedOn", input.returnedOn() == null ? current.returnedOn() : input.returnedOn()).param("notes", input.notes() == null ? current.notes() : clean(input.notes()))
                .param("id", documentId).param("unit", unit).param("student", student).update();
        return requireDocument(unit, student, documentId);
    }

    @Transactional
    public Document replaceFile(int unit, int student, long documentId, MultipartFile file) {
        requireDocument(unit, student, documentId);
        validateFile(file);
        jdbc.sql("SELECT id FROM student_documents WHERE id=:id AND unit=:unit AND student=:student FOR UPDATE")
                .param("id", documentId).param("unit", unit).param("student", student).query(Long.class).single();
        jdbc.sql("INSERT INTO student_document_versions(document,version,file_name,mime_type,size_bytes,content) SELECT id,version,file_name,mime_type,size_bytes,content FROM student_documents WHERE id=:id")
                .param("id", documentId).update();
        try {
            jdbc.sql("""
                    UPDATE student_documents SET file_name=:fileName,mime_type=:mimeType,size_bytes=:size,
                      content=:content,version=version+1,updated_at=now()
                    WHERE id=:id AND unit=:unit AND student=:student
                    """).param("fileName", safeFileName(file.getOriginalFilename()))
                    .param("mimeType", defaulted(file.getContentType(), "application/octet-stream"))
                    .param("size", Math.toIntExact(file.getSize())).param("content", file.getBytes())
                    .param("id", documentId).param("unit", unit).param("student", student).update();
            return requireDocument(unit, student, documentId);
        } catch (IOException error) {
            throw new BusinessException("Não foi possível ler o arquivo enviado.");
        }
    }

    public StoredFile download(int unit, int student, long documentId) {
        requireDocument(unit, student, documentId);
        return jdbc.sql("""
                SELECT file_name fileName,mime_type mimeType,content
                FROM student_documents WHERE id=:id AND unit=:unit AND student=:student
                """).param("id", documentId).param("unit", unit).param("student", student)
                .query(StoredFile.class).single();
    }

    public record FileVersion(int version, String fileName, int sizeBytes, OffsetDateTime archivedAt) {}
    public List<FileVersion> versions(int unit, int student, long documentId) {
        requireDocument(unit, student, documentId);
        return jdbc.sql("SELECT version,file_name fileName,size_bytes sizeBytes,archived_at archivedAt FROM student_document_versions WHERE document=:id ORDER BY version DESC")
                .param("id", documentId).query(FileVersion.class).list();
    }
    public StoredFile downloadVersion(int unit, int student, long documentId, int version) {
        requireDocument(unit, student, documentId);
        return jdbc.sql("SELECT file_name fileName,mime_type mimeType,content FROM student_document_versions WHERE document=:id AND version=:version")
                .param("id", documentId).param("version", version).query(StoredFile.class).optional()
                .orElseThrow(() -> new NotFoundException("Versão não encontrada."));
    }

    private Document requireDocument(int unit, int student, long id) {
        return jdbc.sql("""
                SELECT id,unit,student,enrollment,document_type documentType,display_name displayName,
                  file_name fileName,mime_type mimeType,size_bytes sizeBytes,version,status,
                  received_on receivedOn,returned_on returnedOn,notes,created_at createdAt,updated_at updatedAt
                FROM student_documents WHERE id=:id AND unit=:unit AND student=:student
                """).param("id", id).param("unit", unit).param("student", student)
                .query(Document.class).optional()
                .orElseThrow(() -> new NotFoundException("Documento do aluno não encontrado."));
    }

    public List<UniformRequest> uniforms(int unit, Integer student) {
        String select = """
                SELECT u.id,u.unit,u.student,p.name studentName,u.enrollment,u.item,u.size,u.quantity,u.status,
                  u.requested_on requestedOn,u.delivered_on deliveredOn,u.returned_on returnedOn,
                  u.condition_on_return conditionOnReturn,u.notes,u.created_at createdAt,u.updated_at updatedAt
                FROM uniform_requests u JOIN people p ON p.id=u.student WHERE u.unit=:unit
                """;
        if (student == null) return jdbc.sql(select + " ORDER BY u.requested_on DESC,u.id DESC")
                .param("unit", unit).query(UniformRequest.class).list();
        students.require(unit, student);
        return jdbc.sql(select + " AND u.student=:student ORDER BY u.requested_on DESC,u.id DESC")
                .param("unit", unit).param("student", student).query(UniformRequest.class).list();
    }

    @Transactional
    public UniformRequest requestUniform(int unit, int student, UniformInput input) {
        students.require(unit, student);
        long id = jdbc.sql("""
                INSERT INTO uniform_requests(unit,student,enrollment,item,size,quantity,notes)
                VALUES (:unit,:student,:enrollment,:item,:size,:quantity,:notes) RETURNING id
                """).param("unit", unit).param("student", student).param("enrollment", input.enrollment())
                .param("item", input.item().trim()).param("size", input.size().trim())
                .param("quantity", input.quantity()).param("notes", clean(input.notes()))
                .query(Long.class).single();
        return requireUniform(unit, id);
    }

    @Transactional
    public UniformRequest updateUniformStatus(int unit, long id, UniformStatusInput input) {
        UniformRequest current = requireUniform(unit, id);
        if (!UNIFORM_STATUSES.contains(input.status())) throw new BusinessException("Situação de uniforme inválida.");
        LocalDate delivered = "Entregue".equals(input.status()) ? LocalDate.now() : current.deliveredOn();
        LocalDate returned = "Devolvido".equals(input.status()) ? LocalDate.now() : current.returnedOn();
        jdbc.sql("""
                UPDATE uniform_requests SET status=:status,delivered_on=:delivered,returned_on=:returned,
                  condition_on_return=:condition,notes=:notes,updated_at=now() WHERE unit=:unit AND id=:id
                """).param("status", input.status()).param("delivered", delivered).param("returned", returned)
                .param("condition", clean(input.conditionOnReturn()))
                .param("notes", clean(input.notes()).isEmpty() ? current.notes() : clean(input.notes()))
                .param("unit", unit).param("id", id).update();
        return requireUniform(unit, id);
    }

    private UniformRequest requireUniform(int unit, long id) {
        return jdbc.sql("""
                SELECT u.id,u.unit,u.student,p.name studentName,u.enrollment,u.item,u.size,u.quantity,u.status,
                  u.requested_on requestedOn,u.delivered_on deliveredOn,u.returned_on returnedOn,
                  u.condition_on_return conditionOnReturn,u.notes,u.created_at createdAt,u.updated_at updatedAt
                FROM uniform_requests u JOIN people p ON p.id=u.student WHERE u.unit=:unit AND u.id=:id
                """).param("unit", unit).param("id", id).query(UniformRequest.class).optional()
                .orElseThrow(() -> new NotFoundException("Solicitação de uniforme não encontrada."));
    }

    private void validateDocument(DocumentInput input, MultipartFile file) {
        validateDocumentStatus(input.status());
        validateFile(file);
    }
    private void validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new BusinessException("Selecione um arquivo.");
        if (file.getSize() > MAX_FILE_SIZE) throw new BusinessException("O arquivo deve possuir no máximo 10 MB.");
    }
    private void validateDocumentStatus(String status) {
        if (!DOCUMENT_STATUSES.contains(status)) throw new BusinessException("Situação de documento inválida.");
    }
    private void validateAppliesTo(String value) {
        if (!List.of("Aluno", "Responsável", "Matrícula").contains(value))
            throw new BusinessException("Aplicação do documento inválida.");
    }
    private static String safeFileName(String value) {
        String result = defaulted(value, "documento.bin").replace('\\', '_').replace('/', '_');
        return result.length() > 180 ? result.substring(result.length() - 180) : result;
    }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private static String defaulted(String value, String fallback) { return clean(value).isEmpty() ? fallback : clean(value); }
}
