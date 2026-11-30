package br.com.asu.painel.intelligence;

import br.com.asu.painel.network.NetworkService;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
public class IntelligenceService {
    private final JdbcClient jdbc;
    private final NetworkService network;

    public IntelligenceService(JdbcClient jdbc, NetworkService network) {
        this.jdbc = jdbc;
        this.network = network;
    }

    public record Insight(String key, String title, String description, String severity, long count, String action) {}

    public List<Insight> insights(int unit) {
        network.requireUnit(unit);
        List<Insight> insights = new ArrayList<>();
        add(insights, "photos", "Fotos pendentes",
                "Participantes ainda sem foto na ficha.", "info", count("""
                        SELECT count(*) FROM people p WHERE p.unit=:unit AND (p.photo IS NULL)
                          AND (p.category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=p.id AND pr.role='Aluno'))
                        """, unit), "#alunos");
        add(insights, "documents", "Documentos pendentes",
                "Matrículas ativas com documentação incompleta.", "warning", count("""
                        SELECT count(*) FROM enrollments e WHERE e.unit=:unit AND e.status='Ativa'
                          AND e.document_status IN ('Pendente','Incompleto')
                        """, unit), "#matriculas");
        add(insights, "pre-enrollment", "Pré-matrículas em aberto",
                "Inscrições aguardando análise ou enturmação.", "warning", count("""
                        SELECT count(*) FROM enrollment_applications a WHERE a.unit=:unit
                          AND a.status IN ('Recebida','Em análise','Deferida')
                        """, unit), "#prematriculas");
        add(insights, "attendance", "Frequência em atenção",
                "Participantes com frequência abaixo de 75%.", "critical", count("""
                        SELECT count(*) FROM (
                          SELECT e.student,100.0*sum(m.lessons-m.absences)/nullif(sum(m.lessons),0) pct
                          FROM marks m JOIN enrollments e ON e.id=m.enrollment
                          WHERE e.unit=:unit GROUP BY e.student
                        ) x WHERE x.pct < 75
                        """, unit), "#resultados");
        add(insights, "grades", "Média em atenção",
                "Participantes com média abaixo de 5,0.", "critical", count("""
                        SELECT count(*) FROM (
                          SELECT e.student,avg(m.grade) average FROM marks m JOIN enrollments e ON e.id=m.enrollment
                          WHERE e.unit=:unit GROUP BY e.student
                        ) x WHERE x.average < 5
                        """, unit), "#resultados");
        add(insights, "teachers", "Atividades sem educador",
                "Atividades cadastradas que ainda não têm educador responsável.", "warning", count("""
                        SELECT count(*) FROM subjects s WHERE s.unit=:unit AND s.teacher IS NULL
                        """, unit), "#disciplinas");
        add(insights, "lesson-plans", "Planejamentos em rascunho",
                "Planos de aula criados e ainda não finalizados.", "info", count("""
                        SELECT count(*) FROM lesson_plans WHERE unit=:unit AND status='RASCUNHO'
                        """, unit), "#aulas");
        add(insights, "events", "Próximos eventos",
                "Eventos planejados ou em andamento.", "info", count("""
                        SELECT count(*) FROM unit_events WHERE unit=:unit AND status <> 'CANCELADO'
                          AND starts_at >= now()
                        """, unit), "#eventos");
        add(insights, "access", "Solicitações de acesso",
                "Pedidos de acesso aguardando análise.", "warning", count("""
                        SELECT count(*) FROM access_requests WHERE unit=:unit AND status='PENDING'
                        """, unit), "#solicitacoes");
        return insights;
    }

    private long count(String sql, int unit) {
        Long value = jdbc.sql(sql).param("unit", unit).query(Long.class).single();
        return value == null ? 0 : value;
    }

    private void add(List<Insight> insights, String key, String title, String description, String severity,
                     long count, String action) {
        if (count > 0) insights.add(new Insight(key, title, description, severity, count, action));
    }
}
