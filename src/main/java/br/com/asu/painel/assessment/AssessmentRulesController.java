package br.com.asu.painel.assessment;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/domain/assessments")
public class AssessmentRulesController {
    public record AverageInput(List<AssessmentRules.Grade> grades, Integer scale, String roundingMode) {}
    public record AnswerSheetInput(List<String> answers, List<String> key) {}

    @PostMapping("/weighted-average") Map<String, BigDecimal> average(@RequestBody AverageInput input) {
        int scale = input.scale() == null ? 2 : Math.max(0, Math.min(input.scale(), 4));
        RoundingMode mode = input.roundingMode() == null ? RoundingMode.HALF_UP : RoundingMode.valueOf(input.roundingMode());
        return Map.of("average", AssessmentRules.weightedAverage(input.grades(), scale, mode));
    }

    @PostMapping("/score-answer-sheet") Map<String, BigDecimal> score(@RequestBody AnswerSheetInput input) {
        return Map.of("score", AssessmentRules.score(input.answers(), input.key()));
    }
}
