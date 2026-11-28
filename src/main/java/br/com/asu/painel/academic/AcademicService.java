package br.com.asu.painel.academic;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AcademicService {
    private final JdbcClient jdbc;
    private final NetworkService network;
    public AcademicService(JdbcClient jdbc, NetworkService network) { this.jdbc = jdbc; this.network = network; }

    /** Serializes academic writes within each unit; ordered locks avoid cross-unit transfer deadlocks.
     * Must be called inside the caller's transaction, before reading mutable business state.
     */
    public void lockUnits(int... units) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Academic write locks require an active transaction.");
        java.util.Arrays.stream(units).distinct().sorted().forEach(unit ->
                jdbc.sql("SELECT pg_advisory_xact_lock(1095976289, :unit)")
                        .param("unit", unit).query().singleRow());
    }

    public record AcademicYear(int id, int unit, String name, int periods, double minGrade, double minAttendance) {}
    public record AcademicYearInput(@NotBlank String name, @Min(1) @Max(12) int periods,
            @DecimalMin("0") @DecimalMax("10") double minGrade,
            @DecimalMin("0") @DecimalMax("100") double minAttendance) {}
    public record SchoolClass(int id, int unit, int year, String yearName, String name, String course,
            String stage, String grade, String shift, int capacity, long occupied, long available, String evaluationMode) {}
    public record ClassInput(@NotNull Integer year, @NotBlank String name, @NotBlank String course,
            String stage, String grade, @NotBlank String shift, @Min(1) int capacity, String evaluationMode) {}
    public record Subject(int id, int unit, int schoolClass, String className, String name, Integer teacher, String teacherName) {}
    public record SubjectInput(@NotNull Integer schoolClass, @NotBlank String name, Integer teacher) {}

    public List<AcademicYear> years(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("SELECT id,unit,name,periods,min_grade minGrade,min_attendance minAttendance FROM years WHERE unit=:unit ORDER BY name DESC")
                .param("unit", unit).query(AcademicYear.class).list();
    }

    @Transactional
    public AcademicYear createYear(int unit, AcademicYearInput input) {
        lockUnits(unit);
        network.requireUnit(unit);
        int id = jdbc.sql("INSERT INTO years(unit,name,periods,min_grade,min_attendance) VALUES (:unit,:name,:periods,:grade,:attendance) RETURNING id")
                .param("unit", unit).param("name", input.name().trim()).param("periods", input.periods())
                .param("grade", input.minGrade()).param("attendance", input.minAttendance()).query(Integer.class).single();
        return year(unit, id);
    }

    public AcademicYear year(int unit, int id) {
        return jdbc.sql("SELECT id,unit,name,periods,min_grade minGrade,min_attendance minAttendance FROM years WHERE unit=:unit AND id=:id")
                .param("unit", unit).param("id", id).query(AcademicYear.class).optional()
                .orElseThrow(() -> new NotFoundException("Ano letivo não encontrado."));
    }

    public List<SchoolClass> classes(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT c.id,c.unit,c.year,y.name yearName,c.name,c.course,c.stage,c.grade,c.shift,c.capacity,c.evaluation_mode evaluationMode,
                  count(e.id) FILTER (WHERE e.status='Ativa') occupied,
                  greatest(c.capacity-count(e.id) FILTER (WHERE e.status='Ativa'),0) available
                FROM classes c JOIN years y ON y.id=c.year
                LEFT JOIN enrollments e ON e.class=c.id
                WHERE c.unit=:unit GROUP BY c.id,y.name ORDER BY y.name DESC,c.name
                """).param("unit", unit).query(SchoolClass.class).list();
    }

    @Transactional
    public SchoolClass createClass(int unit, ClassInput input) {
        lockUnits(unit);
        AcademicYear year = year(unit, input.year());
        int id = jdbc.sql("""
                INSERT INTO classes(unit,year,name,course,stage,grade,shift,capacity,evaluation_mode)
                VALUES (:unit,:year,:name,:course,:stage,:grade,:shift,:capacity,:mode) RETURNING id
                """).param("unit", unit).param("year", year.id()).param("name", input.name().trim())
                .param("course", input.course().trim()).param("stage", input.stage() == null ? "" : input.stage().trim()).param("grade", input.grade() == null ? "" : input.grade().trim())
                .param("shift", input.shift().trim()).param("capacity", input.capacity()).param("mode", mode(input.evaluationMode())).query(Integer.class).single();
        return classes(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public SchoolClass schoolClass(int unit, int id) {
        return jdbc.sql("""
                SELECT c.id,c.unit,c.year,y.name yearName,c.name,c.course,c.stage,c.grade,c.shift,c.capacity,c.evaluation_mode evaluationMode,
                  count(e.id) FILTER (WHERE e.status='Ativa') occupied,
                  greatest(c.capacity-count(e.id) FILTER (WHERE e.status='Ativa'),0) available
                FROM classes c JOIN years y ON y.id=c.year LEFT JOIN enrollments e ON e.class=c.id
                WHERE c.unit=:unit AND c.id=:id GROUP BY c.id,y.name
                """).param("unit", unit).param("id", id).query(SchoolClass.class).optional()
                .orElseThrow(() -> new NotFoundException("Turma não encontrada."));
    }

    public List<Subject> subjects(int unit, Integer classId) {
        network.requireUnit(unit);
        String select = """
                SELECT s.id,s.unit,s.class schoolClass,c.name className,s.name,s.teacher,coalesce(p.name,'') teacherName
                FROM subjects s JOIN classes c ON c.id=s.class LEFT JOIN people p ON p.id=s.teacher
                WHERE s.unit=:unit
                """;
        if (classId == null) {
            return jdbc.sql(select + " ORDER BY c.name,s.name")
                    .param("unit", unit).query(Subject.class).list();
        }
        return jdbc.sql(select + " AND s.class=:classId ORDER BY c.name,s.name")
                .param("unit", unit).param("classId", classId).query(Subject.class).list();
    }

    @Transactional
    public Subject createSubject(int unit, SubjectInput input) {
        lockUnits(unit);
        schoolClass(unit, input.schoolClass());
        validateTeacher(unit, input.teacher());
        int id = jdbc.sql("INSERT INTO subjects(unit,class,name,teacher) VALUES (:unit,:class,:name,:teacher) RETURNING id")
                .param("unit", unit).param("class", input.schoolClass()).param("name", input.name().trim())
                .param("teacher", input.teacher()).query(Integer.class).single();
        return subjects(unit, input.schoolClass()).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public AcademicYear updateYear(int unit, int id, AcademicYearInput input) {
        lockUnits(unit);
        year(unit, id);
        boolean outside = jdbc.sql("SELECT EXISTS(SELECT 1 FROM marks m JOIN enrollments e ON e.id=m.enrollment WHERE e.unit=:unit AND e.year=:year AND m.period>:periods)")
                .param("unit", unit).param("year", id).param("periods", input.periods()).query(Boolean.class).single();
        if (outside) throw new BusinessException("Há lançamentos em etapas que seriam removidas.");
        jdbc.sql("UPDATE years SET name=:name,periods=:periods,min_grade=:grade,min_attendance=:attendance WHERE id=:id AND unit=:unit")
                .param("name", input.name().trim()).param("periods", input.periods()).param("grade", input.minGrade()).param("attendance", input.minAttendance()).param("id", id).param("unit", unit).update();
        return year(unit, id);
    }
    @Transactional
    public SchoolClass updateClass(int unit, int id, ClassInput input) {
        lockUnits(unit);
        SchoolClass current = schoolClass(unit, id);
        year(unit, input.year());
        if (input.capacity() < current.occupied()) throw new BusinessException("Capacidade inferior ao número de inscrições ativas.");
        if (input.year() != current.year() && jdbc.sql("SELECT EXISTS(SELECT 1 FROM enrollments WHERE class=:id)").param("id", id).query(Boolean.class).single())
            throw new BusinessException("Uma turma com inscrições não pode mudar de período.");
        jdbc.sql("UPDATE classes SET year=:year,name=:name,course=:course,stage=:stage,grade=:grade,shift=:shift,capacity=:capacity,evaluation_mode=:mode WHERE id=:id AND unit=:unit")
                .param("year", input.year()).param("name", input.name().trim()).param("course", input.course().trim()).param("stage", input.stage() == null ? "" : input.stage().trim()).param("grade", input.grade() == null ? "" : input.grade().trim())
                .param("shift", input.shift().trim()).param("capacity", input.capacity()).param("mode", input.evaluationMode() == null ? current.evaluationMode() : mode(input.evaluationMode())).param("id", id).param("unit", unit).update();
        return schoolClass(unit, id);
    }
    @Transactional
    public Subject updateSubject(int unit, int id, SubjectInput input) {
        lockUnits(unit);
        Subject current = subjects(unit, null).stream().filter(item -> item.id() == id).findFirst().orElseThrow(() -> new NotFoundException("Atividade não encontrada."));
        schoolClass(unit, input.schoolClass());validateTeacher(unit, input.teacher());
        if (current.schoolClass() != input.schoolClass() && jdbc.sql("SELECT EXISTS(SELECT 1 FROM marks WHERE subject=:id)").param("id", id).query(Boolean.class).single())
            throw new BusinessException("Uma atividade com lançamentos não pode mudar de turma.");
        jdbc.sql("UPDATE subjects SET name=:name,class=:class,teacher=:teacher WHERE id=:id AND unit=:unit")
                .param("name", input.name().trim()).param("class", input.schoolClass()).param("teacher", input.teacher()).param("id", id).param("unit", unit).update();
        return subjects(unit, null).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    private static String mode(String value) {
        String selected = value == null ? "Não definido" : value;
        if (!List.of("Não definido","Notas","Frequência","Descritivo","Sem classificação").contains(selected)) throw new BusinessException("Modalidade de acompanhamento inválida.");
        return selected;
    }
    private void validateTeacher(int unit, Integer teacher) {
        if (teacher == null) return;
        boolean valid = jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE id=:id AND unit=:unit AND (category='Professor' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=people.id AND pr.role='Professor')))")
                .param("id", teacher).param("unit", unit).query(Boolean.class).single();
        if (!valid) throw new BusinessException("Selecione um professor da unidade.");
    }
}
