package br.com.asu.painel.access;

import java.util.List;
import org.springframework.stereotype.Component;
import org.springframework.util.AntPathMatcher;

@Component
public class RoutePermissionPolicy {
    public record Decision(boolean matched, String permission) {}
    private record Rule(String method, String pattern, String permission) {}

    private final AntPathMatcher matcher = new AntPathMatcher();
    private final List<Rule> rules = List.of(
            rule("GET", "/api/v1/dashboard", null),
            rule("GET", "/api/v1/units", null),
            rule("POST", "/api/v1/units", "network.manage"),
            rule("GET", "/api/v1/units/*", null),
            rule("PUT", "/api/v1/units/*", "network.manage"),

            rule("GET", "/api/v1/units/*/students/*/documents/**", "documents.read"),
            rule("POST", "/api/v1/units/*/students/*/documents/**", "documents.manage"),
            rule("PUT", "/api/v1/units/*/students/*/documents/**", "documents.manage"),
            rule("GET", "/api/v1/units/*/students/*/document-expectations", "documents.read"),
            rule("PUT", "/api/v1/units/*/students/*/document-expectations", "documents.manage"),
            rule("POST", "/api/v1/units/*/students/*/uniforms", "stock.manage"),
            rule("POST", "/api/v1/units/*/students/*/pre-enrollment", "enrollment.create"),
            rule("GET", "/api/v1/units/*/students/**", "people.read"),
            rule("POST", "/api/v1/units/*/students/**", "people.create"),
            rule("PUT", "/api/v1/units/*/students/**", "people.update"),
            rule("DELETE", "/api/v1/units/*/students/**", "people.delete"),

            rule("GET", "/api/v1/units/*/people/**", "people.read"),
            rule("POST", "/api/v1/units/*/people/**", "people.create"),
            rule("PUT", "/api/v1/units/*/people/**", "people.update"),
            rule("DELETE", "/api/v1/units/*/people/**", "people.delete"),

            rule("GET", "/api/v1/units/*/required-documents", "documents.read"),
            rule("POST", "/api/v1/units/*/required-documents", "documents.manage"),
            rule("PUT", "/api/v1/units/*/required-documents/**", "documents.manage"),

            rule("GET", "/api/v1/units/*/uniforms", "stock.read"),
            rule("PUT", "/api/v1/units/*/uniforms/*/status", "stock.manage"),

            rule("GET", "/api/v1/units/*/enrollments/report.csv", "reports.read"),
            rule("GET", "/api/v1/units/*/enrollments/**", "enrollment.read"),
            rule("POST", "/api/v1/units/*/enrollments/**", "enrollment.update"),
            rule("PUT", "/api/v1/units/*/enrollments/**", "enrollment.update"),
            rule("PATCH", "/api/v1/units/*/enrollments/**", "enrollment.approve"),

            rule("GET", "/api/v1/units/*/enrollment-applications/*/documents/**", "documents.read"),
            rule("POST", "/api/v1/units/*/enrollment-applications/*/documents/**", "documents.manage"),
            rule("POST", "/api/v1/units/*/enrollment-applications/*/convert", "enrollment.approve"),
            rule("PUT", "/api/v1/units/*/enrollment-applications/*/status", "enrollment.approve"),
            rule("GET", "/api/v1/units/*/enrollment-applications/**", "enrollment.read"),
            rule("POST", "/api/v1/units/*/enrollment-applications/**", "enrollment.create"),
            rule("PUT", "/api/v1/units/*/enrollment-applications/**", "enrollment.approve"),

            rule("GET", "/api/v1/units/*/enrollment-settings/**", "enrollment.read"),
            rule("PUT", "/api/v1/units/*/enrollment-settings/**", "settings.manage"),
            rule("POST", "/api/v1/units/*/enrollment-settings/**", "settings.manage"),
            rule("DELETE", "/api/v1/units/*/enrollment-settings/**", "settings.manage"),

            rule("GET", "/api/v1/units/*/reenrollment-invitations", "enrollment.read"),
            rule("POST", "/api/v1/units/*/reenrollment-invitations/**", "enrollment.update"),

            rule("GET", "/api/v1/units/*/academic/**", "academic.read"),
            rule("POST", "/api/v1/units/*/academic/**", "academic.manage"),
            rule("PUT", "/api/v1/units/*/academic/**", "academic.manage"),
            rule("DELETE", "/api/v1/units/*/academic/**", "academic.manage"),

            rule("GET", "/api/v1/units/*/classes/*/diary", "grades.read"),
            rule("PUT", "/api/v1/units/*/classes/*/diary", "grades.write"),
            rule("POST", "/api/v1/units/*/classes/*/periods/*/close", "grades.close"),
            rule("GET", "/api/v1/units/*/classes/*/results", "grades.read"),
            rule("GET", "/api/v1/units/*/classes/*/meetings/**", "grades.read"),
            rule("POST", "/api/v1/units/*/classes/*/meetings/**", "grades.write"),
            rule("PUT", "/api/v1/units/*/classes/*/meetings/**", "grades.write"),

            rule("GET", "/api/v1/units/*/library/**", "library.read"),
            rule("POST", "/api/v1/units/*/library/**", "library.manage"),
            rule("PUT", "/api/v1/units/*/library/**", "library.manage"),

            rule("GET", "/api/v1/units/*/stock/**", "stock.read"),
            rule("POST", "/api/v1/units/*/stock/**", "stock.manage"),
            rule("PUT", "/api/v1/units/*/stock/**", "stock.manage"),

            rule("GET", "/api/v1/access/**", "users.read"),
            rule("POST", "/api/v1/access/**", "users.manage"),
            rule("PUT", "/api/v1/access/**", "users.manage")
    );

    public Decision decide(String method, String path) {
        String effective = "HEAD".equalsIgnoreCase(method) ? "GET" : method;
        for (Rule rule : rules) {
            if (("*".equals(rule.method) || rule.method.equalsIgnoreCase(effective)) && matcher.match(rule.pattern, path)) {
                return new Decision(true, rule.permission);
            }
        }
        return new Decision(false, null);
    }

    private static Rule rule(String method, String pattern, String permission) {
        return new Rule(method, pattern, permission);
    }
}
