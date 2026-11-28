package br.com.asu.painel.reports;

import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/indicators")
public class IndicatorsController {
    private final IndicatorsService service;
    public IndicatorsController(IndicatorsService service) { this.service = service; }

    @GetMapping Map<String, Object> summary(@PathVariable int unitId,
            @RequestParam(required = false) Integer year) { return service.summary(unitId, year); }

    @GetMapping("/risk") List<IndicatorsService.StudentResult> risk(@PathVariable int unitId,
            @RequestParam(required = false) Integer year,
            @RequestParam(defaultValue = "6") double minGrade,
            @RequestParam(defaultValue = "75") double minAttendance) {
        return service.risk(unitId, year, minGrade, minAttendance);
    }
}
