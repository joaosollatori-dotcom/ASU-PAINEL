package br.com.asu.painel.people;

import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/people")
public class PeopleController {
    private final PeopleService service;
    public PeopleController(PeopleService service) { this.service = service; }

    @GetMapping List<PeopleService.Person> search(@PathVariable int unitId,
            @RequestParam(defaultValue = "") String query, @RequestParam(defaultValue = "") String category,
            @RequestParam(defaultValue = "") String missing) { return service.search(unitId, query, category, missing); }
    @GetMapping("/duplicates") List<PeopleService.Person> duplicates(@PathVariable int unitId) { return service.duplicateContacts(unitId); }
    @GetMapping("/{id}") PeopleService.Person get(@PathVariable int unitId, @PathVariable int id) { return service.require(unitId, id); }

    @PostMapping ResponseEntity<PeopleService.Person> create(@PathVariable int unitId, @Valid @RequestBody PeopleService.PersonInput input) {
        PeopleService.Person person = service.create(unitId, input);
        return ResponseEntity.created(URI.create("/api/v1/units/" + unitId + "/people/" + person.id())).body(person);
    }
    @PutMapping("/{id}") PeopleService.Person update(@PathVariable int unitId, @PathVariable int id,
            @Valid @RequestBody PeopleService.PersonInput input) { return service.update(unitId, id, input); }
    @GetMapping("/{id}/roles") List<String> roles(@PathVariable int unitId,@PathVariable int id){return service.roles(unitId,id);}
    @PutMapping("/{id}/roles") List<String> addRoles(@PathVariable int unitId,@PathVariable int id,@RequestBody PeopleService.RolesInput input){return service.addRoles(unitId,id,input);}

}
