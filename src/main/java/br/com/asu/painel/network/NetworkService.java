package br.com.asu.painel.network;

import br.com.asu.painel.access.AccessCache;
import br.com.asu.painel.common.NotFoundException;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NetworkService {
    private final JdbcClient jdbc;
    private final AccessCache cache;

    public NetworkService(JdbcClient jdbc, AccessCache cache) {
        this.jdbc = jdbc;
        this.cache = cache;
    }

    public record Unit(int id, String name, String address, String logo) {}
    public record UnitInput(@NotBlank String name, String address, String logo) {}

    public List<Unit> units() {
        return cache.get("network:units", 300_000, () -> jdbc.sql(
                "SELECT id,name,coalesce(address,'') address,coalesce(logo,'') logo FROM units ORDER BY id")
                .query(Unit.class).list());
    }

    public List<Unit> units(List<Integer> allowed) {
        return units().stream().filter(unit -> allowed.contains(unit.id())).toList();
    }

    public Unit requireUnit(int id) {
        return cache.get("network:unit:" + id, 300_000, () -> jdbc.sql(
                "SELECT id,name,coalesce(address,'') address,coalesce(logo,'') logo FROM units WHERE id=:id")
                .param("id", id).query(Unit.class).optional()
                .orElseThrow(() -> new NotFoundException("Unidade escolar não encontrada.")));
    }

    @Transactional
    public Unit create(UnitInput input) {
        int id = jdbc.sql("INSERT INTO units(name,address,logo) VALUES (:name,:address,:logo) RETURNING id")
                .param("name", input.name().trim()).param("address", clean(input.address())).param("logo", clean(input.logo()))
                .query(Integer.class).single();
        cache.invalidatePrefix("network:");
        return requireUnit(id);
    }

    @Transactional
    public Unit update(int id, UnitInput input) {
        requireUnit(id);
        jdbc.sql("UPDATE units SET name=:name,address=:address,logo=:logo WHERE id=:id")
                .param("id", id).param("name", input.name().trim()).param("address", clean(input.address()))
                .param("logo", clean(input.logo())).update();
        cache.invalidatePrefix("network:");
        return requireUnit(id);
    }

    public Map<String, Object> dashboard() {
        return dashboard(null);
    }

    public Map<String, Object> dashboard(List<Integer> allowed) {
        List<Map<String, Object>> units = jdbc.sql("""
                SELECT u.id,u.name,
                  (SELECT count(*) FROM people p WHERE p.unit=u.id
                     AND (p.category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=p.id AND pr.role='Aluno'))) students,
                  (SELECT count(*) FROM classes c WHERE c.unit=u.id) classes,
                  (SELECT count(*) FROM enrollments e WHERE e.unit=u.id AND e.status='Ativa') active_enrollments,
                  (SELECT count(*) FROM subjects s WHERE s.unit=u.id AND s.teacher IS NULL) subjects_without_teacher
                FROM units u ORDER BY u.id
                """).query().listOfRows();
        if (allowed != null) {
            units = units.stream().filter(row -> allowed.contains(((Number) row.get("id")).intValue())).toList();
        }
        long students = units.stream().mapToLong(row -> ((Number) row.get("students")).longValue()).sum();
        long classes = units.stream().mapToLong(row -> ((Number) row.get("classes")).longValue()).sum();
        long enrollments = units.stream().mapToLong(row -> ((Number) row.get("active_enrollments")).longValue()).sum();
        long missingTeachers = units.stream().mapToLong(row -> ((Number) row.get("subjects_without_teacher")).longValue()).sum();
        return Map.of("totals", Map.of("students", students, "classes", classes, "activeEnrollments", enrollments,
                "subjectsWithoutTeacher", missingTeachers), "units", units);
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
