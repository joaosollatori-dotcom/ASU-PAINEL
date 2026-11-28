package br.com.asu.painel.enrollment;

import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/enrollments")
public class EnrollmentController {
    private final EnrollmentService service;
    public EnrollmentController(EnrollmentService service) { this.service = service; }

    @GetMapping List<EnrollmentService.Enrollment> list(@PathVariable int unitId,
            @RequestParam(defaultValue = "") String status) { return service.list(unitId, status); }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    EnrollmentService.Enrollment create(@PathVariable int unitId, @Valid @RequestBody EnrollmentService.EnrollmentInput input) {
        return service.create(unitId, input);
    }
    @PatchMapping("/{id}/status") EnrollmentService.Enrollment status(@PathVariable int unitId, @PathVariable int id,
            @RequestBody Map<String, String> input) { return service.setStatus(unitId, id, input.getOrDefault("status", "")); }
    @PostMapping("/{id}/class-transfer") EnrollmentService.Enrollment classTransfer(@PathVariable int unitId,
            @PathVariable int id, @RequestBody Map<String, Integer> input) { return service.transferClass(unitId, id, input.get("destinationClass")); }
    @PostMapping("/{id}/reenrollment") EnrollmentService.Enrollment reenroll(@PathVariable int unitId,
            @PathVariable int id, @Valid @RequestBody EnrollmentService.ReenrollmentInput input) { return service.reenroll(unitId, id, input); }
    @PostMapping("/{id}/unit-transfer") EnrollmentService.Enrollment unitTransfer(@PathVariable int unitId,
            @PathVariable int id, @Valid @RequestBody EnrollmentService.TransferInput input) { return service.transferUnit(unitId, id, input); }
}
