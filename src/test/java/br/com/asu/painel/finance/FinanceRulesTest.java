package br.com.asu.painel.finance;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

class FinanceRulesTest {
    @Test
    void appliesScholarshipAndFineWithoutProducingNegativeCharge() {
        assertThat(FinanceRules.netAmount(new BigDecimal("1000"), new BigDecimal("20"),
                new BigDecimal("15"), new BigDecimal("10"))).isEqualByComparingTo("795.00");
        assertThatThrownBy(() -> FinanceRules.netAmount(new BigDecimal("100"), new BigDecimal("110"),
                BigDecimal.ZERO, BigDecimal.ZERO)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void calculatesOutstandingBalance() {
        assertThat(FinanceRules.outstanding(new BigDecimal("805"), new BigDecimal("300")))
                .isEqualByComparingTo("505.00");
    }
}
