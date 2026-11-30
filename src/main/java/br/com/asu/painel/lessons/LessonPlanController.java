package br.com.asu.painel.lessons;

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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/lesson-plans")
public class LessonPlanController {
    private final LessonPlanService service;

    public LessonPlanController(LessonPlanService service) {
        this.service = service;
    }

    @GetMapping
    @RequirePermission("lessons.read")
    List<LessonPlanService.LessonPlan> list(@PathVariable int unitId,
                                            @RequestParam(required = false) Integer classId) {
        return service.list(unitId, classId);
    }

    @PostMapping
    @RequirePermission("lessons.manage")
    @ResponseStatus(HttpStatus.CREATED)
    LessonPlanService.LessonPlan create(@PathVariable int unitId,
                                        @RequestBody LessonPlanService.LessonPlanInput input) {
        return service.create(unitId, input);
    }

    @PutMapping("/{id}")
    @RequirePermission("lessons.manage")
    LessonPlanService.LessonPlan update(@PathVariable int unitId, @PathVariable long id,
                                        @RequestBody LessonPlanService.LessonPlanInput input) {
        return service.update(unitId, id, input);
    }

    @DeleteMapping("/{id}")
    @RequirePermission("lessons.manage")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable int unitId, @PathVariable long id) {
        service.delete(unitId, id);
    }
}
