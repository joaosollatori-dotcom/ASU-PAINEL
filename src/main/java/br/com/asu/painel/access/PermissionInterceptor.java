package br.com.asu.painel.access;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;

@Component
public class PermissionInterceptor implements HandlerInterceptor {
    private final AccessService accessService;
    private final RoutePermissionPolicy policy;

    @Value("${asu.auth.enabled:false}") private boolean enabled;

    public PermissionInterceptor(AccessService accessService, RoutePermissionPolicy policy) {
        this.accessService = accessService;
        this.policy = policy;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!enabled || "OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
        String path = request.getRequestURI();
        if (!path.startsWith("/api/") || path.startsWith("/api/v1/auth/") || path.startsWith("/api/v1/reenrollment/")) {
            return true;
        }
        AuthContext context = AuthContextHolder.require();
        String permission = null;
        if (handler instanceof HandlerMethod method) {
            RequirePermission annotation = method.getMethodAnnotation(RequirePermission.class);
            if (annotation == null) annotation = method.getBeanType().getAnnotation(RequirePermission.class);
            if (annotation != null) permission = annotation.value();
        }
        if (permission == null) {
            RoutePermissionPolicy.Decision decision = policy.decide(request.getMethod(), path);
            if (!decision.matched()) throw new AccessDeniedException("Rota não autorizada.");
            permission = decision.permission();
        }
        Integer unit = unit(request);
        boolean unitScoped = path.startsWith("/api/v1/units/") || path.startsWith("/api/v1/access/");
        if (unit == null && unitScoped && !context.allowedUnits().isEmpty()) unit = context.allowedUnits().get(0);
        if (unit != null) {
            if (!context.allowedUnits().contains(unit)) {
                throw new AccessDeniedException("Você não tem acesso a esta unidade.");
            }
            context.setUnitId(unit);
            context.setPermissions(accessService.permissionsFor(context.appUserId(), unit));
            context.setProfileCodes(accessService.profileCodesFor(context.appUserId(), unit));
        }
        if (permission != null && !context.hasPermission(permission)) {
            throw new AccessDeniedException("Você não tem permissão para esta ação.");
        }
        enforceTeacherClass(context, request);
        return true;
    }

    private Integer unit(HttpServletRequest request) {
        Object attribute = request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        if (attribute instanceof Map<?, ?> variables) {
            for (String key : List.of("unitId", "unit")) {
                Object value = variables.get(key);
                if (value != null) return parse(value);
            }
            if (request.getRequestURI().matches("^/api/v1/units/[^/]+$")) {
                Object value = variables.get("id");
                if (value != null) return parse(value);
            }
        }
        String header = request.getHeader("X-ASU-Unit");
        if (header != null && !header.isBlank()) return parse(header);
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if ("asu_unit".equals(cookie.getName())) return parse(cookie.getValue());
            }
        }
        return null;
    }

    private void enforceTeacherClass(AuthContext context, HttpServletRequest request) {
        if (!context.profileCodes().contains("TEACHER")) return;
        if (context.isNetworkAdmin() || context.profileCodes().contains("UNIT_DIRECTOR")
                || context.profileCodes().contains("PEDAGOGICAL")) return;
        Object attribute = request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        if (!(attribute instanceof Map<?, ?> variables)) return;
        Object value = variables.get("classId") != null ? variables.get("classId") : variables.get("schoolClass");
        if (value == null && request.getRequestURI().matches("^/api/v1/units/[^/]+/classes/[^/]+$")) {
            value = variables.get("id");
        }
        if (value == null) return;
        Integer classId = parse(value);
        if (classId == null) return;
        if (context.unitId() == null || !accessService.canAccessClass(context.appUserId(), context.unitId(), classId)) {
            throw new AccessDeniedException("Você só pode acessar as turmas em que leciona.");
        }
    }

    private static Integer parse(Object value) {
        try { return Integer.valueOf(String.valueOf(value).trim()); }
        catch (NumberFormatException error) { return null; }
    }
}
