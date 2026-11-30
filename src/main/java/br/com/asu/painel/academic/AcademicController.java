package br.com.asu.painel.academic;

import br.com.asu.painel.access.RequirePermission;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/academic")
public class AcademicController {
    private final AcademicService service;
    public AcademicController(AcademicService service) { this.service = service; }

    @GetMapping("/years") List<AcademicService.AcademicYear> years(@PathVariable int unitId) { return service.years(unitId); }
    @PostMapping("/years") @ResponseStatus(HttpStatus.CREATED)
    AcademicService.AcademicYear createYear(@PathVariable int unitId, @Valid @RequestBody AcademicService.AcademicYearInput input) {
        return service.createYear(unitId, input);
    }
    @GetMapping("/classes") List<AcademicService.SchoolClass> classes(@PathVariable int unitId) { return service.classes(unitId); }
    @PostMapping("/classes") @ResponseStatus(HttpStatus.CREATED)
    AcademicService.SchoolClass createClass(@PathVariable int unitId, @Valid @RequestBody AcademicService.ClassInput input) {
        return service.createClass(unitId, input);
    }
    @GetMapping("/subjects") List<AcademicService.Subject> subjects(@PathVariable int unitId,
            @RequestParam(required = false) Integer classId) { return service.subjects(unitId, classId); }
    @PostMapping("/subjects") @ResponseStatus(HttpStatus.CREATED)
    AcademicService.Subject createSubject(@PathVariable int unitId, @Valid @RequestBody AcademicService.SubjectInput input) {
        return service.createSubject(unitId, input);
    }
    @PutMapping("/years/{id}") AcademicService.AcademicYear updateYear(@PathVariable int unitId, @PathVariable int id, @Valid @RequestBody AcademicService.AcademicYearInput input) { return service.updateYear(unitId, id, input); }
    @PutMapping("/classes/{id}") AcademicService.SchoolClass updateClass(@PathVariable int unitId, @PathVariable int id, @Valid @RequestBody AcademicService.ClassInput input) { return service.updateClass(unitId, id, input); }
    @PutMapping("/subjects/{id}") AcademicService.Subject updateSubject(@PathVariable int unitId, @PathVariable int id, @Valid @RequestBody AcademicService.SubjectInput input) { return service.updateSubject(unitId, id, input); }
    @DeleteMapping("/classes/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @RequirePermission("academic.manage")
    void deleteClass(@PathVariable int unitId, @PathVariable int id) { service.deleteClass(unitId, id); }
    @DeleteMapping("/years/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @RequirePermission("academic.manage")
    void deleteYear(@PathVariable int unitId, @PathVariable int id) { service.deleteYear(unitId, id); }

}
