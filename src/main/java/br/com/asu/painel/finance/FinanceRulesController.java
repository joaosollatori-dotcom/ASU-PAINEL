package br.com.asu.painel.finance;

import java.math.BigDecimal;
import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/domain/finance")
public class FinanceRulesController {
    public record NetAmountInput(BigDecimal gross, BigDecimal scholarshipPercent, BigDecimal discount, BigDecimal fine) {}
    public record OutstandingInput(BigDecimal charge, BigDecimal paid) {}

    @PostMapping("/net-amount") Map<String, BigDecimal> netAmount(@RequestBody NetAmountInput input) {
        return Map.of("netAmount", FinanceRules.netAmount(input.gross(), input.scholarshipPercent(), input.discount(), input.fine()));
    }

    @PostMapping("/outstanding") Map<String, BigDecimal> outstanding(@RequestBody OutstandingInput input) {
        return Map.of("outstanding", FinanceRules.outstanding(input.charge(), input.paid()));
    }
}
