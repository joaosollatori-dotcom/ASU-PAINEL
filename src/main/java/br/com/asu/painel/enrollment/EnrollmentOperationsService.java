package br.com.asu.painel.enrollment;

import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EnrollmentOperationsService {
    private static final List<String> APPLICATION_STATUSES =
            List.of("Recebida", "Em análise", "Deferida", "Indeferida", "Cancelada");
    private static final List<String> PHASE_TYPES =
            List.of("Cadastro", "Documentos", "Análise", "Enturmação", "Conclusão");

    private final JdbcClient jdbc;
    private final AcademicService academic;
    private final StudentService students;
    private final EnrollmentService enrollments;
    private final ObjectMapper json;

    public EnrollmentOperationsService(JdbcClient jdbc, AcademicService academic, StudentService students,
            EnrollmentService enrollments, ObjectMapper json) {
        this.jdbc = jdbc;
        this.academic = academic;
        this.students = students;
        this.enrollments = enrollments;
        this.json = json;
    }

    public record Settings(int unit, int year, boolean portalEnabled, boolean reenrollmentEnabled,
            boolean financialStageRequired, boolean documentsRequiredBeforeApproval,
            String instructions, String terms, OffsetDateTime updatedAt) {}
    public record SettingsInput(boolean portalEnabled, boolean reenrollmentEnabled,
            boolean financialStageRequired, boolean documentsRequiredBeforeApproval,
            String instructions, String terms) {}

    public record Phase(int id, int unit, int year, String name, String phaseType,
            int position, boolean required, boolean active) {}
    public record PhaseInput(@NotBlank String name, @NotBlank String phaseType,
            @Min(1) int position, boolean required, boolean active) {}

    public record Application(long id, UUID token, int unit, int year, String yearName,
            Integer desiredClass, String desiredClassName, String kind, String studentName,
            LocalDate birthDate, String cpf, String currentSchool, String guardianName,
            String guardianRelationship, String guardianPhone, String guardianEmail,
            String origin, String status, String formData, String reviewNotes,
            OffsetDateTime submittedAt, OffsetDateTime reviewedAt,
            Integer createdStudent, Integer createdEnrollment, Integer student) {}
    public record ApplicationInput(@NotNull Integer year, Integer desiredClass,
            @NotBlank String kind, String origin, @Valid @NotNull StudentService.StudentInput student) {}
    public record ApplicationStatusInput(@NotBlank String status, String reviewNotes) {}
    public record ConvertApplicationInput(@NotNull Integer schoolClass, String origin) {}

    public record Invitation(long id, int unit, int enrollment, String studentName, Integer guardian,
            String guardianName, String guardianEmail, String guardianPhone, UUID token, String channel,
            Integer destinationClass, String destinationClassName, String status,
            OffsetDateTime expiresAt, OffsetDateTime sentAt, OffsetDateTime acceptedAt,
            OffsetDateTime createdAt) {}
    public record InvitationInput(Integer guardian, @NotBlank String channel,
            Integer destinationClass, Integer validDays) {}
    public record AcceptInvitationInput(Integer destinationClass) {}

    public Settings settings(int unit, int year) {
        academic.year(unit, year);
        return jdbc.sql("""
                SELECT unit,year,portal_enabled portalEnabled,reenrollment_enabled reenrollmentEnabled,
                  financial_stage_required financialStageRequired,
                  documents_required_before_approval documentsRequiredBeforeApproval,
                  instructions,terms,updated_at updatedAt
                FROM enrollment_settings WHERE unit=:unit AND year=:year
                """).param("unit", unit).param("year", year).query(Settings.class).optional()
                .orElse(new Settings(unit, year, false, false, false, false, "", "", null));
    }

    @Transactional
    public Settings saveSettings(int unit, int year, SettingsInput input) {
        academic.year(unit, year);
        jdbc.sql("""
                INSERT INTO enrollment_settings(unit,year,portal_enabled,reenrollment_enabled,
                  financial_stage_required,documents_required_before_approval,instructions,terms)
                VALUES (:unit,:year,:portal,:reenrollment,:financial,:documents,:instructions,:terms)
                ON CONFLICT (unit,year) DO UPDATE SET portal_enabled=excluded.portal_enabled,
                  reenrollment_enabled=excluded.reenrollment_enabled,
                  financial_stage_required=excluded.financial_stage_required,
                  documents_required_before_approval=excluded.documents_required_before_approval,
                  instructions=excluded.instructions,terms=excluded.terms,updated_at=now()
                """).param("unit", unit).param("year", year).param("portal", input.portalEnabled())
                .param("reenrollment", input.reenrollmentEnabled()).param("financial", false)
                .param("documents", input.documentsRequiredBeforeApproval())
                .param("instructions", clean(input.instructions())).param("terms", clean(input.terms())).update();
        return settings(unit, year);
    }

    public List<Phase> phases(int unit, int year) {
        academic.year(unit, year);
        return jdbc.sql("""
                SELECT id,unit,year,name,phase_type phaseType,position,required,active
                FROM enrollment_phases WHERE unit=:unit AND year=:year ORDER BY position
                """).param("unit", unit).param("year", year).query(Phase.class).list();
    }

    @Transactional
    public Phase createPhase(int unit, int year, PhaseInput input) {
        academic.year(unit, year); validatePhase(input);
        int id = jdbc.sql("""
                INSERT INTO enrollment_phases(unit,year,name,phase_type,position,required,active)
                VALUES (:unit,:year,:name,:type,:position,:required,:active) RETURNING id
                """).param("unit", unit).param("year", year).param("name", input.name().trim())
                .param("type", input.phaseType()).param("position", input.position())
                .param("required", input.required()).param("active", input.active()).query(Integer.class).single();
        return phase(unit, year, id);
    }

    @Transactional
    public Phase updatePhase(int unit, int year, int id, PhaseInput input) {
        phase(unit, year, id); validatePhase(input);
        jdbc.sql("""
                UPDATE enrollment_phases SET name=:name,phase_type=:type,position=:position,
                  required=:required,active=:active WHERE id=:id AND unit=:unit AND year=:year
                """).param("name", input.name().trim()).param("type", input.phaseType())
                .param("position", input.position()).param("required", input.required())
                .param("active", input.active()).param("id", id).param("unit", unit).param("year", year).update();
        return phase(unit, year, id);
    }

    @Transactional
    public void deletePhase(int unit, int year, int id) {
        phase(unit, year, id);
        jdbc.sql("DELETE FROM enrollment_phases WHERE id=:id AND unit=:unit AND year=:year")
                .param("id", id).param("unit", unit).param("year", year).update();
    }

    private Phase phase(int unit, int year, int id) {
        return jdbc.sql("""
                SELECT id,unit,year,name,phase_type phaseType,position,required,active
                FROM enrollment_phases WHERE id=:id AND unit=:unit AND year=:year
                """).param("id", id).param("unit", unit).param("year", year).query(Phase.class).optional()
                .orElseThrow(() -> new NotFoundException("Fase de matrícula não encontrada."));
    }

    public List<Application> applications(int unit, String status) {
        String sql = """
                SELECT a.id,a.token,a.unit,a.year,y.name yearName,a.desired_class desiredClass,
                  coalesce(c.name,'') desiredClassName,a.kind,a.student_name studentName,a.birth_date birthDate,
                  a.cpf,a.current_school currentSchool,a.guardian_name guardianName,
                  a.guardian_relationship guardianRelationship,a.guardian_phone guardianPhone,
                  a.guardian_email guardianEmail,a.origin,a.status,a.form_data::text formData,
                  a.review_notes reviewNotes,a.submitted_at submittedAt,a.reviewed_at reviewedAt,
                  a.created_student createdStudent,a.created_enrollment createdEnrollment,a.student student
                FROM enrollment_applications a JOIN years y ON y.id=a.year
                LEFT JOIN classes c ON c.id=a.desired_class WHERE a.unit=:unit
                """;
        if (clean(status).isEmpty()) return jdbc.sql(sql + " ORDER BY a.submitted_at DESC")
                .param("unit", unit).query(Application.class).list();
        return jdbc.sql(sql + " AND a.status=:status ORDER BY a.submitted_at DESC")
                .param("unit", unit).param("status", status).query(Application.class).list();
    }

    public Application requireApplication(int unit, long id) {
        return applications(unit, "").stream().filter(item -> item.id() == id).findFirst()
                .orElseThrow(() -> new NotFoundException("Inscrição de matrícula não encontrada."));
    }

    @Transactional
    public Application createApplication(int unit, ApplicationInput input) {
        academic.year(unit, input.year());
        Settings configured = settings(unit, input.year());
        if (!configured.portalEnabled()) throw new BusinessException("O portal de inscrições está fechado neste período.");
        if ("Rematrícula".equals(input.kind()) && !configured.reenrollmentEnabled()) throw new BusinessException("A rematrícula está fechada neste período.");
        if (input.desiredClass() != null) {
            AcademicService.SchoolClass target = academic.schoolClass(unit, input.desiredClass());
            if (target.year() != input.year()) throw new BusinessException("Turma e ano letivo não correspondem.");
        }
        if (!List.of("Nova matrícula", "Rematrícula").contains(input.kind()))
            throw new BusinessException("Tipo de inscrição inválido.");
        if (input.student().birth() == null) throw new BusinessException("Informe a data de nascimento do aluno.");
        String cpfDigits = clean(input.student().cpf()).replaceAll("\\D", "");
        if (!cpfDigits.isEmpty() && !StudentService.validCpf(cpfDigits))
            throw new BusinessException("CPF do aluno inválido.");
        StudentService.GuardianInput guardian = primaryGuardian(input.student());
        if (guardian == null || clean(guardian.name()).isEmpty())
            throw new BusinessException("Informe ao menos um responsável pelo aluno.");
        try {
            long id = jdbc.sql("""
                    INSERT INTO enrollment_applications(unit,year,desired_class,kind,student_name,birth_date,
                      cpf,current_school,guardian_name,guardian_relationship,guardian_phone,guardian_email,
                      origin,form_data)
                    VALUES (:unit,:year,:class,:kind,:studentName,:birthDate,:cpf,:school,:guardianName,
                      :relationship,:guardianPhone,:guardianEmail,:origin,CAST(:formData AS jsonb)) RETURNING id
                    """).param("unit", unit).param("year", input.year()).param("class", input.desiredClass())
                    .param("kind", input.kind()).param("studentName", input.student().name().trim())
                    .param("birthDate", input.student().birth()).param("cpf", clean(input.student().cpf()))
                    .param("school", clean(input.student().currentSchool())).param("guardianName", guardian.name().trim())
                    .param("relationship", guardianRelationship(input.student(), guardian))
                    .param("guardianPhone", clean(guardian.phone())).param("guardianEmail", clean(guardian.email()))
                    .param("origin", defaulted(input.origin(), "Portal de pré-matrícula"))
                    .param("formData", json.writeValueAsString(input.student())).query(Long.class).single();
            event(unit, null, id, null, "INSCRIÇÃO_RECEBIDA", "Inscrição recebida pelo portal.");
            return requireApplication(unit, id);
        } catch (JacksonException error) {
            throw new BusinessException("Não foi possível registrar os dados da inscrição.");
        }
    }

    @Transactional
    public Application preEnroll(int unit, int studentId) {
        StudentService.StudentDetail detail = students.require(unit, studentId);
        AcademicService.AcademicYear target = nextYear(unit, studentId);
        boolean exists = jdbc.sql("""
                SELECT EXISTS(SELECT 1 FROM enrollment_applications
                WHERE unit=:unit AND year=:year AND student=:student
                  AND status NOT IN ('Cancelada','Indeferida'))
                """).param("unit", unit).param("year", target.id()).param("student", studentId)
                .query(Boolean.class).single();
        if (exists) throw new BusinessException("Este participante já possui pré-matrícula para " + target.name() + ".");
        StudentService.Student student = detail.student();
        LocalDate birth = birthDate(student.birth());
        if (birth == null) throw new BusinessException("Informe a data de nascimento antes de registrar a pré-matrícula.");
        StudentService.Guardian guardian = detail.guardians().stream().findFirst().orElse(null);
        try {
            long id = jdbc.sql("""
                    INSERT INTO enrollment_applications(unit,year,kind,student,student_name,birth_date,cpf,
                      current_school,guardian_name,guardian_relationship,guardian_phone,guardian_email,
                      origin,status,form_data)
                    VALUES (:unit,:year,'Rematrícula',:student,:studentName,:birthDate,:cpf,:school,
                      :guardianName,:relationship,:guardianPhone,:guardianEmail,
                      'Pré-matrícula na ficha do aluno','Recebida',CAST(:formData AS jsonb)) RETURNING id
                    """).param("unit", unit).param("year", target.id()).param("student", studentId)
                    .param("studentName", student.name()).param("birthDate", birth).param("cpf", clean(student.cpf()))
                    .param("school", clean(student.currentSchool()))
                    .param("guardianName", guardian == null ? "Não informado" : guardian.name())
                    .param("relationship", guardian == null ? "Responsável" : clean(guardian.relationship()))
                    .param("guardianPhone", guardian == null ? "" : clean(guardian.phone()))
                    .param("guardianEmail", guardian == null ? "" : clean(guardian.email()))
                    .param("formData", json.writeValueAsString(Map.of("studentId", studentId, "origin", "Ficha do aluno")))
                    .query(Long.class).single();
            event(unit, null, id, studentId, "PRÉ_MATRÍCULA_REGISTRADA", "Pré-matrícula para " + target.name() + ".");
            return requireApplication(unit, id);
        } catch (JacksonException error) {
            throw new BusinessException("Não foi possível registrar os dados da pré-matrícula.");
        }
    }

    private AcademicService.AcademicYear nextYear(int unit, int studentId) {
        Integer latest = jdbc.sql("""
                SELECT CAST(y.name AS integer) FROM enrollments e JOIN years y ON y.id=e.year
                WHERE e.unit=:unit AND e.student=:student AND y.name ~ '^[0-9]{4}$'
                ORDER BY CAST(y.name AS integer) DESC LIMIT 1
                """).param("unit", unit).param("student", studentId).query(Integer.class).optional().orElse(null);
        int base = Math.max(latest == null ? 0 : latest, LocalDate.now().getYear());
        String name = String.valueOf(base + 1);
        List<AcademicService.AcademicYear> years = academic.years(unit);
        return years.stream().filter(item -> name.equals(item.name())).findFirst().orElseGet(() -> {
            AcademicService.AcademicYear template = years.stream().findFirst().orElse(null);
            return academic.createYear(unit, new AcademicService.AcademicYearInput(name,
                    template == null ? 4 : template.periods(),
                    template == null ? 6 : template.minGrade(),
                    template == null ? 75 : template.minAttendance()));
        });
    }

    private static LocalDate birthDate(String value) {
        try {
            return value != null && value.matches("\\d{4}-\\d{2}-\\d{2}") ? LocalDate.parse(value) : null;
        } catch (java.time.format.DateTimeParseException error) {
            return null;
        }
    }

    public record ApplicationDocument(long id, String documentType, String status, String notes, String fileName) {}
    public List<ApplicationDocument> applicationDocuments(int unit, long id) {
        requireApplication(unit, id);
        return jdbc.sql("SELECT id,document_type documentType,status,notes,file_name fileName FROM application_documents WHERE unit=:unit AND application=:id ORDER BY id DESC")
                .param("unit", unit).param("id", id).query(ApplicationDocument.class).list();
    }
    @Transactional
    public List<ApplicationDocument> addApplicationDocument(int unit, long id, String type, String status, String notes, org.springframework.web.multipart.MultipartFile file) {
        Application application = requireApplication(unit, id);
        if (application.createdEnrollment() != null) throw new BusinessException("A inscrição já foi convertida. Use os documentos do participante.");
        if (clean(type).isEmpty() || !List.of("Entregue", "Validado", "Dispensado").contains(status)) throw new BusinessException("Documento ou situação inválida.");
        boolean waived = "Dispensado".equals(status);
        if (waived && clean(notes).isEmpty()) throw new BusinessException("Justifique a dispensa.");
        if (!waived && (file == null || file.isEmpty() || file.getSize() > StudentOperationsService.MAX_FILE_SIZE)) throw new BusinessException("Envie um arquivo de até 10 MB.");
        try {
            jdbc.sql("INSERT INTO application_documents(unit,application,document_type,status,notes,file_name,mime_type,content) VALUES (:unit,:application,:type,:status,:notes,:name,:mime,:content)")
                .param("unit", unit).param("application", id).param("type", type.trim()).param("status", status).param("notes", clean(notes))
                .param("name", waived ? null : file.getOriginalFilename()).param("mime", waived ? null : file.getContentType()).param("content", waived ? null : file.getBytes()).update();
        } catch (java.io.IOException error) { throw new BusinessException("Não foi possível ler o arquivo."); }
        return applicationDocuments(unit, id);
    }
    public StudentOperationsService.StoredFile applicationFile(int unit, long id, long document) {
        requireApplication(unit, id);
        return jdbc.sql("SELECT file_name fileName,coalesce(mime_type,'application/octet-stream') mimeType,content FROM application_documents WHERE id=:document AND unit=:unit AND application=:id AND content IS NOT NULL")
                .param("document", document).param("unit", unit).param("id", id).query(StudentOperationsService.StoredFile.class).optional()
                .orElseThrow(() -> new NotFoundException("Arquivo não encontrado."));
    }
    private void checkRequiredDocuments(int unit, Application application) {
        boolean required = settings(unit, application.year()).documentsRequiredBeforeApproval()
            || phases(unit, application.year()).stream().anyMatch(item -> item.active() && item.required() && "Documentos".equals(item.phaseType()));
        if (!required) return;
        List<String> missing = jdbc.sql("""
                SELECT r.name FROM required_documents r
                WHERE r.unit=:unit AND r.active AND r.required
                  AND NOT EXISTS(SELECT 1 FROM application_documents d
                                 WHERE d.application=:application AND d.unit=:unit
                                   AND d.document_type=r.name AND d.status IN ('Validado','Dispensado'))
                  AND (CAST(:student AS INTEGER) IS NULL OR NOT EXISTS(SELECT 1 FROM student_documents sd
                                 WHERE sd.student=CAST(:student AS INTEGER) AND sd.unit=:unit
                                   AND sd.document_type=r.name AND sd.status='Validado'))
                """).param("unit", unit).param("application", application.id())
                .param("student", application.student()).query(String.class).list();
        if (!missing.isEmpty()) throw new BusinessException("Documentos aguardando validação ou dispensa justificada: " + String.join(", ", missing));
    }

    @Transactional
    public Application updateApplicationStatus(int unit, long id, ApplicationStatusInput input) {
        Application current = requireApplication(unit, id);
        if (!APPLICATION_STATUSES.contains(input.status())) throw new BusinessException("Situação de inscrição inválida.");
        if ("Convertida".equals(current.status())) throw new BusinessException("Inscrição já convertida em matrícula.");
        if ("Deferida".equals(input.status())) checkRequiredDocuments(unit, current);
        jdbc.sql("""
                UPDATE enrollment_applications SET status=:status,review_notes=:notes,reviewed_at=now()
                WHERE id=:id AND unit=:unit
                """).param("status", input.status()).param("notes", clean(input.reviewNotes()))
                .param("id", id).param("unit", unit).update();
        event(unit, null, id, null, "INSCRIÇÃO_" + normalize(input.status()), clean(input.reviewNotes()));
        return requireApplication(unit, id);
    }

    @Transactional
    public EnrollmentService.Enrollment convertApplication(int unit, long id, ConvertApplicationInput input) {
        Application application = requireApplication(unit, id);
        if (!"Deferida".equals(application.status()))
            throw new BusinessException("Defira a inscrição antes de convertê-la em matrícula.");
        if (application.createdEnrollment() != null) throw new BusinessException("Inscrição já convertida.");
        checkRequiredDocuments(unit, application);
        if (academic.schoolClass(unit, input.schoolClass()).year() != application.year())
            throw new BusinessException("A turma deve pertencer ao período da inscrição.");
        try {
            StudentService.StudentDetail student = application.student() != null
                    ? students.require(unit, application.student())
                    : students.create(unit, json.readValue(application.formData(), StudentService.StudentInput.class));
            boolean active = jdbc.sql("""
                    SELECT EXISTS(SELECT 1 FROM enrollments
                    WHERE unit=:unit AND student=:student AND year=:year AND status='Ativa')
                    """).param("unit", unit).param("student", student.student().id())
                    .param("year", application.year()).query(Boolean.class).single();
            if (active) throw new BusinessException("Este participante já possui matrícula ativa neste período.");
            EnrollmentService.Enrollment enrollment = enrollments.create(unit,
                    new EnrollmentService.EnrollmentInput(student.student().id(), input.schoolClass(),
                            defaulted(input.origin(), application.origin())));
            jdbc.sql("""
                    UPDATE enrollment_applications SET status='Convertida',reviewed_at=now(),
                      created_student=:student,created_enrollment=:enrollment WHERE id=:id AND unit=:unit
                    """).param("student", student.student().id()).param("enrollment", enrollment.id())
                    .param("id", id).param("unit", unit).update();
            jdbc.sql("INSERT INTO student_documents(unit,student,enrollment,document_type,display_name,file_name,mime_type,size_bytes,content,status,notes) SELECT :unit,:student,:enrollment,document_type,document_type,file_name,coalesce(mime_type,'application/octet-stream'),octet_length(content),content,status,notes FROM application_documents WHERE unit=:unit AND application=:application AND content IS NOT NULL")
                .param("unit", unit).param("student", student.student().id()).param("enrollment", enrollment.id()).param("application", id).update();
            jdbc.sql("UPDATE enrollments SET application=:application WHERE id=:enrollment")
                    .param("application", id).param("enrollment", enrollment.id()).update();
            event(unit, enrollment.id(), id, student.student().id(), "INSCRIÇÃO_CONVERTIDA", "Matrícula criada a partir da inscrição.");
            return enrollments.require(unit, enrollment.id());
        } catch (JacksonException error) {
            throw new BusinessException("Os dados completos da inscrição não puderam ser lidos.");
        }
    }

    public List<Invitation> invitations(int unit, Integer enrollment) {
        String sql = """
                SELECT i.id,i.unit,i.enrollment,s.name studentName,i.guardian,coalesce(g.name,'') guardianName,
                  coalesce(g.email,'') guardianEmail,coalesce(g.phone,'') guardianPhone,i.token,i.channel,
                  i.destination_class destinationClass,coalesce(c.name,'') destinationClassName,i.status,
                  i.expires_at expiresAt,i.sent_at sentAt,i.accepted_at acceptedAt,i.created_at createdAt
                FROM reenrollment_invitations i JOIN enrollments e ON e.id=i.enrollment
                JOIN people s ON s.id=e.student LEFT JOIN people g ON g.id=i.guardian
                LEFT JOIN classes c ON c.id=i.destination_class WHERE i.unit=:unit
                """;
        if (enrollment == null) return jdbc.sql(sql + " ORDER BY i.created_at DESC")
                .param("unit", unit).query(Invitation.class).list();
        return jdbc.sql(sql + " AND i.enrollment=:enrollment ORDER BY i.created_at DESC")
                .param("unit", unit).param("enrollment", enrollment).query(Invitation.class).list();
    }

    @Transactional
    public Invitation createInvitation(int unit, int enrollmentId, InvitationInput input) {
        EnrollmentService.Enrollment enrollment = enrollments.require(unit, enrollmentId);
        if (input.destinationClass() != null) academic.schoolClass(unit, input.destinationClass());
        if (!List.of("Link", "E-mail", "WhatsApp").contains(input.channel()))
            throw new BusinessException("Canal de envio inválido.");
        int days = input.validDays() == null ? 30 : Math.max(1, Math.min(input.validDays(), 120));
        long id = jdbc.sql("""
                INSERT INTO reenrollment_invitations(unit,enrollment,guardian,channel,destination_class,expires_at)
                VALUES (:unit,:enrollment,:guardian,:channel,:class,now()+(:days * interval '1 day')) RETURNING id
                """).param("unit", unit).param("enrollment", enrollment.id()).param("guardian", input.guardian())
                .param("channel", input.channel()).param("class", input.destinationClass()).param("days", days)
                .query(Long.class).single();
        event(unit, enrollment.id(), null, enrollment.student(), "LINK_REMATRÍCULA_CRIADO", input.channel());
        return requireInvitation(unit, id);
    }

    @Transactional
    public Invitation markInvitationSent(int unit, long id) {
        Invitation invitation = requireInvitation(unit, id);
        jdbc.sql("UPDATE reenrollment_invitations SET status='Enviado',sent_at=now() WHERE id=:id AND unit=:unit")
                .param("id", id).param("unit", unit).update();
        event(unit, invitation.enrollment(), null, null, "LINK_REMATRÍCULA_ENVIADO", invitation.channel());
        return requireInvitation(unit, id);
    }

    @Transactional
    public EnrollmentService.Enrollment acceptInvitation(UUID token, AcceptInvitationInput input) {
        Invitation invitation = invitationByToken(token);
        if (OffsetDateTime.now().isAfter(invitation.expiresAt())) {
            jdbc.sql("UPDATE reenrollment_invitations SET status='Expirado' WHERE id=:id").param("id", invitation.id()).update();
            throw new BusinessException("Este link de rematrícula expirou.");
        }
        if (List.of("Aceito", "Cancelado", "Expirado").contains(invitation.status()))
            throw new BusinessException("Este link de rematrícula não está disponível.");
        Integer destination = invitation.destinationClass() == null ? input.destinationClass() : invitation.destinationClass();
        if (destination == null) throw new BusinessException("Selecione a turma da rematrícula.");
        if (!settings(invitation.unit(), academic.schoolClass(invitation.unit(), destination).year()).reenrollmentEnabled())
            throw new BusinessException("A rematrícula online está fechada no período de destino.");
        EnrollmentService.Enrollment created = enrollments.reenroll(invitation.unit(), invitation.enrollment(),
                new EnrollmentService.ReenrollmentInput(destination));
        jdbc.sql("UPDATE reenrollment_invitations SET status='Aceito',accepted_at=now() WHERE id=:id")
                .param("id", invitation.id()).update();
        event(invitation.unit(), created.id(), null, created.student(), "REMATRÍCULA_ONLINE_CONCLUÍDA", "Link aceito pelo responsável.");
        return created;
    }

    public Invitation invitationByToken(UUID token) {
        return jdbc.sql("""
                SELECT i.id,i.unit,i.enrollment,s.name studentName,i.guardian,coalesce(g.name,'') guardianName,
                  coalesce(g.email,'') guardianEmail,coalesce(g.phone,'') guardianPhone,i.token,i.channel,
                  i.destination_class destinationClass,coalesce(c.name,'') destinationClassName,i.status,
                  i.expires_at expiresAt,i.sent_at sentAt,i.accepted_at acceptedAt,i.created_at createdAt
                FROM reenrollment_invitations i JOIN enrollments e ON e.id=i.enrollment
                JOIN people s ON s.id=e.student LEFT JOIN people g ON g.id=i.guardian
                LEFT JOIN classes c ON c.id=i.destination_class WHERE i.token=:token
                """).param("token", token).query(Invitation.class).optional()
                .orElseThrow(() -> new NotFoundException("Link de rematrícula não encontrado."));
    }

    private Invitation requireInvitation(int unit, long id) {
        return invitations(unit, null).stream().filter(item -> item.id() == id).findFirst()
                .orElseThrow(() -> new NotFoundException("Convite de rematrícula não encontrado."));
    }

    private void event(int unit, Integer enrollment, Long application, Integer student, String type, String description) {
        jdbc.sql("""
                INSERT INTO enrollment_events(unit,enrollment,application,student,event_type,description)
                VALUES (:unit,:enrollment,:application,:student,:type,:description)
                """).param("unit", unit).param("enrollment", enrollment).param("application", application)
                .param("student", student).param("type", type).param("description", clean(description)).update();
    }

    private void validatePhase(PhaseInput input) {
        if (!PHASE_TYPES.contains(input.phaseType())) throw new BusinessException("Tipo de fase inválido.");
    }
    private static StudentService.GuardianInput primaryGuardian(StudentService.StudentInput student) {
        if (student.mother() != null && !clean(student.mother().name()).isEmpty()) return student.mother();
        if (student.father() != null && !clean(student.father().name()).isEmpty()) return student.father();
        if (student.additionalGuardians() != null) for (var guardian : student.additionalGuardians())
            if (guardian.person() != null && !clean(guardian.person().name()).isEmpty()) return guardian.person();
        return null;
    }
    private static String guardianRelationship(StudentService.StudentInput student, StudentService.GuardianInput guardian) {
        if (guardian == student.mother()) return "Mãe";
        if (guardian == student.father()) return "Pai";
        return student.additionalGuardians().stream().filter(item -> item.person() == guardian).findFirst().map(StudentService.AdditionalGuardianInput::relationship).orElse("Responsável");
    }
    private static String normalize(String value) {
        return value.toUpperCase().replace(' ', '_').replace('Á', 'A').replace('Í', 'I');
    }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private static String defaulted(String value, String fallback) { return clean(value).isEmpty() ? fallback : clean(value); }
}
