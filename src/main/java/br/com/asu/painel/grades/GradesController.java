package br.com.asu.painel.grades;

import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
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
@RequestMapping("/api/v1/units/{unitId}/classes/{classId}")
public class GradesController {
    private final GradesService service;
    public GradesController(GradesService service) { this.service = service; }

    @GetMapping("/diary") List<GradesService.Mark> diary(@PathVariable int unitId, @PathVariable int classId,
            @RequestParam int subject, @RequestParam int period) { return service.diary(unitId, classId, subject, period); }
    @PutMapping("/diary") List<GradesService.Mark> save(@PathVariable int unitId, @PathVariable int classId,
            @Valid @RequestBody GradesService.DiaryInput input) { return service.saveDiary(unitId, classId, input); }
    @PostMapping("/periods/{period}/close") @ResponseStatus(HttpStatus.NO_CONTENT)
    void close(@PathVariable int unitId, @PathVariable int classId, @PathVariable int period) {
        service.closePeriod(unitId, classId, period);
    }
    @GetMapping("/results") List<Map<String, Object>> results(@PathVariable int unitId, @PathVariable int classId) {
        return service.results(unitId, classId);
    }
}
