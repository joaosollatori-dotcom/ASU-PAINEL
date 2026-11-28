package br.com.asu.painel.enrollment;

import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.List;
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
            int year, String yearName, String origin, String status, Integer previous) {}
    public record EnrollmentInput(@NotNull Integer student, @NotNull Integer schoolClass, @NotBlank String origin) {}
    public record TransferInput(@NotNull Integer destinationUnit, @NotNull Integer destinationClass) {}
    public record ReenrollmentInput(@NotNull Integer destinationClass) {}

    public List<Enrollment> list(int unit, String status) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT e.id,e.unit,e.student,p.name studentName,e.class schoolClass,c.name className,
                       e.year,y.name yearName,e.origin,e.status,e.previous
                FROM enrollments e JOIN people p ON p.id=e.student JOIN classes c ON c.id=e.class JOIN years y ON y.id=e.year
                WHERE e.unit=:unit AND (:status='' OR e.status=:status) ORDER BY y.name DESC,p.name
                """).param("unit", unit).param("status", clean(status)).query(Enrollment.class).list();
    }

    public Enrollment require(int unit, int id) {
        return list(unit, "").stream().filter(item -> item.id() == id).findFirst()
                .orElseThrow(() -> new NotFoundException("Matrícula não encontrada."));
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
        return require(unit, id);
    }

    @Transactional
    public Enrollment setStatus(int unit, int id, String status) {
        Enrollment enrollment = require(unit, id);
        if (!List.of("Ativa", "Cancelada", "Transferida", "Evadida").contains(status))
            throw new BusinessException("Situação de matrícula inválida.");
        jdbc.sql("UPDATE enrollments SET status=:status WHERE id=:id AND unit=:unit")
                .param("status", status).param("id", enrollment.id()).param("unit", unit).update();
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
        return require(unit, id);
    }

    @Transactional
    public Enrollment reenroll(int unit, int id, ReenrollmentInput input) {
        Enrollment source = require(unit, id);
        AcademicService.SchoolClass target = academic.schoolClass(unit, input.destinationClass());
        assertVacancy(target);
        int newId = jdbc.sql("""
                INSERT INTO enrollments(unit,student,class,year,origin,status,previous)
                VALUES (:unit,:student,:class,:year,'Rematrícula','Ativa',:previous) RETURNING id
                """).param("unit", unit).param("student", source.student()).param("class", target.id()).param("year", target.year())
                .param("previous", source.id()).query(Integer.class).single();
        return require(unit, newId);
    }

    @Transactional
    public Enrollment transferUnit(int unit, int id, TransferInput input) {
        Enrollment source = require(unit, id);
        if (!"Ativa".equals(source.status())) throw new BusinessException("Somente matrícula ativa pode ser transferida.");
        network.requireUnit(input.destinationUnit());
        AcademicService.SchoolClass target = academic.schoolClass(input.destinationUnit(), input.destinationClass());
        assertVacancy(target);
        Integer targetStudent = jdbc.sql("""
                INSERT INTO people(unit,name,category,email,phone,birth,education,contract)
                SELECT :destination,name,category,email,phone,birth,education,contract FROM people WHERE id=:student AND unit=:origin
                RETURNING id
                """).param("destination", input.destinationUnit()).param("student", source.student()).param("origin", unit)
                .query(Integer.class).single();
        jdbc.sql("UPDATE enrollments SET status='Transferida' WHERE id=:id").param("id", id).update();
        int newId = jdbc.sql("""
                INSERT INTO enrollments(unit,student,class,year,origin,status,previous)
                VALUES (:unit,:student,:class,:year,:origin,'Ativa',:previous) RETURNING id
                """).param("unit", input.destinationUnit()).param("student", targetStudent).param("class", target.id())
                .param("year", target.year()).param("origin", "Transferência entre unidades").param("previous", id)
                .query(Integer.class).single();
        return require(input.destinationUnit(), newId);
    }

    private void assertStudent(int unit, int student) {
        boolean valid = jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE id=:student AND unit=:unit AND category='Aluno')")
                .param("student", student).param("unit", unit).query(Boolean.class).single();
        if (!valid) throw new BusinessException("Aluno inválido para esta unidade.");
    }

    private void assertVacancy(AcademicService.SchoolClass target) {
        if (target.available() <= 0) throw new BusinessException("Não há vaga disponível na turma de destino.");
    }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
