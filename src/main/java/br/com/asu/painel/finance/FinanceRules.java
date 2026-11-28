package br.com.asu.painel.finance;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class FinanceRules {
    private static final BigDecimal HUNDRED = new BigDecimal("100");
    private FinanceRules() {}

    public static BigDecimal netAmount(BigDecimal gross, BigDecimal scholarshipPercent,
            BigDecimal discount, BigDecimal fine) {
        requireNonNegative(gross, scholarshipPercent, discount, fine);
        if (scholarshipPercent.compareTo(HUNDRED) > 0)
            throw new IllegalArgumentException("Percentual de bolsa não pode superar 100%.");
        BigDecimal scholarship = gross.multiply(scholarshipPercent).divide(HUNDRED, 2, RoundingMode.HALF_UP);
        BigDecimal result = gross.subtract(scholarship).subtract(discount).add(fine);
        if (result.signum() < 0) throw new IllegalArgumentException("A cobrança não pode resultar negativa.");
        return result.setScale(2, RoundingMode.HALF_UP);
    }

    public static BigDecimal outstanding(BigDecimal charge, BigDecimal paid) {
        requireNonNegative(charge, paid);
        return charge.subtract(paid).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
    }

    private static void requireNonNegative(BigDecimal... values) {
        for (BigDecimal value : values)
            if (value == null || value.signum() < 0) throw new IllegalArgumentException("Valores não podem ser negativos.");
    }
}
