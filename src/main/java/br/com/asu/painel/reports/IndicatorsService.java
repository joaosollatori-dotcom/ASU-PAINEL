package br.com.asu.painel.reports;

import br.com.asu.painel.network.NetworkService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
public class IndicatorsService {
    private final JdbcClient jdbc;
    private final NetworkService network;
    public IndicatorsService(JdbcClient jdbc, NetworkService network) { this.jdbc = jdbc; this.network = network; }

    public record StudentResult(int student, String studentName, double average, double attendance) {}

    public Map<String, Object> summary(int unit, Integer year) {
        network.requireUnit(unit);
        int students = count("SELECT count(*) FROM people WHERE unit=:unit AND category='Aluno'", unit);
        int active = countWithYear("SELECT count(*) FROM enrollments WHERE unit=:unit AND status='Ativa'", unit, year);
        int evaded = countWithYear("SELECT count(*) FROM enrollments WHERE unit=:unit AND status='Evadida'", unit, year);
        int total = countWithYear("SELECT count(*) FROM enrollments WHERE unit=:unit", unit, year);
        int classes = countWithYear("SELECT count(*) FROM classes WHERE unit=:unit", unit, year);
        int subjects = count("SELECT count(*) FROM subjects WHERE unit=:unit", unit);
        int subjectsWithoutTeacher = count("SELECT count(*) FROM subjects WHERE unit=:unit AND teacher IS NULL", unit);
        int openOperations = count("SELECT count(*) FROM operation_records WHERE unit=:unit AND status NOT IN ('CONCLUIDO','CANCELADO')", unit);
        int overdueOperations = count("SELECT count(*) FROM operation_records WHERE unit=:unit AND due_on<current_date AND status NOT IN ('CONCLUIDO','CANCELADO')", unit);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("students", students); result.put("activeEnrollments", active); result.put("evaded", evaded);
        result.put("dropoutRate", dropoutRate(total, evaded)); result.put("classes", classes);
        result.put("subjects", subjects); result.put("subjectsWithoutTeacher", subjectsWithoutTeacher);
        result.put("openOperations", openOperations); result.put("overdueOperations", overdueOperations);
        result.put("enrollmentsByCourse", group(unit, year, "c.course"));
        result.put("enrollmentsByStage", group(unit, year, "c.stage"));
        result.put("enrollmentsByStatus", group(unit, year, "e.status"));
        return result;
    }

    public List<StudentResult> risk(int unit, Integer year, double minGrade, double minAttendance) {
        network.requireUnit(unit);
        String sql = """
                SELECT e.student,p.name studentName,coalesce(avg(m.grade),0) average,
                  CASE WHEN coalesce(sum(m.lessons),0)=0 THEN 100
                    ELSE 100.0-(100.0*sum(m.absences)/sum(m.lessons)) END attendance
                FROM enrollments e JOIN people p ON p.id=e.student LEFT JOIN marks m ON m.enrollment=e.id
                WHERE e.unit=:unit
                """ + (year == null ? "" : " AND e.year=:year") + " GROUP BY e.student,p.name ORDER BY p.name";
        var statement = jdbc.sql(sql).param("unit", unit);
        if (year != null) statement.param("year", year);
        return atRisk(statement.query(StudentResult.class).list(), minGrade, minAttendance);
    }

    public static BigDecimal dropoutRate(int total, int evaded) {
        if (total <= 0) return BigDecimal.ZERO.setScale(2);
        return BigDecimal.valueOf(evaded).multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(total), 2, RoundingMode.HALF_UP);
    }

    public static List<StudentResult> atRisk(List<StudentResult> results, double minGrade, double minAttendance) {
        return results.stream().filter(item -> item.average() < minGrade || item.attendance() < minAttendance).toList();
    }

    private int count(String sql, int unit) {
        return jdbc.sql(sql).param("unit", unit).query(Integer.class).single();
    }

    private int countWithYear(String baseSql, int unit, Integer year) {
        String sql = baseSql + (year == null ? "" : " AND year=:year");
        var statement = jdbc.sql(sql).param("unit", unit);
        if (year != null) statement.param("year", year);
        return statement.query(Integer.class).single();
    }

    private List<Map<String, Object>> group(int unit, Integer year, String expression) {
        String sql = "SELECT coalesce(" + expression + ",'Não informado') name,count(*) total FROM enrollments e "
                + "JOIN classes c ON c.id=e.class WHERE e.unit=:unit"
                + (year == null ? "" : " AND e.year=:year") + " GROUP BY " + expression + " ORDER BY total DESC";
        var statement = jdbc.sql(sql).param("unit", unit);
        if (year != null) statement.param("year", year);
        return statement.query().listOfRows();
    }
}
