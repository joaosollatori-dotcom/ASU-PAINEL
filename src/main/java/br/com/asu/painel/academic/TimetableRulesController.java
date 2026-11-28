package br.com.asu.painel.academic;

import java.util.List;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/domain/academic/timetable")
public class TimetableRulesController {
    @PostMapping("/conflicts")
    List<TimetableRules.Conflict> conflicts(@RequestBody List<TimetableRules.Slot> slots) {
        return TimetableRules.conflicts(slots);
    }
}
