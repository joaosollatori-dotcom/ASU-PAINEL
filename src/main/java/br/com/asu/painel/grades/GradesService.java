package br.com.asu.painel.grades;

import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class GradesService {
    private final JdbcClient jdbc;
    private final AcademicService academic;
    public GradesService(JdbcClient jdbc, AcademicService academic) { this.jdbc = jdbc; this.academic = academic; }

    public record Mark(int enrollment, String studentName, int subject, String subjectName, int period,
                       Double grade, Integer lessons, Integer absences, boolean closed) {}
    public record MarkInput(@NotNull Integer enrollment, @DecimalMin("0") @DecimalMax("10") double grade,
                            @Min(1) int lessons, @Min(0) int absences) {}
    public record DiaryInput(@NotNull Integer subject, @Min(1) int period, @NotEmpty List<@Valid MarkInput> marks) {}

    public List<Mark> diary(int unit, int classId, int subjectId, int period) {
        AcademicService.SchoolClass schoolClass = academic.schoolClass(unit, classId);
        AcademicService.AcademicYear year = academic.year(unit, schoolClass.year());
        AcademicService.Subject selectedSubject = academic.subjects(unit, classId).stream()
                .filter(item -> item.id() == subjectId).findFirst()
                .orElseThrow(() -> new BusinessException("Disciplina não pertence à turma selecionada."));
        if (!"Notas".equals(selectedSubject.evaluationMode())) throw new BusinessException("Esta matéria não utiliza notas. Use Encontros e presença.");
        if (period < 1 || period > year.periods()) throw new BusinessException("Etapa fora do período configurado.");
        return jdbc.sql("""
                SELECT e.id enrollment,p.name studentName,:subject subject,s.name subjectName,:period period,
                       m.grade,m.lessons,m.absences,EXISTS(SELECT 1 FROM closures z WHERE z.class=e.class AND z.period=:period) closed
                FROM enrollments e JOIN people p ON p.id=e.student JOIN subjects s ON s.id=:subject
                LEFT JOIN marks m ON m.enrollment=e.id AND m.subject=:subject AND m.period=:period
                WHERE e.unit=:unit AND e.class=:class AND e.status='Ativa' ORDER BY p.name
                """).param("unit", unit).param("class", classId).param("subject", subjectId).param("period", period)
                .query(Mark.class).list();
    }

    @Transactional
    public List<Mark> saveDiary(int unit, int classId, DiaryInput input) {
        List<Mark> current = diary(unit, classId, input.subject(), input.period());
        if (!current.isEmpty() && current.getFirst().closed()) throw new BusinessException("A etapa está encerrada e não aceita alterações.");
        Map<Integer, Mark> allowed = current.stream().collect(java.util.stream.Collectors.toMap(Mark::enrollment, value -> value));
        for (MarkInput mark : input.marks()) {
            if (!allowed.containsKey(mark.enrollment())) throw new BusinessException("Matrícula não pertence à turma.");
            if (mark.absences() > mark.lessons()) throw new BusinessException("Faltas não podem superar a quantidade de aulas.");
            jdbc.sql("""
                    INSERT INTO marks(enrollment,subject,period,grade,lessons,absences)
                    VALUES (:enrollment,:subject,:period,:grade,:lessons,:absences)
                    ON CONFLICT (enrollment,subject,period) DO UPDATE
                    SET grade=excluded.grade,lessons=excluded.lessons,absences=excluded.absences
                    """).param("enrollment", mark.enrollment()).param("subject", input.subject()).param("period", input.period())
                    .param("grade", mark.grade()).param("lessons", mark.lessons()).param("absences", mark.absences()).update();
        }
        return diary(unit, classId, input.subject(), input.period());
    }

    @Transactional
    public void closePeriod(int unit, int classId, int period) {
        AcademicService.SchoolClass schoolClass = academic.schoolClass(unit, classId);
        AcademicService.AcademicYear year = academic.year(unit, schoolClass.year());
        if (period < 1 || period > year.periods()) throw new BusinessException("Etapa avaliativa inválida.");
        long expected = jdbc.sql("""
                SELECT count(*) FROM enrollments e CROSS JOIN subjects s
                WHERE e.class=:class AND e.status='Ativa' AND s.class=:class AND s.evaluation_mode='Notas'
                """).param("class", classId).query(Long.class).single();
        long registered = jdbc.sql("""
                SELECT count(*) FROM marks m JOIN enrollments e ON e.id=m.enrollment JOIN subjects s ON s.id=m.subject
                WHERE e.class=:class AND s.class=:class AND s.evaluation_mode='Notas' AND m.period=:period AND e.status='Ativa'
                """).param("class", classId).param("period", period).query(Long.class).single();
        if (expected == 0 || registered != expected)
            throw new BusinessException("Existem lançamentos pendentes. Esperados: " + expected + ", registrados: " + registered + ".");
        jdbc.sql("INSERT INTO closures(class,period) VALUES (:class,:period) ON CONFLICT DO NOTHING")
                .param("class", classId).param("period", period).update();
    }

    public List<Map<String, Object>> results(int unit, int classId) {
        AcademicService.SchoolClass schoolClass = academic.schoolClass(unit, classId);
        if (!"Notas".equals(schoolClass.evaluationMode())
                && academic.subjects(unit, classId).stream().noneMatch(item -> "Notas".equals(item.evaluationMode()))) {
            return List.of();
        }
        AcademicService.AcademicYear year = academic.year(unit, schoolClass.year());
        return jdbc.sql("""
                SELECT e.id enrollment,p.id student,p.name student_name,s.id subject,s.name subject_name,
                       round(avg(m.grade)::numeric,2) mean,
                       round((100.0*(sum(m.lessons)-sum(m.absences))/nullif(sum(m.lessons),0))::numeric,2) attendance,
                       count(m.period) registered_periods,
                       CASE WHEN count(m.period)=0 THEN 'Sem lançamento'
                            WHEN count(m.period) < :periods OR
                              (SELECT count(*) FROM closures z WHERE z.class=:class AND z.period BETWEEN 1 AND :periods) < :periods
                              THEN 'Parcial'
                            WHEN avg(m.grade)>=:grade AND 100.0*(sum(m.lessons)-sum(m.absences))/nullif(sum(m.lessons),0)>=:attendance
                              THEN 'Aprovado' ELSE 'Em recuperação' END status
                FROM enrollments e JOIN people p ON p.id=e.student JOIN subjects s ON s.class=e.class
                LEFT JOIN marks m ON m.enrollment=e.id AND m.subject=s.id AND m.period BETWEEN 1 AND :periods
                WHERE e.unit=:unit AND e.class=:class AND e.status='Ativa' AND s.evaluation_mode='Notas'
                GROUP BY e.id,p.id,p.name,s.id,s.name ORDER BY p.name,s.name
                """).param("unit", unit).param("class", classId).param("grade", year.minGrade())
                .param("periods", year.periods()).param("attendance", year.minAttendance()).query().listOfRows();
    }
}
