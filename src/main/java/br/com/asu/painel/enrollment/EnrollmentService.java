package br.com.asu.painel.enrollment;

import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EnrollmentService {
    private final JdbcClient jdbc;
    private final NetworkService network;
    private final AcademicService academic;
    public EnrollmentService(JdbcClient jdbc, NetworkService network, AcademicService academic) {
        this.jdbc = jdbc; this.network = network; this.academic = academic;
    }

    public record Enrollment(int id, int unit, int student, String studentName, int schoolClass, String className,
            int year, String yearName, String origin, String status, Integer previous, Long application,
            String notes, String financialStatus, String documentStatus, LocalDate enrolledOn, OffsetDateTime updatedAt) {}
    public record EnrollmentInput(@NotNull Integer student, @NotNull Integer schoolClass, @NotBlank String origin) {}
    public record EnrollmentUpdateInput(@NotNull Integer schoolClass, @NotBlank String origin,
            @NotBlank String status, String notes, String financialStatus,
            @NotBlank String documentStatus) {}
    public record TransferInput(@NotNull Integer destinationUnit, @NotNull Integer destinationClass) {}
    public record ReenrollmentInput(@NotNull Integer destinationClass) {}
    public record CloseYearInput(@NotNull Integer year) {}
    public record CloseYearResult(int closed) {}
    public record HistoryBulkInput(@NotNull Integer year, @NotNull Integer schoolClass,
            @NotNull List<Integer> students) {}
    public record HistoryBulkResult(int created, int skipped) {}
    public record Event(long id, String eventType, String description, String details, OffsetDateTime occurredAt) {}

    public List<Enrollment> list(int unit, String status) {
        network.requireUnit(unit);
        String sql = """
                SELECT e.id,e.unit,e.student,p.name studentName,e.class schoolClass,c.name className,
                       e.year,y.name yearName,e.origin,e.status,e.previous,e.application,e.notes,
                       e.financial_status financialStatus,e.document_status documentStatus,
                       e.enrolled_on enrolledOn,e.updated_at updatedAt
                FROM enrollments e JOIN people p ON p.id=e.student JOIN classes c ON c.id=e.class JOIN years y ON y.id=e.year
                WHERE e.unit=:unit
                """;
        if (clean(status).isEmpty()) return jdbc.sql(sql + " ORDER BY y.name DESC,p.name")
                .param("unit", unit).query(Enrollment.class).list();
        return jdbc.sql(sql + " AND e.status=:status ORDER BY y.name DESC,p.name")
                .param("unit", unit).param("status", clean(status)).query(Enrollment.class).list();
    }

    public Enrollment require(int unit, int id) {
        return list(unit, "").stream().filter(item -> item.id() == id).findFirst()
                .orElseThrow(() -> new NotFoundException("Matrícula não encontrada."));
    }

    public List<Enrollment> reenrollments(int unit) {
        return list(unit, "").stream().filter(item -> item.previous() != null).toList();
    }

    @Transactional
    public CloseYearResult closeYear(int unit, CloseYearInput input) {
        AcademicService.AcademicYear year = academic.year(unit, input.year());
        List<Enrollment> active = list(unit, "Ativa").stream()
                .filter(item -> item.year() == year.id()).toList();
        for (Enrollment item : active) {
            jdbc.sql("UPDATE enrollments SET status='Concluída',updated_at=now() WHERE id=:id AND unit=:unit")
                    .param("id", item.id()).param("unit", unit).update();
            event(unit, item.id(), item.student(), "ANO_ENCERRADO",
                    "Matrícula concluída no encerramento do ano letivo " + year.name() + ".");
        }
        return new CloseYearResult(active.size());
    }

    @Transactional
    public HistoryBulkResult recordHistory(int unit, HistoryBulkInput input) {
        AcademicService.SchoolClass target = academic.schoolClass(unit, input.schoolClass());
        if (target.year() != input.year())
            throw new BusinessException("A turma deve pertencer ao ano selecionado.");
        if (input.students().isEmpty())
            throw new BusinessException("Selecione ao menos um participante.");
        int created = 0, skipped = 0;
        for (Integer student : input.students()) {
            assertStudent(unit, student);
            boolean exists = jdbc.sql("""
                    SELECT EXISTS(SELECT 1 FROM enrollments
                    WHERE unit=:unit AND student=:student AND year=:year)
                    """).param("unit", unit).param("student", student).param("year", input.year())
                    .query(Boolean.class).single();
            if (exists) { skipped++; continue; }
            int id = jdbc.sql("""
                    INSERT INTO enrollments(unit,student,class,year,origin,status,enrolled_on)
                    VALUES (:unit,:student,:class,:year,'Histórico da unidade','Concluída',current_date)
                    RETURNING id
                    """).param("unit", unit).param("student", student).param("class", target.id())
                    .param("year", input.year()).query(Integer.class).single();
            event(unit, id, student, "MATRÍCULA_HISTÓRICA",
                    "Registro histórico do ano " + target.yearName() + ".");
            created++;
        }
        return new HistoryBulkResult(created, skipped);
    }

    @Transactional
    public Enrollment create(int unit, EnrollmentInput input) {
        AcademicService.SchoolClass schoolClass = academic.schoolClass(unit, input.schoolClass());
        assertStudent(unit, input.student());
        assertVacancy(schoolClass);
        int id = jdbc.sql("""
                INSERT INTO enrollments(unit,student,class,year,origin,status)
                VALUES (:unit,:student,:class,:year,:origin,'Ativa') RETURNING id
                """).param("unit", unit).param("student", input.student()).param("class", schoolClass.id())
                .param("year", schoolClass.year()).param("origin", input.origin().trim()).query(Integer.class).single();
        event(unit, id, input.student(), "MATRÍCULA_REGISTRADA", "Matrícula registrada com origem: " + input.origin().trim());
        return require(unit, id);
    }

    @Transactional
    public Enrollment update(int unit, int id, EnrollmentUpdateInput input) {
        Enrollment current = require(unit, id);
        AcademicService.SchoolClass target = academic.schoolClass(unit, input.schoolClass());
        if (target.year() != current.year()) throw new BusinessException("A turma deve pertencer ao ano letivo da matrícula.");
        if (target.id() != current.schoolClass()) assertVacancy(target);
        validateStatus(input.status());
        if (input.financialStatus() != null) validateFinancialStatus(input.financialStatus());
        validateDocumentStatus(input.documentStatus());
        jdbc.sql("""
                UPDATE enrollments SET class=:class,origin=:origin,status=:status,notes=:notes,
                  financial_status=:financial,document_status=:documents,updated_at=now()
                WHERE id=:id AND unit=:unit
                """).param("class", target.id()).param("origin", input.origin().trim())
                .param("status", input.status()).param("notes", input.notes() == null ? current.notes() : clean(input.notes()))
                .param("financial", input.financialStatus() == null ? current.financialStatus() : input.financialStatus()).param("documents", input.documentStatus())
                .param("id", id).param("unit", unit).update();
        event(unit, id, current.student(), "MATRÍCULA_EDITADA", "Dados da matrícula atualizados.");
        return require(unit, id);
    }

    @Transactional
    public Enrollment setStatus(int unit, int id, String status) {
        Enrollment enrollment = require(unit, id);
        validateStatus(status);
        jdbc.sql("UPDATE enrollments SET status=:status WHERE id=:id AND unit=:unit")
                .param("status", status).param("id", enrollment.id()).param("unit", unit).update();
        event(unit, id, enrollment.student(), "SITUAÇÃO_ALTERADA", "Nova situação: " + status);
        return require(unit, id);
    }

    @Transactional
    public Enrollment transferClass(int unit, int id, int destinationClass) {
        Enrollment source = require(unit, id);
        if (!"Ativa".equals(source.status())) throw new BusinessException("Somente matrícula ativa pode trocar de turma.");
        AcademicService.SchoolClass target = academic.schoolClass(unit, destinationClass);
        if (target.year() != source.year()) throw new BusinessException("A turma de destino deve pertencer ao mesmo ano letivo.");
        assertVacancy(target);
        jdbc.sql("UPDATE enrollments SET class=:class WHERE id=:id AND unit=:unit")
                .param("class", destinationClass).param("id", id).param("unit", unit).update();
        event(unit, id, source.student(), "TRANSFERÊNCIA_DE_TURMA", source.className() + " → " + target.name());
        return require(unit, id);
    }

    @Transactional
    public Enrollment reenroll(int unit, int id, ReenrollmentInput input) {
        Enrollment source = require(unit, id);
        AcademicService.SchoolClass target = academic.schoolClass(unit, input.destinationClass());
        if (!"Ativa".equals(source.status())) throw new BusinessException("Selecione uma inscrição ativa.");
        if (target.year() == source.year()) throw new BusinessException("A rematrícula exige outro período. Para o mesmo período, use transferência de turma.");
        assertVacancy(target);
        int newId = jdbc.sql("""
                INSERT INTO enrollments(unit,student,class,year,origin,status,previous)
                VALUES (:unit,:student,:class,:year,'Rematrícula','Ativa',:previous) RETURNING id
                """).param("unit", unit).param("student", source.student()).param("class", target.id()).param("year", target.year())
                .param("previous", source.id()).query(Integer.class).single();
        event(unit, newId, source.student(), "REMATRÍCULA_REALIZADA", "Matrícula anterior: " + source.id());
        return require(unit, newId);
    }

    @Transactional
    public Enrollment undoReenrollment(int unit, int id) {
        Enrollment enrollment = require(unit, id);
        if (enrollment.previous() == null) throw new BusinessException("Esta matrícula não foi criada por rematrícula.");
        boolean hasMarks = jdbc.sql("SELECT EXISTS(SELECT 1 FROM marks WHERE enrollment=:id)")
                .param("id", id).query(Boolean.class).single();
        if (hasMarks) throw new BusinessException("Não é possível desfazer uma rematrícula que já possui lançamentos.");
        jdbc.sql("UPDATE enrollments SET status='Cancelada',notes='Rematrícula desfeita',updated_at=now() WHERE id=:id AND unit=:unit")
                .param("id", id).param("unit", unit).update();
        event(unit, id, enrollment.student(), "REMATRÍCULA_DESFEITA", "Rematrícula cancelada sem excluir o histórico.");
        return require(unit, id);
    }

    @Transactional
    public Enrollment transferUnit(int unit, int id, TransferInput input) {
        Enrollment source = require(unit, id);
        if (!"Ativa".equals(source.status())) throw new BusinessException("Somente matrícula ativa pode ser transferida.");
        if (input.destinationUnit() == unit) throw new BusinessException("Selecione outra unidade.");
        network.requireUnit(input.destinationUnit());
        AcademicService.SchoolClass target = academic.schoolClass(input.destinationUnit(), input.destinationClass());
        assertVacancy(target);
        Integer targetStudent = jdbc.sql("""
                INSERT INTO people(unit,name,category,email,phone,birth,education,contract)
                SELECT :destination,name,category,email,phone,birth,education,contract FROM people WHERE id=:student AND unit=:origin
                RETURNING id
                """).param("destination", input.destinationUnit()).param("student", source.student()).param("origin", unit)
                .query(Integer.class).single();
        copyStudentRecord(unit, source.student(), input.destinationUnit(), targetStudent);
        jdbc.sql("UPDATE enrollments SET status='Transferida' WHERE id=:id").param("id", id).update();
        int newId = jdbc.sql("""
                INSERT INTO enrollments(unit,student,class,year,origin,status,previous)
                VALUES (:unit,:student,:class,:year,:origin,'Ativa',:previous) RETURNING id
                """).param("unit", input.destinationUnit()).param("student", targetStudent).param("class", target.id())
                .param("year", target.year()).param("origin", "Transferência entre unidades").param("previous", id)
                .query(Integer.class).single();
        event(unit, id, source.student(), "TRANSFERÊNCIA_DE_UNIDADE", "Destino: unidade " + input.destinationUnit());
        event(input.destinationUnit(), newId, targetStudent, "MATRÍCULA_RECEBIDA_POR_TRANSFERÊNCIA", "Origem: unidade " + unit);
        return require(input.destinationUnit(), newId);
    }

    public List<Event> events(int unit, int enrollmentId) {
        require(unit, enrollmentId);
        return jdbc.sql("""
                SELECT id,event_type eventType,description,details::text details,occurred_at occurredAt
                FROM enrollment_events WHERE unit=:unit AND enrollment=:enrollment ORDER BY occurred_at DESC
                """).param("unit", unit).param("enrollment", enrollmentId).query(Event.class).list();
    }

    public byte[] reportCsv(int unit, String status) {
        return reportCsv(unit, status, null);
    }

    public byte[] reportCsv(int unit, String status, Integer year) {
        StringBuilder csv = new StringBuilder("ID;Aluno;Ano;Turma;Origem;Situação;Documentos;Data\n");
        for (Enrollment item : list(unit, status)) {
            if (year != null && item.year() != year) continue;
            csv.append(item.id()).append(';').append(csv(item.studentName())).append(';')
                    .append(csv(item.yearName())).append(';').append(csv(item.className())).append(';')
                    .append(csv(item.origin())).append(';').append(csv(item.status())).append(';')
                    .append(csv(item.documentStatus())).append(';')
                    .append(item.enrolledOn()).append('\n');
        }
        return csv.toString().getBytes(StandardCharsets.UTF_8);
    }

    private void copyStudentRecord(int sourceUnit, int sourceStudent, int targetUnit, int targetStudent) {
        jdbc.sql("""
                INSERT INTO student_profiles(student,unit,cpf,rg_number,rg_issuer,rg_state,rg_issued_on,
                  nationality,birth_place,gender,race_color,current_school,previous_school,postal_code,street,
                  house_number,complement,district,city,state,emergency_contact_name,emergency_contact_phone,
                  blood_type,allergies,medications,disabilities,special_needs,transport_required,notes)
                SELECT :targetStudent,:targetUnit,cpf,rg_number,rg_issuer,rg_state,rg_issued_on,nationality,
                  birth_place,gender,race_color,current_school,previous_school,postal_code,street,house_number,
                  complement,district,city,state,emergency_contact_name,emergency_contact_phone,blood_type,
                  allergies,medications,disabilities,special_needs,transport_required,notes
                FROM student_profiles WHERE unit=:sourceUnit AND student=:sourceStudent
                """).param("targetStudent", targetStudent).param("targetUnit", targetUnit)
                .param("sourceUnit", sourceUnit).param("sourceStudent", sourceStudent).update();

        List<Map<String, Object>> guardians = jdbc.sql("""
                SELECT g.guardian,g.relationship,g.legal_responsible,g.financial_responsible,
                  g.authorized_pickup,g.lives_with_student,g.priority,g.notes
                FROM guardians g WHERE g.unit=:unit AND g.student=:student
                """).param("unit", sourceUnit).param("student", sourceStudent).query().listOfRows();
        for (Map<String, Object> link : guardians) {
            int sourceGuardian = ((Number) link.get("guardian")).intValue();
            int targetGuardian = jdbc.sql("""
                    INSERT INTO people(unit,name,category,email,phone,birth,education,contract)
                    SELECT :targetUnit,name,category,email,phone,birth,education,contract FROM people WHERE id=:guardian
                    RETURNING id
                    """).param("targetUnit", targetUnit).param("guardian", sourceGuardian).query(Integer.class).single();
            jdbc.sql("""
                    INSERT INTO guardian_profiles(guardian,unit,cpf,rg_number,occupation,workplace,postal_code,
                      street,house_number,complement,district,city,state)
                    SELECT :targetGuardian,:targetUnit,cpf,rg_number,occupation,workplace,postal_code,street,
                      house_number,complement,district,city,state FROM guardian_profiles WHERE guardian=:sourceGuardian
                    """).param("targetGuardian", targetGuardian).param("targetUnit", targetUnit)
                    .param("sourceGuardian", sourceGuardian).update();
            jdbc.sql("""
                    INSERT INTO guardians(unit,student,guardian,relationship,legal_responsible,financial_responsible,
                      authorized_pickup,lives_with_student,priority,notes)
                    VALUES (:unit,:student,:guardian,:relationship,:legal,:financial,:pickup,:lives,:priority,:notes)
                    """).param("unit", targetUnit).param("student", targetStudent).param("guardian", targetGuardian)
                    .param("relationship", link.get("relationship")).param("legal", link.get("legal_responsible"))
                    .param("financial", link.get("financial_responsible")).param("pickup", link.get("authorized_pickup"))
                    .param("lives", link.get("lives_with_student")).param("priority", link.get("priority"))
                    .param("notes", link.get("notes")).update();
        }
        jdbc.sql("""
                INSERT INTO student_documents(unit,student,document_type,display_name,file_name,mime_type,
                  size_bytes,content,version,status,received_on,returned_on,notes)
                SELECT :targetUnit,:targetStudent,document_type,display_name,file_name,mime_type,size_bytes,
                  content,version,status,received_on,returned_on,notes FROM student_documents
                WHERE unit=:sourceUnit AND student=:sourceStudent AND status<>'Arquivado'
                """).param("targetUnit", targetUnit).param("targetStudent", targetStudent)
                .param("sourceUnit", sourceUnit).param("sourceStudent", sourceStudent).update();
    }

    private void event(int unit, int enrollment, int student, String type, String description) {
        jdbc.sql("""
                INSERT INTO enrollment_events(unit,enrollment,student,event_type,description)
                VALUES (:unit,:enrollment,:student,:type,:description)
                """).param("unit", unit).param("enrollment", enrollment).param("student", student)
                .param("type", type).param("description", description).update();
    }

    private static void validateStatus(String status) {
        if (!List.of("Ativa", "Cancelada", "Transferida", "Evadida", "Concluída", "Trancada").contains(status))
            throw new BusinessException("Situação de matrícula inválida.");
    }
    private static void validateFinancialStatus(String status) {
        if (!List.of("Não informado", "Pendente", "Aprovado", "Isento").contains(status))
            throw new BusinessException("Situação financeira inválida.");
    }
    private static void validateDocumentStatus(String status) {
        if (!List.of("Pendente", "Incompleto", "Completo", "Validado").contains(status))
            throw new BusinessException("Situação documental inválida.");
    }
    private static String csv(String value) { return '"' + clean(value).replace("\"", "\"\"") + '"'; }

    private void assertStudent(int unit, int student) {
        boolean valid = jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE id=:student AND unit=:unit AND (category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=people.id AND pr.role='Aluno')))")
                .param("student", student).param("unit", unit).query(Boolean.class).single();
        if (!valid) throw new BusinessException("Aluno inválido para esta unidade.");
    }

    private void assertVacancy(AcademicService.SchoolClass target) {
        if (target.available() <= 0) throw new BusinessException("Não há vaga disponível na turma de destino.");
    }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
