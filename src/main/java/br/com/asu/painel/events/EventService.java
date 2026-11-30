package br.com.asu.painel.events;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventService {
    private final JdbcClient jdbc;
    private final NetworkService network;

    public EventService(JdbcClient jdbc, NetworkService network) {
        this.jdbc = jdbc;
        this.network = network;
    }

    public record UnitEvent(long id, int unit, String title, String description, OffsetDateTime startsAt,
                            OffsetDateTime endsAt, String location, String status, String checklist,
                            String createdAt) {}

    public record EventInput(String title, String description, String startsAt, String endsAt, String location,
                             String status, String checklist) {}

    public List<UnitEvent> list(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT id,unit,title,description,starts_at startsAt,ends_at endsAt,location,status,checklist,
                       created_at createdAt
                FROM unit_events WHERE unit=:unit ORDER BY starts_at DESC NULLS LAST,created_at DESC
                """).param("unit", unit).query(UnitEvent.class).list();
    }

    @Transactional
    public UnitEvent create(int unit, EventInput input) {
        network.requireUnit(unit);
        validate(input);
        int id = jdbc.sql("""
                INSERT INTO unit_events(unit,title,description,starts_at,ends_at,location,status,checklist)
                VALUES (:unit,:title,:description,:starts,:ends,:location,:status,:checklist) RETURNING id
                """).param("unit", unit).param("title", input.title().trim())
                .param("description", clean(input.description())).param("starts", instant(input.startsAt()))
                .param("ends", instant(input.endsAt())).param("location", clean(input.location()))
                .param("status", status(input.status())).param("checklist", clean(input.checklist()))
                .query(Integer.class).single();
        return list(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public UnitEvent update(int unit, long id, EventInput input) {
        network.requireUnit(unit);
        validate(input);
        int changed = jdbc.sql("""
                UPDATE unit_events SET title=:title,description=:description,starts_at=:starts,ends_at=:ends,
                  location=:location,status=:status,checklist=:checklist,updated_at=now()
                WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).param("title", input.title().trim())
                .param("description", clean(input.description())).param("starts", instant(input.startsAt()))
                .param("ends", instant(input.endsAt())).param("location", clean(input.location()))
                .param("status", status(input.status())).param("checklist", clean(input.checklist())).update();
        if (changed == 0) throw new NotFoundException("Evento não encontrado nesta unidade.");
        return list(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public void delete(int unit, long id) {
        network.requireUnit(unit);
        int changed = jdbc.sql("DELETE FROM unit_events WHERE unit=:unit AND id=:id")
                .param("unit", unit).param("id", id).update();
        if (changed == 0) throw new NotFoundException("Evento não encontrado nesta unidade.");
    }

    private static void validate(EventInput input) {
        if (input == null || input.title() == null || input.title().isBlank()) {
            throw new BusinessException("Informe o nome do evento.");
        }
    }

    private static OffsetDateTime instant(String value) {
        if (value == null || value.isBlank()) return null;
        try { return OffsetDateTime.parse(value.trim()); }
        catch (RuntimeException ignored) {
            try { return LocalDateTime.parse(value.trim()).atOffset(ZoneOffset.UTC); }
            catch (RuntimeException error) { throw new BusinessException("Data ou hora do evento inválida."); }
        }
    }

    private static String status(String value) {
        String status = value == null || value.isBlank() ? "PLANEJADO" : value.trim().toUpperCase();
        if (!List.of("PLANEJADO", "EM_ANDAMENTO", "CONCLUIDO", "CANCELADO").contains(status)) {
            throw new BusinessException("Situação do evento inválida.");
        }
        return status;
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
