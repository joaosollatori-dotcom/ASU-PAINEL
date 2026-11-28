package br.com.asu.painel.stock;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class StockService {
    private final JdbcClient jdbc;
    private final NetworkService network;
    public StockService(JdbcClient jdbc, NetworkService network) { this.jdbc = jdbc; this.network = network; }

    public record Item(int id, int unit, String name, String code, String measure, long balance) {}
    public record ItemInput(@NotBlank String name, @NotBlank String code, @NotBlank String measure) {}
    public record Movement(int id, int unit, int item, String itemName, int delta, String note, OffsetDateTime createdAt) {}
    public record MovementInput(@NotNull Integer item, @NotBlank String direction, @Min(1) int quantity, String note) {}

    public List<Item> items(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT i.id,i.unit,i.name,i.code,i.measure,coalesce(sum(m.delta),0) balance
                FROM stock_items i LEFT JOIN stock_movements m ON m.item=i.id AND m.unit=i.unit
                WHERE i.unit=:unit GROUP BY i.id ORDER BY i.name
                """).param("unit", unit).query(Item.class).list();
    }

    @Transactional
    public Item createItem(int unit, ItemInput input) {
        network.requireUnit(unit);
        int id = jdbc.sql("INSERT INTO stock_items(unit,name,code,measure) VALUES (:unit,:name,:code,:measure) RETURNING id")
                .param("unit", unit).param("name", input.name().trim()).param("code", input.code().trim())
                .param("measure", input.measure().trim()).query(Integer.class).single();
        return items(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public List<Movement> movements(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT m.id,m.unit,m.item,i.name itemName,m.delta,m.note,m.created_at createdAt
                FROM stock_movements m JOIN stock_items i ON i.id=m.item AND i.unit=m.unit
                WHERE m.unit=:unit ORDER BY m.id DESC
                """).param("unit", unit).query(Movement.class).list();
    }

    @Transactional
    public Movement move(int unit, MovementInput input) {
        Item item = items(unit).stream().filter(value -> value.id() == input.item()).findFirst()
                .orElseThrow(() -> new NotFoundException("Material não encontrado."));
        jdbc.sql("SELECT pg_advisory_xact_lock(:item)").param("item", item.id()).query(Long.class).single();
        long balance = jdbc.sql("SELECT coalesce(sum(delta),0) FROM stock_movements WHERE unit=:unit AND item=:item")
                .param("unit", unit).param("item", item.id()).query(Long.class).single();
        int delta = switch (input.direction()) {
            case "Entrada" -> input.quantity();
            case "Saída" -> -input.quantity();
            default -> throw new BusinessException("Movimento deve ser Entrada ou Saída.");
        };
        if (balance + delta < 0) throw new BusinessException("Saldo insuficiente. Disponível: " + balance + ".");
        int id = jdbc.sql("INSERT INTO stock_movements(unit,item,delta,note) VALUES (:unit,:item,:delta,:note) RETURNING id")
                .param("unit", unit).param("item", item.id()).param("delta", delta)
                .param("note", input.note() == null ? "" : input.note().trim()).query(Integer.class).single();
        return movements(unit).stream().filter(value -> value.id() == id).findFirst().orElseThrow();
    }
}
