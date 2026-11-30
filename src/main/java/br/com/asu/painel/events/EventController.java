package br.com.asu.painel.events;

import br.com.asu.painel.access.RequirePermission;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/events")
public class EventController {
    private final EventService service;

    public EventController(EventService service) {
        this.service = service;
    }

    @GetMapping
    @RequirePermission("events.read")
    List<EventService.UnitEvent> list(@PathVariable int unitId) {
        return service.list(unitId);
    }

    @PostMapping
    @RequirePermission("events.manage")
    @ResponseStatus(HttpStatus.CREATED)
    EventService.UnitEvent create(@PathVariable int unitId, @RequestBody EventService.EventInput input) {
        return service.create(unitId, input);
    }

    @PutMapping("/{id}")
    @RequirePermission("events.manage")
    EventService.UnitEvent update(@PathVariable int unitId, @PathVariable long id,
                                  @RequestBody EventService.EventInput input) {
        return service.update(unitId, id, input);
    }

    @DeleteMapping("/{id}")
    @RequirePermission("events.manage")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable int unitId, @PathVariable long id) {
        service.delete(unitId, id);
    }
}
