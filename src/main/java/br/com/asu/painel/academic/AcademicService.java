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

    public record AcademicYear(int id, int unit, String name, int periods, double minGrade, double minAttendance) {}
    public record AcademicYearInput(@NotBlank String name, @Min(1) @Max(12) int periods,
            @DecimalMin("0") @DecimalMax("10") double minGrade,
            @DecimalMin("0") @DecimalMax("100") double minAttendance) {}
    public record SchoolClass(int id, int unit, int year, String yearName, String name, String course,
            String stage, String grade, String shift, int capacity, long occupied, long available) {}
    public record ClassInput(@NotNull Integer year, @NotBlank String name, @NotBlank String course,
            String stage, String grade, @NotBlank String shift, @Min(1) int capacity) {}
    public record Subject(int id, int unit, int schoolClass, String className, String name, Integer teacher, String teacherName) {}
    public record SubjectInput(@NotNull Integer schoolClass, @NotBlank String name, Integer teacher) {}

    public List<AcademicYear> years(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("SELECT id,unit,name,periods,min_grade minGrade,min_attendance minAttendance FROM years WHERE unit=:unit ORDER BY name DESC")
                .param("unit", unit).query(AcademicYear.class).list();
    }

    @Transactional
    public AcademicYear createYear(int unit, AcademicYearInput input) {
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
                SELECT c.id,c.unit,c.year,y.name yearName,c.name,c.course,c.stage,c.grade,c.shift,c.capacity,
                  count(e.id) FILTER (WHERE e.status='Ativa') occupied,
                  greatest(c.capacity-count(e.id) FILTER (WHERE e.status='Ativa'),0) available
                FROM classes c JOIN years y ON y.id=c.year
                LEFT JOIN enrollments e ON e.class=c.id
                WHERE c.unit=:unit GROUP BY c.id,y.name ORDER BY y.name DESC,c.name
                """).param("unit", unit).query(SchoolClass.class).list();
    }

    @Transactional
    public SchoolClass createClass(int unit, ClassInput input) {
        AcademicYear year = year(unit, input.year());
        int id = jdbc.sql("""
                INSERT INTO classes(unit,year,name,course,stage,grade,shift,capacity)
                VALUES (:unit,:year,:name,:course,:stage,:grade,:shift,:capacity) RETURNING id
                """).param("unit", unit).param("year", year.id()).param("name", input.name().trim())
                .param("course", input.course().trim()).param("stage", input.stage() == null ? "" : input.stage().trim()).param("grade", input.grade() == null ? "" : input.grade().trim())
                .param("shift", input.shift().trim()).param("capacity", input.capacity()).query(Integer.class).single();
        return classes(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public SchoolClass schoolClass(int unit, int id) {
        return classes(unit).stream().filter(item -> item.id() == id).findFirst()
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
        schoolClass(unit, input.schoolClass());
        validateTeacher(unit, input.teacher());
        int id = jdbc.sql("INSERT INTO subjects(unit,class,name,teacher) VALUES (:unit,:class,:name,:teacher) RETURNING id")
                .param("unit", unit).param("class", input.schoolClass()).param("name", input.name().trim())
                .param("teacher", input.teacher()).query(Integer.class).single();
        return subjects(unit, input.schoolClass()).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    private void validateTeacher(int unit, Integer teacher) {
        if (teacher == null) return;
        boolean valid = jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE id=:id AND unit=:unit AND category='Professor')")
                .param("id", teacher).param("unit", unit).query(Boolean.class).single();
        if (!valid) throw new BusinessException("Selecione um professor da unidade.");
    }
}
