package br.com.asu.painel.access;

import br.com.asu.painel.common.BusinessException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class AuthFilter extends OncePerRequestFilter {
    private final AccessService accessService;
    private final SupabaseAuthClient auth;
    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final AccessCache cache;
    private final Map<String, CachedUser> users = new ConcurrentHashMap<>();
    private final Map<String, Long> touched = new ConcurrentHashMap<>();

    @Value("${asu.auth.enabled:false}") private boolean enabled;

    public AuthFilter(AccessService accessService, SupabaseAuthClient auth, JdbcClient jdbc, ObjectMapper json,
                      AccessCache cache) {
        this.accessService = accessService;
        this.auth = auth;
        this.jdbc = jdbc;
        this.json = json;
        this.cache = cache;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
        if (!path.startsWith("/api/")) return true;
        return path.equals("/api/v1/auth/login")
                || path.equals("/api/v1/auth/verify")
                || path.equals("/api/v1/auth/magic")
                || path.equals("/api/v1/auth/resend")
                || path.equals("/api/v1/auth/refresh")
                || path.equals("/api/v1/auth/access-request")
                || path.startsWith("/api/v1/reenrollment/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!enabled) {
            AuthContextHolder.set(AuthContext.development());
            try { chain.doFilter(request, response); }
            finally { AuthContextHolder.clear(); }
            return;
        }
        String token = token(request);
        if (token == null || token.isBlank()) {
            unauthorized(response, "Autenticação necessária.");
            return;
        }
        try {
            SupabaseAuthClient.UserInfo user = cachedUser(token);
            if (user == null || user.id() == null || user.id().isBlank()) {
                unauthorized(response, "Sessão inválida.");
                return;
            }
            String tokenHash = AccessService.hash(token);
            Boolean sessionValid = cache.get("session:" + tokenHash, 15_000, () -> {
                Map<String, Object> session = jdbc.sql("""
                        SELECT (revoked_at IS NOT NULL) revoked,(expires_at < now()) expired
                        FROM user_sessions WHERE token_hash=:hash ORDER BY created_at DESC LIMIT 1
                        """).param("hash", tokenHash).query().listOfRows().stream().findFirst().orElse(null);
                return session != null && !Boolean.TRUE.equals(session.get("revoked"))
                        && !Boolean.TRUE.equals(session.get("expired"));
            });
            if (!Boolean.TRUE.equals(sessionValid)) {
                unauthorized(response, "Sessão expirada. Entre novamente.");
                return;
            }
            touch(tokenHash);
            AuthContext context = accessService.contextFor(UUID.fromString(user.id()), user.email());
            if (context == null) {
                forbidden(response, "Não há acesso configurado para este e-mail.");
                return;
            }
            request.setAttribute("asu.token", token);
            AuthContextHolder.set(context);
            chain.doFilter(request, response);
        } catch (UnauthorizedException error) {
            unauthorized(response, error.getMessage());
        } catch (AccessDeniedException error) {
            forbidden(response, error.getMessage());
        } catch (BusinessException error) {
            error(response, 503, error.getMessage());
        } catch (IllegalArgumentException error) {
            unauthorized(response, "Sessão inválida.");
        } finally {
            AuthContextHolder.clear();
        }
    }

    private SupabaseAuthClient.UserInfo cachedUser(String token) {
        String key = AccessService.hash(token);
        long now = System.currentTimeMillis();
        CachedUser cached = users.get(key);
        if (cached != null && cached.expiresAt() > now) return cached.user();
        SupabaseAuthClient.UserInfo user = auth.user(token);
        if (user != null) {
            users.put(key, new CachedUser(user, now + 30_000));
            if (users.size() > 1000) users.entrySet().removeIf(entry -> entry.getValue().expiresAt() <= now);
        }
        return user;
    }

    private void touch(String tokenHash) {
        long now = System.currentTimeMillis();
        Long previous = touched.get(tokenHash);
        if (previous != null && now - previous < 60_000) return;
        jdbc.sql("UPDATE user_sessions SET last_seen_at=now() WHERE token_hash=:hash")
                .param("hash", tokenHash).update();
        touched.put(tokenHash, now);
        if (touched.size() > 5_000) touched.entrySet().removeIf(entry -> entry.getValue() < now - 300_000);
    }

    private static String token(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) return header.substring(7);
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if ("asu_session".equals(cookie.getName())) return cookie.getValue();
            }
        }
        return null;
    }

    private void unauthorized(HttpServletResponse response, String message) throws IOException {
        error(response, 401, message);
    }

    private void forbidden(HttpServletResponse response, String message) throws IOException {
        error(response, 403, message);
    }

    private record CachedUser(SupabaseAuthClient.UserInfo user, long expiresAt) {}

    private void error(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write(json.writeValueAsString(Map.of("message", message == null ? "Não autorizado." : message)));
    }
}
