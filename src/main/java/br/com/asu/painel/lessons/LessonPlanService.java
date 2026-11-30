package br.com.asu.painel.lessons;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LessonPlanService {
    private final JdbcClient jdbc;
    private final NetworkService network;

    public LessonPlanService(JdbcClient jdbc, NetworkService network) {
        this.jdbc = jdbc;
        this.network = network;
    }

    public record LessonPlan(long id, int unit, Integer classId, String className, Integer subjectId,
                             String subjectName, Integer teacherId, String teacherName, String title,
                             LocalDate scheduledOn, String status, String objective, String provocation,
                             String referencesText, String warmup, String creation, String sharing,
                             String resources, String evaluation, String notes, String createdAt) {}

    public record LessonPlanInput(Integer classId, Integer subjectId, Integer teacherId, String title,
                                  String scheduledOn, String status, String objective, String provocation,
                                  String referencesText, String warmup, String creation, String sharing,
                                  String resources, String evaluation, String notes) {}

    public List<LessonPlan> list(int unit, Integer classId) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT lp.id,lp.unit,lp.class,lp.subject,lp.teacher,lp.title,lp.scheduled_on,lp.status,
                       lp.objective,lp.provocation,lp.references_text,lp.warmup,lp.creation,lp.sharing,
                       lp.resources,lp.evaluation,lp.notes,lp.created_at,
                       c.name class_name,s.name subject_name,p.name teacher_name
                FROM lesson_plans lp
                LEFT JOIN classes c ON c.id=lp.class AND c.unit=lp.unit
                LEFT JOIN subjects s ON s.id=lp.subject AND s.unit=lp.unit
                LEFT JOIN people p ON p.id=lp.teacher AND p.unit=lp.unit
                WHERE lp.unit=:unit AND (:classId IS NULL OR lp.class=:classId)
                ORDER BY lp.scheduled_on DESC NULLS LAST,lp.created_at DESC
                """).param("unit", unit).param("classId", classId).query((rs, rowNum) -> new LessonPlan(
                rs.getLong("id"), rs.getInt("unit"), (Integer) rs.getObject("class"), rs.getString("class_name"),
                (Integer) rs.getObject("subject"), rs.getString("subject_name"), (Integer) rs.getObject("teacher"),
                rs.getString("teacher_name"), rs.getString("title"),
                rs.getObject("scheduled_on", LocalDate.class), rs.getString("status"), rs.getString("objective"),
                rs.getString("provocation"), rs.getString("references_text"), rs.getString("warmup"),
                rs.getString("creation"), rs.getString("sharing"), rs.getString("resources"),
                rs.getString("evaluation"), rs.getString("notes"), rs.getString("created_at"))).list();
    }

    @Transactional
    public LessonPlan create(int unit, LessonPlanInput input) {
        network.requireUnit(unit);
        validate(unit, input);
        int id = jdbc.sql("""
                INSERT INTO lesson_plans(unit,class,subject,teacher,title,scheduled_on,status,objective,provocation,
                  references_text,warmup,creation,sharing,resources,evaluation,notes)
                VALUES (:unit,:class,:subject,:teacher,:title,:date,:status,:objective,:provocation,
                  :references,:warmup,:creation,:sharing,:resources,:evaluation,:notes) RETURNING id
                """).param("unit", unit).param("class", input.classId()).param("subject", input.subjectId())
                .param("teacher", input.teacherId()).param("title", input.title().trim())
                .param("date", parseDate(input.scheduledOn())).param("status", status(input.status()))
                .param("objective", clean(input.objective())).param("provocation", clean(input.provocation()))
                .param("references", clean(input.referencesText())).param("warmup", clean(input.warmup()))
                .param("creation", clean(input.creation())).param("sharing", clean(input.sharing()))
                .param("resources", clean(input.resources())).param("evaluation", clean(input.evaluation()))
                .param("notes", clean(input.notes())).query(Integer.class).single();
        return list(unit, null).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public LessonPlan update(int unit, long id, LessonPlanInput input) {
        network.requireUnit(unit);
        validate(unit, input);
        int changed = jdbc.sql("""
                UPDATE lesson_plans SET class=:class,subject=:subject,teacher=:teacher,title=:title,
                  scheduled_on=:date,status=:status,objective=:objective,provocation=:provocation,
                  references_text=:references,warmup=:warmup,creation=:creation,sharing=:sharing,
                  resources=:resources,evaluation=:evaluation,notes=:notes,updated_at=now()
                WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).param("class", input.classId())
                .param("subject", input.subjectId()).param("teacher", input.teacherId())
                .param("title", input.title().trim()).param("date", parseDate(input.scheduledOn()))
                .param("status", status(input.status())).param("objective", clean(input.objective()))
                .param("provocation", clean(input.provocation())).param("references", clean(input.referencesText()))
                .param("warmup", clean(input.warmup())).param("creation", clean(input.creation()))
                .param("sharing", clean(input.sharing())).param("resources", clean(input.resources()))
                .param("evaluation", clean(input.evaluation())).param("notes", clean(input.notes())).update();
        if (changed == 0) throw new NotFoundException("Planejamento não encontrado nesta unidade.");
        return list(unit, null).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public void delete(int unit, long id) {
        network.requireUnit(unit);
        int changed = jdbc.sql("DELETE FROM lesson_plans WHERE unit=:unit AND id=:id")
                .param("unit", unit).param("id", id).update();
        if (changed == 0) throw new NotFoundException("Planejamento não encontrado nesta unidade.");
    }

    private void validate(int unit, LessonPlanInput input) {
        if (input == null || input.title() == null || input.title().isBlank()) {
            throw new BusinessException("Informe o título do planejamento.");
        }
        if (input.classId() != null && !exists("SELECT EXISTS(SELECT 1 FROM classes WHERE id=:id AND unit=:unit)",
                input.classId(), unit)) throw new BusinessException("Turma inválida para esta unidade.");
        if (input.subjectId() != null) {
            if (input.classId() == null || !exists("SELECT EXISTS(SELECT 1 FROM subjects WHERE id=:id AND class=:class AND unit=:unit)",
                    input.subjectId(), input.classId(), unit)) {
                throw new BusinessException("Atividade inválida para a turma selecionada.");
            }
        }
        if (input.teacherId() != null && !exists("SELECT EXISTS(SELECT 1 FROM people WHERE id=:id AND unit=:unit)",
                input.teacherId(), unit)) throw new BusinessException("Educador inválido para esta unidade.");
    }

    private boolean exists(String sql, Integer id, int unit) {
        return Boolean.TRUE.equals(jdbc.sql(sql).param("id", id).param("unit", unit)
                .query(Boolean.class).single());
    }

    private boolean exists(String sql, Integer id, Integer classId, int unit) {
        return Boolean.TRUE.equals(jdbc.sql(sql).param("id", id).param("class", classId).param("unit", unit)
                .query(Boolean.class).single());
    }

    private static LocalDate parseDate(String value) {
        if (value == null || value.isBlank()) return null;
        try { return LocalDate.parse(value.trim()); }
        catch (RuntimeException error) { throw new BusinessException("Data da aula inválida."); }
    }

    private static String status(String value) {
        String status = value == null || value.isBlank() ? "RASCUNHO" : value.trim().toUpperCase();
        if (!List.of("RASCUNHO", "PRONTO", "APLICADO", "ARQUIVADO").contains(status)) {
            throw new BusinessException("Situação do planejamento inválida.");
        }
        return status;
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
