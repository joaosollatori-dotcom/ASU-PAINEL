package br.com.asu.painel.enrollment;

import br.com.asu.painel.access.RequirePermission;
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
@RequestMapping("/api/v1/units/{unitId}/students")
public class StudentController {
    private final StudentService service;
    public StudentController(StudentService service) { this.service = service; }

    @GetMapping List<StudentService.StudentSummary> search(@PathVariable int unitId,
            @RequestParam(defaultValue = "") String query) { return service.search(unitId, query); }

    @GetMapping("/{studentId}") StudentService.StudentDetail get(@PathVariable int unitId,
            @PathVariable int studentId) { return service.require(unitId, studentId); }

    @GetMapping("/{studentId}/stars")
    @RequirePermission("grades.read")
    StudentService.StarRating stars(@PathVariable int unitId, @PathVariable int studentId) {
        return service.stars(unitId, studentId);
    }

    @PostMapping ResponseEntity<StudentService.StudentDetail> create(@PathVariable int unitId,
            @Valid @RequestBody StudentService.StudentInput input) {
        StudentService.StudentDetail created = service.create(unitId, input);
        return ResponseEntity.created(URI.create("/api/v1/units/" + unitId + "/students/" + created.student().id())).body(created);
    }

    @PutMapping("/{studentId}") StudentService.StudentDetail update(@PathVariable int unitId,
            @PathVariable int studentId, @Valid @RequestBody StudentService.StudentInput input) {
        return service.update(unitId, studentId, input);
    }
    @PutMapping("/{studentId}/guardians") StudentService.StudentDetail linkGuardian(@PathVariable int unitId,
            @PathVariable int studentId, @Valid @RequestBody StudentService.ResponsibilityInput input) {
        return service.linkGuardian(unitId, studentId, input);
    }

}
