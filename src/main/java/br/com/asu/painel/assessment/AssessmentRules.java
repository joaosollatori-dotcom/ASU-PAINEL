package br.com.asu.painel.assessment;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

public final class AssessmentRules {
    private AssessmentRules() {}

    public record Grade(BigDecimal value, BigDecimal weight) {}

    public static BigDecimal weightedAverage(List<Grade> grades, int scale, RoundingMode rounding) {
        if (grades == null || grades.isEmpty()) throw new IllegalArgumentException("Informe ao menos uma nota.");
        BigDecimal weighted = BigDecimal.ZERO, weights = BigDecimal.ZERO;
        for (Grade grade : grades) {
            if (grade.value() == null || grade.weight() == null || grade.weight().signum() <= 0)
                throw new IllegalArgumentException("Nota e peso devem ser válidos.");
            weighted = weighted.add(grade.value().multiply(grade.weight()));
            weights = weights.add(grade.weight());
        }
        return weighted.divide(weights, scale, rounding);
    }

    public static BigDecimal score(List<String> answers, List<String> key) {
        if (answers == null || key == null || key.isEmpty() || answers.size() != key.size())
            throw new IllegalArgumentException("Gabarito e respostas devem possuir o mesmo tamanho.");
        long correct = 0;
        for (int index = 0; index < key.size(); index++)
            if (key.get(index).equalsIgnoreCase(answers.get(index))) correct++;
        return BigDecimal.valueOf(correct).multiply(BigDecimal.TEN)
                .divide(BigDecimal.valueOf(key.size()), 2, RoundingMode.HALF_UP);
    }

    public static BigDecimal requireNumericGrade(BigDecimal value, BigDecimal maximum) {
        if (value == null || maximum == null || value.signum() < 0 || value.compareTo(maximum) > 0)
            throw new IllegalArgumentException("Nota fora da escala configurada.");
        return value;
    }
}
