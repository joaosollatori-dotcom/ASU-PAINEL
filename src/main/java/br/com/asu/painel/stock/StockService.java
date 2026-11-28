package br.com.asu.painel.stock;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import java.math.BigDecimal;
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

    public record Item(int id, int unit, String name, String code, String measure, BigDecimal balance) {}
    public record ItemInput(@NotBlank String name, @NotBlank String code, @NotBlank String measure) {}
    public record Movement(int id, int unit, int item, String itemName, BigDecimal delta, String note, String purpose, String recipientType, Integer person, String recipientReference, OffsetDateTime createdAt) {}
    public record MovementInput(@NotNull Integer item, @NotBlank String direction, @NotNull @DecimalMin("0.001") @Digits(integer=12, fraction=3) BigDecimal quantity, String note, String purpose, String recipientType, Integer person, String recipientReference) {}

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
        return item(unit, id);
    }

    public List<Movement> movements(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT m.id,m.unit,m.item,i.name itemName,m.delta,m.note,m.purpose,m.recipient_type recipientType,m.person,m.recipient_reference recipientReference,m.created_at createdAt
                FROM stock_movements m JOIN stock_items i ON i.id=m.item AND i.unit=m.unit
                WHERE m.unit=:unit ORDER BY m.id DESC
                """).param("unit", unit).query(Movement.class).list();
    }

    @Transactional
    public Movement move(int unit, MovementInput input) {
        network.requireUnit(unit);
        // Every movement of this item shares the transaction lock, including uniform deliveries.
        int itemId = jdbc.sql("SELECT id FROM stock_items WHERE unit=:unit AND id=:id")
                .param("unit", unit).param("id", input.item()).query(Integer.class).optional()
                .orElseThrow(() -> new NotFoundException("Material não encontrado."));
        jdbc.sql("SELECT pg_advisory_xact_lock(:item)").param("item", itemId).query().singleRow();
        BigDecimal balance = jdbc.sql("SELECT coalesce(sum(delta),0) FROM stock_movements WHERE unit=:unit AND item=:item")
                .param("unit", unit).param("item", itemId).query(BigDecimal.class).single();
        BigDecimal delta = switch (input.direction()) {
            case "Entrada" -> input.quantity();
            case "Saída" -> input.quantity().negate();
            default -> throw new BusinessException("Movimento deve ser Entrada ou Saída.");
        };
        if (balance.add(delta).signum() < 0) throw new BusinessException("Saldo insuficiente. Disponível: " + balance + ".");
        String purpose = input.purpose() == null ? "Movimento" : input.purpose();
        if (!List.of("Movimento", "Consumo interno", "Ajuste", "Distribuição").contains(purpose)) throw new BusinessException("Finalidade inválida.");
        if ("Distribuição".equals(purpose)) {
            if (!"Saída".equals(input.direction())) throw new BusinessException("Distribuição exige saída de estoque.");
            if (!List.of("Pessoa", "Família", "Grupo", "Evento", "Outro").contains(clean(input.recipientType()))) throw new BusinessException("Informe o tipo de destinatário.");
            if ("Pessoa".equals(input.recipientType())) {
                if (input.person() == null || !jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE unit=:unit AND id=:id)").param("unit", unit).param("id", input.person()).query(Boolean.class).single()) throw new BusinessException("Selecione uma pessoa desta unidade.");
            } else if (clean(input.recipientReference()).isEmpty()) throw new BusinessException("Identifique o destinatário ou evento da entrega.");
        }
        int id = jdbc.sql("INSERT INTO stock_movements(unit,item,delta,note,purpose,recipient_type,person,recipient_reference) VALUES (:unit,:item,:delta,:note,:purpose,:type,:person,:reference) RETURNING id")
                .param("unit", unit).param("item", itemId).param("delta", delta)
                .param("note", clean(input.note())).param("purpose", purpose)
                .param("type", "Distribuição".equals(purpose) ? clean(input.recipientType()) : "")
                .param("person", "Distribuição".equals(purpose) && "Pessoa".equals(input.recipientType()) ? input.person() : null)
                .param("reference", "Distribuição".equals(purpose) ? clean(input.recipientReference()) : "").query(Integer.class).single();
        return jdbc.sql("""
                SELECT m.id,m.unit,m.item,i.name itemName,m.delta,m.note,m.purpose,m.recipient_type recipientType,
                       m.person,m.recipient_reference recipientReference,m.created_at createdAt
                FROM stock_movements m JOIN stock_items i ON i.id=m.item AND i.unit=m.unit
                WHERE m.unit=:unit AND m.id=:id
                """).param("unit", unit).param("id", id).query(Movement.class).single();
    }

    private Item item(int unit, int id) {
        return jdbc.sql("""
                SELECT i.id,i.unit,i.name,i.code,i.measure,coalesce(sum(m.delta),0) balance
                FROM stock_items i LEFT JOIN stock_movements m ON m.item=i.id AND m.unit=i.unit
                WHERE i.unit=:unit AND i.id=:id GROUP BY i.id
                """).param("unit", unit).param("id", id).query(Item.class).single();
    }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
