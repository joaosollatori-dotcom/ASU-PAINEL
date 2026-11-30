package br.com.asu.painel.enrollment;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Past;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class StudentService {
    private final JdbcClient jdbc;
    private final NetworkService network;

    public StudentService(JdbcClient jdbc, NetworkService network) {
        this.jdbc = jdbc;
        this.network = network;
    }

    public record StudentSummary(int id, int unit, String name, String birth, Integer age, String cpf,
            String rgNumber, String phone, String email, String currentSchool, String motherName, String fatherName,
            boolean hasPhoto) {}

    public record Student(int id, int unit, String name, String email, String phone, String birth, Integer age,
            String cpf, String rgNumber, String rgIssuer, String rgState, LocalDate rgIssuedOn,
            String nationality, String birthPlace, String gender, String raceColor,
            String currentSchool, String previousSchool, String postalCode, String street,
            String houseNumber, String complement, String district, String city, String state,
            String emergencyContactName, String emergencyContactPhone, String bloodType,
            String allergies, String medications, String disabilities, String specialNeeds,
            boolean transportRequired, String notes, boolean hasPhoto) {}

    public record Guardian(int id, String relationship, String name, String email, String phone,
            String cpf, String rgNumber, String occupation, String workplace,
            boolean legalResponsible, boolean financialResponsible, boolean authorizedPickup,
            boolean livesWithStudent, int priority, String notes, boolean hasPhoto) {}

    public record StudentDetail(Student student, List<Guardian> guardians) {}

    public record GuardianInput(String name, @Email String email, String phone, String cpf, String rgNumber,
            String occupation, String workplace, boolean legalResponsible, boolean financialResponsible,
            boolean authorizedPickup, boolean livesWithStudent, Integer priority, String notes) {}

    public record StudentInput(@NotBlank String name, @Email String email, String phone,
            @Past LocalDate birth, String cpf, String rgNumber, String rgIssuer, String rgState,
            LocalDate rgIssuedOn, String nationality, String birthPlace, String gender, String raceColor,
            String currentSchool, String previousSchool, String postalCode, String street,
            String houseNumber, String complement, String district, String city, String state,
            String emergencyContactName, String emergencyContactPhone, String bloodType,
            String allergies, String medications, String disabilities, String specialNeeds,
            boolean transportRequired, String notes, @Valid GuardianInput mother, @Valid GuardianInput father,
            List<@Valid AdditionalGuardianInput> additionalGuardians) {}
    public record AdditionalGuardianInput(@NotBlank String relationship, @Valid @jakarta.validation.constraints.NotNull GuardianInput person) {}

    public List<StudentSummary> search(int unit, String query) {
        network.requireUnit(unit);
        String term = "%" + clean(query).toLowerCase() + "%";
        String queryDigits = digits(query);
        return jdbc.sql("""
                SELECT p.id,p.unit,p.name,coalesce(p.birth,'') birth,
                  CASE WHEN p.birth ~ '^\\d{4}-\\d{2}-\\d{2}$'
                       THEN extract(year from age(current_date,p.birth::date))::integer END age,
                  coalesce(sp.cpf,'') cpf,coalesce(sp.rg_number,'') rgNumber,
                  coalesce(p.phone,'') phone,coalesce(p.email,'') email,
                  coalesce(sp.current_school,'') currentSchool,
                  coalesce(m.name,'') motherName,coalesce(f.name,'') fatherName,
                  (p.photo IS NOT NULL) hasPhoto
                FROM people p
                LEFT JOIN student_profiles sp ON sp.student=p.id
                LEFT JOIN LATERAL (
                  SELECT gp.name FROM guardians g JOIN people gp ON gp.id=g.guardian
                  WHERE g.student=p.id AND g.relationship='Mãe' ORDER BY g.priority LIMIT 1
                ) m ON true
                LEFT JOIN LATERAL (
                  SELECT gp.name FROM guardians g JOIN people gp ON gp.id=g.guardian
                  WHERE g.student=p.id AND g.relationship='Pai' ORDER BY g.priority LIMIT 1
                ) f ON true
                WHERE p.unit=:unit AND (p.category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=p.id AND pr.role='Aluno'))
                  AND (:term='%%' OR lower(p.name) LIKE :term
                       OR (:queryDigits<>'' AND regexp_replace(coalesce(sp.cpf,''),'[^0-9]','','g') LIKE :digitsTerm)
                       OR lower(coalesce(m.name,'')) LIKE :term OR lower(coalesce(f.name,'')) LIKE :term)
                ORDER BY p.name
                """).param("unit", unit).param("term", term).param("queryDigits", queryDigits)
                .param("digitsTerm", "%" + queryDigits + "%").query(StudentSummary.class).list();
    }

    public record StarRating(int stars, double score, String label, Double averageGrade, Double attendance,
                             Double meetingAttendance) {}

    public StarRating stars(int unit, int studentId) {
        require(unit, studentId);
        Map<String, Object> row = jdbc.sql("""
                SELECT
                  (SELECT avg(m.grade) FROM marks m JOIN enrollments e ON e.id=m.enrollment
                   WHERE e.unit=:unit AND e.student=:student) average_grade,
                  (SELECT 100.0*sum(m.lessons-m.absences)/nullif(sum(m.lessons),0)
                   FROM marks m JOIN enrollments e ON e.id=m.enrollment
                   WHERE e.unit=:unit AND e.student=:student) attendance,
                  (SELECT 100.0*count(*) FILTER (WHERE a.status='Presente')/nullif(count(*),0)
                   FROM meeting_attendance a JOIN enrollments e ON e.id=a.enrollment
                   WHERE e.unit=:unit AND e.student=:student) meeting_attendance
                """).param("unit", unit).param("student", studentId).query().singleRow();
        Double grade = decimal(row.get("average_grade"));
        Double attendance = decimal(row.get("attendance"));
        Double meetings = decimal(row.get("meeting_attendance"));
        double gradeScore = grade == null ? 0 : Math.max(0, Math.min(5, grade / 2.0));
        double attendanceScore = attendance == null ? 0 : Math.max(0, Math.min(5, attendance / 20.0));
        double meetingScore = meetings == null ? 0 : Math.max(0, Math.min(5, meetings / 20.0));
        int components = (grade == null ? 0 : 1) + (attendance == null ? 0 : 1) + (meetings == null ? 0 : 1);
        double score = components == 0 ? 0 : (gradeScore * 0.5 + attendanceScore * 0.3 + meetingScore * 0.2)
                / (0.5 * (grade == null ? 0 : 1) + 0.3 * (attendance == null ? 0 : 1) + 0.2 * (meetings == null ? 0 : 1));
        score = Math.round(score * 10.0) / 10.0;
        int stars = (int) Math.max(0, Math.min(5, Math.round(score)));
        String label = components == 0 ? "Sem dados suficientes"
                : score >= 4.5 ? "Excelente" : score >= 3.5 ? "Muito bom" : score >= 2.5 ? "Bom"
                : score >= 1.5 ? "Atenção" : "Em construção";
        return new StarRating(stars, score, label, round(grade), round(attendance), round(meetings));
    }

    private static Double decimal(Object value) {
        return value instanceof Number number ? number.doubleValue() : null;
    }

    private static Double round(Double value) {
        return value == null ? null : Math.round(value * 10.0) / 10.0;
    }

    public StudentDetail require(int unit, int studentId) {
        Student student = jdbc.sql("""
                SELECT p.id,p.unit,p.name,coalesce(p.email,'') email,coalesce(p.phone,'') phone,
                  coalesce(p.birth,'') birth,
                  CASE WHEN p.birth ~ '^\\d{4}-\\d{2}-\\d{2}$'
                       THEN extract(year from age(current_date,p.birth::date))::integer END age,
                  coalesce(sp.cpf,'') cpf,coalesce(sp.rg_number,'') rgNumber,
                  coalesce(sp.rg_issuer,'') rgIssuer,coalesce(sp.rg_state,'') rgState,sp.rg_issued_on rgIssuedOn,
                  coalesce(sp.nationality,'') nationality,coalesce(sp.birth_place,'') birthPlace,
                  coalesce(sp.gender,'') gender,coalesce(sp.race_color,'') raceColor,
                  coalesce(sp.current_school,'') currentSchool,coalesce(sp.previous_school,'') previousSchool,
                  coalesce(sp.postal_code,'') postalCode,coalesce(sp.street,'') street,
                  coalesce(sp.house_number,'') houseNumber,coalesce(sp.complement,'') complement,
                  coalesce(sp.district,'') district,coalesce(sp.city,'') city,coalesce(sp.state,'') state,
                  coalesce(sp.emergency_contact_name,'') emergencyContactName,
                  coalesce(sp.emergency_contact_phone,'') emergencyContactPhone,
                  coalesce(sp.blood_type,'') bloodType,coalesce(sp.allergies,'') allergies,
                  coalesce(sp.medications,'') medications,coalesce(sp.disabilities,'') disabilities,
                  coalesce(sp.special_needs,'') specialNeeds,coalesce(sp.transport_required,false) transportRequired,
                  coalesce(sp.notes,'') notes,(p.photo IS NOT NULL) hasPhoto
                FROM people p LEFT JOIN student_profiles sp ON sp.student=p.id
                WHERE p.unit=:unit AND p.id=:student AND (p.category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=p.id AND pr.role='Aluno'))
                """).param("unit", unit).param("student", studentId).query(Student.class).optional()
                .orElseThrow(() -> new NotFoundException("Aluno não encontrado nesta unidade."));
        return new StudentDetail(student, guardians(unit, studentId));
    }

    public List<Guardian> guardians(int unit, int studentId) {
        return jdbc.sql("""
                SELECT p.id,g.relationship,p.name,coalesce(p.email,'') email,coalesce(p.phone,'') phone,
                  coalesce(gp.cpf,'') cpf,coalesce(gp.rg_number,'') rgNumber,
                  coalesce(gp.occupation,'') occupation,coalesce(gp.workplace,'') workplace,
                  g.legal_responsible legalResponsible,g.financial_responsible financialResponsible,
                  g.authorized_pickup authorizedPickup,g.lives_with_student livesWithStudent,
                  g.priority,g.notes,(p.photo IS NOT NULL) hasPhoto
                FROM guardians g JOIN people p ON p.id=g.guardian
                LEFT JOIN guardian_profiles gp ON gp.guardian=p.id
                WHERE g.unit=:unit AND g.student=:student ORDER BY g.priority,p.name
                """).param("unit", unit).param("student", studentId).query(Guardian.class).list();
    }

    public record ResponsibilityInput(@jakarta.validation.constraints.NotNull Integer person, @NotBlank String relationship,
            boolean legalResponsible, boolean authorizedPickup, boolean livesWithStudent, @jakarta.validation.constraints.Min(1) int priority) {}

    @Transactional
    public StudentDetail linkGuardian(int unit, int student, ResponsibilityInput input) {
        require(unit, student);
        if (student == input.person()) throw new BusinessException("Selecione outra pessoa como responsável.");
        boolean exists = jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE unit=:unit AND id=:person)")
                .param("unit", unit).param("person", input.person()).query(Boolean.class).single();
        if (!exists) throw new BusinessException("Responsável não encontrado nesta unidade.");
        jdbc.sql("""
                INSERT INTO guardians(unit,student,guardian,relationship,legal_responsible,authorized_pickup,lives_with_student,priority)
                VALUES (:unit,:student,:person,:relationship,:legal,:pickup,:lives,:priority)
                ON CONFLICT (student,guardian) DO UPDATE SET relationship=excluded.relationship,
                  legal_responsible=excluded.legal_responsible,authorized_pickup=excluded.authorized_pickup,
                  lives_with_student=excluded.lives_with_student,priority=excluded.priority
                """).param("unit", unit).param("student", student).param("person", input.person())
                .param("relationship", input.relationship().trim()).param("legal", input.legalResponsible())
                .param("pickup", input.authorizedPickup()).param("lives", input.livesWithStudent()).param("priority", input.priority()).update();
        return require(unit, student);
    }

    @Transactional
    public StudentDetail create(int unit, StudentInput input) {
        network.requireUnit(unit);
        validate(input);
        String cpf = digits(input.cpf());
        if (!cpf.isEmpty() && jdbc.sql("SELECT EXISTS(SELECT 1 FROM student_profiles WHERE unit=:unit AND regexp_replace(cpf,'[^0-9]','','g')=:cpf)")
                .param("unit", unit).param("cpf", cpf).query(Boolean.class).single()) throw new BusinessException("Já existe participante com este CPF. Localize a ficha para continuar o atendimento.");
        int id = jdbc.sql("""
                INSERT INTO people(unit,category,name,email,phone,birth,education,contract)
                VALUES (:unit,'Aluno',:name,:email,:phone,:birth,'','') RETURNING id
                """).param("unit", unit).param("name", input.name().trim()).param("email", clean(input.email()))
                .param("phone", clean(input.phone())).param("birth", date(input.birth()))
                .query(Integer.class).single();
        upsertProfile(unit, id, input);
        syncGuardian(unit, id, "Mãe", input.mother(), 1);
        syncGuardian(unit, id, "Pai", input.father(), 2);
        syncAdditionalGuardians(unit, id, input);
        return require(unit, id);
    }

    @Transactional
    public StudentDetail update(int unit, int studentId, StudentInput input) {
        require(unit, studentId);
        validate(input);
        jdbc.sql("""
                UPDATE people SET name=:name,email=:email,phone=:phone,birth=:birth
                WHERE id=:student AND unit=:unit AND (category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=people.id AND pr.role='Aluno'))
                """).param("name", input.name().trim()).param("email", clean(input.email()))
                .param("phone", clean(input.phone())).param("birth", date(input.birth()))
                .param("student", studentId).param("unit", unit).update();
        upsertProfile(unit, studentId, input);
        syncGuardian(unit, studentId, "Mãe", input.mother(), 1);
        syncGuardian(unit, studentId, "Pai", input.father(), 2);
        syncAdditionalGuardians(unit, studentId, input);
        return require(unit, studentId);
    }

    private void upsertProfile(int unit, int student, StudentInput input) {
        jdbc.sql("""
                INSERT INTO student_profiles(student,unit,cpf,rg_number,rg_issuer,rg_state,rg_issued_on,
                  nationality,birth_place,gender,race_color,current_school,previous_school,postal_code,
                  street,house_number,complement,district,city,state,emergency_contact_name,
                  emergency_contact_phone,blood_type,allergies,medications,disabilities,special_needs,
                  transport_required,notes)
                VALUES (:student,:unit,:cpf,:rgNumber,:rgIssuer,:rgState,:rgIssuedOn,:nationality,
                  :birthPlace,:gender,:raceColor,:currentSchool,:previousSchool,:postalCode,:street,
                  :houseNumber,:complement,:district,:city,:state,:emergencyName,:emergencyPhone,
                  :bloodType,:allergies,:medications,:disabilities,:specialNeeds,:transportRequired,:notes)
                ON CONFLICT (student) DO UPDATE SET cpf=excluded.cpf,rg_number=excluded.rg_number,
                  rg_issuer=excluded.rg_issuer,rg_state=excluded.rg_state,rg_issued_on=excluded.rg_issued_on,
                  nationality=excluded.nationality,birth_place=excluded.birth_place,gender=excluded.gender,
                  race_color=excluded.race_color,current_school=excluded.current_school,
                  previous_school=excluded.previous_school,postal_code=excluded.postal_code,street=excluded.street,
                  house_number=excluded.house_number,complement=excluded.complement,district=excluded.district,
                  city=excluded.city,state=excluded.state,emergency_contact_name=excluded.emergency_contact_name,
                  emergency_contact_phone=excluded.emergency_contact_phone,blood_type=excluded.blood_type,
                  allergies=excluded.allergies,medications=excluded.medications,disabilities=excluded.disabilities,
                  special_needs=excluded.special_needs,transport_required=excluded.transport_required,
                  notes=excluded.notes,updated_at=now()
                """).param("student", student).param("unit", unit).param("cpf", clean(input.cpf()))
                .param("rgNumber", clean(input.rgNumber())).param("rgIssuer", clean(input.rgIssuer()))
                .param("rgState", upper(input.rgState())).param("rgIssuedOn", input.rgIssuedOn())
                .param("nationality", defaulted(input.nationality(), "Brasileira"))
                .param("birthPlace", clean(input.birthPlace())).param("gender", clean(input.gender()))
                .param("raceColor", clean(input.raceColor())).param("currentSchool", clean(input.currentSchool()))
                .param("previousSchool", clean(input.previousSchool())).param("postalCode", clean(input.postalCode()))
                .param("street", clean(input.street())).param("houseNumber", clean(input.houseNumber()))
                .param("complement", clean(input.complement())).param("district", clean(input.district()))
                .param("city", clean(input.city())).param("state", upper(input.state()))
                .param("emergencyName", clean(input.emergencyContactName()))
                .param("emergencyPhone", clean(input.emergencyContactPhone()))
                .param("bloodType", clean(input.bloodType())).param("allergies", clean(input.allergies()))
                .param("medications", clean(input.medications())).param("disabilities", clean(input.disabilities()))
                .param("specialNeeds", clean(input.specialNeeds())).param("transportRequired", input.transportRequired())
                .param("notes", clean(input.notes())).update();
    }

    private void syncAdditionalGuardians(int unit, int student, StudentInput input) {
        if (input.additionalGuardians() == null) return;
        for (AdditionalGuardianInput guardian : input.additionalGuardians()) {
            if (guardian.relationship() == null || guardian.relationship().isBlank() || guardian.person() == null) throw new BusinessException("Informe o vínculo e os dados do responsável adicional.");
            syncGuardian(unit, student, guardian.relationship().trim(), guardian.person(), 3);
        }
    }

    private void syncGuardian(int unit, int student, String relationship, GuardianInput input, int defaultPriority) {
        if (input == null || clean(input.name()).isEmpty()) return;
        Integer guardian = jdbc.sql("SELECT guardian FROM guardians WHERE unit=:unit AND student=:student AND relationship=:relationship")
                .param("unit", unit).param("student", student).param("relationship", relationship)
                .query(Integer.class).list().stream().findFirst().orElse(null);
        if (guardian == null) guardian = findGuardian(unit, input);
        if (guardian == null) {
            guardian = jdbc.sql("""
                    INSERT INTO people(unit,category,name,email,phone,birth,education,contract)
                    VALUES (:unit,'Responsável',:name,:email,:phone,'','','') RETURNING id
                    """).param("unit", unit).param("name", input.name().trim()).param("email", clean(input.email()))
                    .param("phone", clean(input.phone())).query(Integer.class).single();
        } else {
            jdbc.sql("UPDATE people SET name=:name,email=:email,phone=:phone WHERE id=:id AND unit=:unit")
                    .param("name", input.name().trim()).param("email", clean(input.email()))
                    .param("phone", clean(input.phone())).param("id", guardian).param("unit", unit).update();
        }
        jdbc.sql("""
                INSERT INTO guardian_profiles(guardian,unit,cpf,rg_number,occupation,workplace)
                VALUES (:guardian,:unit,:cpf,:rg,:occupation,:workplace)
                ON CONFLICT (guardian) DO UPDATE SET cpf=excluded.cpf,rg_number=excluded.rg_number,
                  occupation=excluded.occupation,workplace=excluded.workplace,updated_at=now()
                """).param("guardian", guardian).param("unit", unit).param("cpf", clean(input.cpf()))
                .param("rg", clean(input.rgNumber())).param("occupation", clean(input.occupation()))
                .param("workplace", clean(input.workplace())).update();
        jdbc.sql("""
                INSERT INTO guardians(unit,student,guardian,relationship,legal_responsible,financial_responsible,
                  authorized_pickup,lives_with_student,priority,notes)
                VALUES (:unit,:student,:guardian,:relationship,:legal,:financial,:pickup,:lives,:priority,:notes)
                ON CONFLICT (student,guardian) DO UPDATE SET relationship=excluded.relationship,
                  legal_responsible=excluded.legal_responsible,financial_responsible=excluded.financial_responsible,
                  authorized_pickup=excluded.authorized_pickup,lives_with_student=excluded.lives_with_student,
                  priority=excluded.priority,notes=excluded.notes
                """).param("unit", unit).param("student", student).param("guardian", guardian)
                .param("relationship", relationship).param("legal", input.legalResponsible())
                .param("financial", input.financialResponsible()).param("pickup", input.authorizedPickup())
                .param("lives", input.livesWithStudent()).param("priority", input.priority() == null ? defaultPriority : input.priority())
                .param("notes", clean(input.notes())).update();
    }

    private Integer findGuardian(int unit, GuardianInput input) {
        String cpf = digits(input.cpf());
        if (!cpf.isEmpty()) {
            Integer byCpf = jdbc.sql("""
                    SELECT gp.guardian FROM guardian_profiles gp
                    WHERE gp.unit=:unit AND regexp_replace(gp.cpf,'[^0-9]','','g')=:cpf LIMIT 1
                    """).param("unit", unit).param("cpf", cpf).query(Integer.class).optional().orElse(null);
            if (byCpf != null) return byCpf;
        }
        if (!clean(input.email()).isEmpty()) {
            return jdbc.sql("SELECT id FROM people WHERE unit=:unit AND category='Responsável' AND lower(email)=lower(:email) LIMIT 1")
                    .param("unit", unit).param("email", clean(input.email())).query(Integer.class).optional().orElse(null);
        }
        return null;
    }

    private void validate(StudentInput input) {
        if (input.birth() == null) throw new BusinessException("Informe a data de nascimento do aluno.");
        String cpf = digits(input.cpf());
        if (!cpf.isEmpty() && !validCpf(cpf)) throw new BusinessException("CPF do aluno inválido.");
        String cep = digits(input.postalCode());
        if (!cep.isEmpty() && cep.length() != 8) throw new BusinessException("CEP deve possuir 8 números.");
        if (!upper(input.state()).isEmpty() && upper(input.state()).length() != 2)
            throw new BusinessException("UF do endereço deve possuir 2 letras.");
    }

    static boolean validCpf(String cpf) {
        if (cpf == null || cpf.length() != 11 || cpf.chars().distinct().count() == 1) return false;
        int first = 0, second = 0;
        for (int i = 0; i < 9; i++) {
            int digit = cpf.charAt(i) - '0';
            first += digit * (10 - i);
            second += digit * (11 - i);
        }
        int check1 = 11 - first % 11; if (check1 >= 10) check1 = 0;
        second += check1 * 2;
        int check2 = 11 - second % 11; if (check2 >= 10) check2 = 0;
        return cpf.charAt(9) - '0' == check1 && cpf.charAt(10) - '0' == check2;
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private static String upper(String value) { return clean(value).toUpperCase(); }
    private static String defaulted(String value, String fallback) { return clean(value).isEmpty() ? fallback : clean(value); }
    private static String digits(String value) { return clean(value).replaceAll("\\D", ""); }
    private static String date(LocalDate value) { return value == null ? "" : value.toString(); }
}
