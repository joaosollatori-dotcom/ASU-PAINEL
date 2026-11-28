package br.com.asu.painel.assessment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import org.junit.jupiter.api.Test;

class AssessmentRulesTest {
    @Test
    void calculatesWeightedAverageUsingConfiguredRounding() {
        var entries = List.of(
                new AssessmentRules.Grade(new BigDecimal("8.5"), new BigDecimal("2")),
                new AssessmentRules.Grade(new BigDecimal("6.0"), new BigDecimal("1")));

        assertThat(AssessmentRules.weightedAverage(entries, 1, RoundingMode.HALF_UP))
                .isEqualByComparingTo("7.7");
    }

    @Test
    void scoresAnswerSheetAndRejectsOutOfRangeNumericGrades() {
        assertThat(AssessmentRules.score(List.of("A", "B", "C"), List.of("A", "D", "C")))
                .isEqualByComparingTo("6.67");
        assertThatThrownBy(() -> AssessmentRules.requireNumericGrade(new BigDecimal("10.1"), BigDecimal.TEN))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
