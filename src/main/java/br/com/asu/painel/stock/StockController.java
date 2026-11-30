package br.com.asu.painel.stock;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/stock")
public class StockController {
    private final StockService service;
    public StockController(StockService service) { this.service = service; }

    @GetMapping("/items") List<StockService.Item> items(@PathVariable int unitId) { return service.items(unitId); }
    @PostMapping("/items") @ResponseStatus(HttpStatus.CREATED)
    StockService.Item item(@PathVariable int unitId, @Valid @RequestBody StockService.ItemInput input) {
        return service.createItem(unitId, input);
    }
    @PutMapping("/items/{id}") StockService.Item updateItem(@PathVariable int unitId, @PathVariable int id,
            @Valid @RequestBody StockService.ItemInput input) { return service.updateItem(unitId, id, input); }
    @GetMapping("/movements") List<StockService.Movement> movements(@PathVariable int unitId) { return service.movements(unitId); }
    @PostMapping("/movements") @ResponseStatus(HttpStatus.CREATED)
    StockService.Movement movement(@PathVariable int unitId, @Valid @RequestBody StockService.MovementInput input) {
        return service.move(unitId, input);
    }
}
