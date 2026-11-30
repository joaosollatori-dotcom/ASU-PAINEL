package br.com.asu.painel.intelligence;

import br.com.asu.painel.access.RequirePermission;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/intelligence")
public class IntelligenceController {
    private final IntelligenceService service;

    public IntelligenceController(IntelligenceService service) {
        this.service = service;
    }

    @GetMapping("/insights")
    @RequirePermission("intelligence.read")
    List<IntelligenceService.Insight> insights(@PathVariable int unitId) {
        return service.insights(unitId);
    }
}
