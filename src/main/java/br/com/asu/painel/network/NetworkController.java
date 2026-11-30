package br.com.asu.painel.network;

import br.com.asu.painel.access.AuthContextHolder;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class NetworkController {
    private final NetworkService service;
    public NetworkController(NetworkService service) { this.service = service; }

    @GetMapping("/dashboard") Map<String, Object> dashboard() {
        return service.dashboard(AuthContextHolder.require().allowedUnits());
    }
    @GetMapping("/units") List<NetworkService.Unit> units() {
        return service.units(AuthContextHolder.require().allowedUnits());
    }
    @GetMapping("/units/{id}") NetworkService.Unit unit(@PathVariable int id) { return service.requireUnit(id); }

    @PostMapping("/units")
    ResponseEntity<NetworkService.Unit> create(@Valid @RequestBody NetworkService.UnitInput input) {
        NetworkService.Unit unit = service.create(input);
        return ResponseEntity.created(URI.create("/api/v1/units/" + unit.id())).body(unit);
    }

    @PutMapping("/units/{id}") NetworkService.Unit update(@PathVariable int id, @Valid @RequestBody NetworkService.UnitInput input) {
        return service.update(id, input);
    }
}
