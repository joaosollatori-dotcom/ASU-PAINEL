package br.com.asu.painel.access;

import br.com.asu.painel.common.BusinessException;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

@Service
public class SupabaseAuthClient {
    public record Session(String accessToken, String refreshToken, long expiresIn, String userId, String email) {}
    public record UserInfo(String id, String email, String phone) {}

    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE =
            new ParameterizedTypeReference<>() {};

    private final String baseUrl;
    private final String anonKey;
    private final String serviceRoleKey;
    private final RestClient client;

    public SupabaseAuthClient(@Value("${asu.auth.supabase-url:}") String baseUrl,
                              @Value("${asu.auth.anon-key:}") String anonKey,
                              @Value("${asu.auth.service-role-key:}") String serviceRoleKey) {
        this.baseUrl = trim(baseUrl);
        this.anonKey = trim(anonKey);
        this.serviceRoleKey = trim(serviceRoleKey);
        this.client = this.baseUrl.isBlank() ? null : RestClient.builder().baseUrl(this.baseUrl).build();
    }

    public boolean configured() { return client != null && !anonKey.isBlank(); }
    public boolean canInvite() { return configured() && !serviceRoleKey.isBlank(); }

    public Session login(String email, String password) {
        requireConfigured();
        try {
            Map<String, Object> response = client.post().uri("/auth/v1/token?grant_type=password")
                    .header("apikey", anonKey).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("email", email, "password", password))
                    .retrieve().body(MAP_TYPE);
            return session(response);
        } catch (RestClientResponseException error) {
            int status = error.getStatusCode().value();
            if (status == 400 || status == 401) throw new UnauthorizedException("E-mail ou senha inválidos.");
            if (status == 429) throw new BusinessException("Muitas tentativas. Aguarde alguns minutos e tente novamente.");
            throw new BusinessException("Serviço de autenticação indisponível. Tente novamente.");
        } catch (RestClientException error) {
            throw new BusinessException("Serviço de autenticação indisponível. Tente novamente.");
        }
    }

    public void sendOtp(String email) {
        requireConfigured();
        try {
            client.post().uri("/auth/v1/otp")
                    .header("apikey", anonKey).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("email", email, "create_user", false))
                    .retrieve().toBodilessEntity();
        } catch (RestClientResponseException error) {
            if (error.getStatusCode().value() == 429) {
                throw new BusinessException("Muitos códigos solicitados. Aguarde alguns minutos e tente novamente.");
            }
            throw new BusinessException("Não foi possível enviar o código de verificação.");
        } catch (RestClientException error) {
            throw new BusinessException("Serviço de e-mail indisponível. Tente novamente.");
        }
    }

    public Session verifyOtp(String email, String code) {
        requireConfigured();
        try {
            Map<String, Object> response = client.post().uri("/auth/v1/verify")
                    .header("apikey", anonKey).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("type", "email", "email", email, "token", code))
                    .retrieve().body(MAP_TYPE);
            return session(response);
        } catch (RestClientResponseException error) {
            int status = error.getStatusCode().value();
            if (status == 400 || status == 401 || status == 403) throw new UnauthorizedException("Código inválido ou expirado.");
            throw new BusinessException("Serviço de autenticação indisponível. Tente novamente.");
        } catch (RestClientException error) {
            throw new BusinessException("Serviço de autenticação indisponível. Tente novamente.");
        }
    }

    public UserInfo user(String accessToken) {
        requireConfigured();
        try {
            Map<String, Object> response = client.get().uri("/auth/v1/user")
                    .header("apikey", anonKey).header("Authorization", "Bearer " + accessToken)
                    .retrieve().body(MAP_TYPE);
            return new UserInfo(string(response.get("id")), string(response.get("email")), string(response.get("phone")));
        } catch (RestClientResponseException error) {
            throw new UnauthorizedException("Sessão expirada. Entre novamente.");
        } catch (RestClientException error) {
            throw new BusinessException("Serviço de autenticação indisponível. Tente novamente.");
        }
    }

    public Session refresh(String refreshToken) {
        requireConfigured();
        try {
            Map<String, Object> response = client.post().uri("/auth/v1/token?grant_type=refresh_token")
                    .header("apikey", anonKey).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("refresh_token", refreshToken))
                    .retrieve().body(MAP_TYPE);
            return session(response);
        } catch (RestClientResponseException error) {
            throw new UnauthorizedException("Sessão expirada. Entre novamente.");
        } catch (RestClientException error) {
            throw new BusinessException("Serviço de autenticação indisponível. Tente novamente.");
        }
    }

    public void logout(String accessToken) {
        if (!configured() || accessToken == null || accessToken.isBlank()) return;
        try {
            client.post().uri("/auth/v1/logout")
                    .header("apikey", anonKey).header("Authorization", "Bearer " + accessToken)
                    .retrieve().toBodilessEntity();
        } catch (RestClientException ignored) {
            // A sessão local é revogada de qualquer forma.
        }
    }

    public String invite(String email) {
        requireAdminConfigured();
        try {
            Map<String, Object> response = client.post().uri("/auth/v1/invite")
                    .header("apikey", serviceRoleKey).header("Authorization", "Bearer " + serviceRoleKey)
                    .contentType(MediaType.APPLICATION_JSON).body(Map.of("email", email))
                    .retrieve().body(MAP_TYPE);
            return string(response == null ? null : response.get("action_link"));
        } catch (RestClientResponseException error) {
            if (error.getStatusCode().value() == 422) {
                // A conta já existe; o convite não é reenviado, mas o acesso continua válido.
                return null;
            }
            throw new BusinessException("Não foi possível enviar o convite por e-mail.");
        } catch (RestClientException error) {
            throw new BusinessException("Serviço de convite indisponível. Tente novamente.");
        }
    }

    private Session session(Map<String, Object> response) {
        if (response == null || response.get("access_token") == null) {
            throw new UnauthorizedException("Não foi possível concluir a autenticação.");
        }
        Object userValue = response.get("user");
        String userId = null;
        String email = null;
        if (userValue instanceof Map<?, ?> user) {
            userId = string(user.get("id"));
            email = string(user.get("email"));
        }
        if (userId == null || userId.isBlank()) {
            throw new UnauthorizedException("Não foi possível concluir a autenticação.");
        }
        Number expires = response.get("expires_in") instanceof Number number ? number : 3600;
        return new Session(string(response.get("access_token")), string(response.get("refresh_token")),
                expires.longValue(), userId, email);
    }

    private void requireConfigured() {
        if (!configured()) {
            throw new BusinessException("Autenticação não configurada. Defina SUPABASE_URL e SUPABASE_ANON_KEY.");
        }
    }

    private void requireAdminConfigured() {
        requireConfigured();
        if (serviceRoleKey.isBlank()) {
            throw new BusinessException("SUPABASE_SERVICE_ROLE_KEY não configurada para enviar convites.");
        }
    }

    private static String string(Object value) { return value == null ? null : String.valueOf(value); }
    private static String trim(String value) { return value == null ? "" : value.trim().replaceAll("/+$", ""); }
}
