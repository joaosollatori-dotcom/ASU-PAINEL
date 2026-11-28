package br.com.asu.painel.access;

import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/domain/access")
public class AccessScopeController {
    public record AccessCheck(AccessScope.Grant grant, int unit, Integer schoolClass, Integer person) {}

    @PostMapping("/check") Map<String, Boolean> check(@RequestBody AccessCheck input) {
        return Map.of("allowed", AccessScope.allows(input.grant(), input.unit(), input.schoolClass(), input.person()));
    }
}
