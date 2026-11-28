package br.com.asu.painel.reports;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class IndicatorsServiceTest {
    @Test
    void calculatesDropoutRateWithoutDivisionByZero() {
        assertThat(IndicatorsService.dropoutRate(10, 2)).isEqualByComparingTo("20.00");
        assertThat(IndicatorsService.dropoutRate(0, 0)).isEqualByComparingTo("0.00");
    }

    @Test
    void identifiesStudentsAtRiskByGradeAndAttendance() {
        var results = List.of(
                new IndicatorsService.StudentResult(1, "Ana", 5.5, 90.0),
                new IndicatorsService.StudentResult(2, "Beto", 8.0, 70.0),
                new IndicatorsService.StudentResult(3, "Caio", 8.0, 90.0));

        assertThat(IndicatorsService.atRisk(results, 6.0, 75.0))
                .extracting(IndicatorsService.StudentResult::studentName)
                .containsExactly("Ana", "Beto");
    }
}
