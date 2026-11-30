package br.com.asu.painel.access;

import br.com.asu.painel.access.AccessDtos.AccessRequestApproval;
import br.com.asu.painel.access.AccessDtos.AccessRequestInput;
import br.com.asu.painel.access.AccessDtos.AccessRequestView;
import br.com.asu.painel.access.AccessDtos.AccessUpdateInput;
import br.com.asu.painel.access.AccessDtos.ApproveRequestInput;
import br.com.asu.painel.access.AccessDtos.AuditView;
import br.com.asu.painel.access.AccessDtos.ChallengeView;
import br.com.asu.painel.access.AccessDtos.InvitationInput;
import br.com.asu.painel.access.AccessDtos.InvitationView;
import br.com.asu.painel.access.AccessDtos.LoginInput;
import br.com.asu.painel.access.AccessDtos.MagicLinkInput;
import br.com.asu.painel.access.AccessDtos.MeView;
import br.com.asu.painel.access.AccessDtos.MessageView;
import br.com.asu.painel.access.AccessDtos.PermissionOverrideInput;
import br.com.asu.painel.access.AccessDtos.PermissionOverrideView;
import br.com.asu.painel.access.AccessDtos.PermissionView;
import br.com.asu.painel.access.AccessDtos.ProfileInput;
import br.com.asu.painel.access.AccessDtos.ProfileView;
import br.com.asu.painel.access.AccessDtos.ResetInput;
import br.com.asu.painel.access.AccessDtos.ResendInput;
import br.com.asu.painel.access.AccessDtos.ReviewInput;
import br.com.asu.painel.access.AccessDtos.UnitView;
import br.com.asu.painel.access.AccessDtos.UserAccessView;
import br.com.asu.painel.access.AccessDtos.UserPermissionInput;
import br.com.asu.painel.access.AccessDtos.UserPermissionView;
import br.com.asu.painel.access.AccessDtos.VerifyInput;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

@Service
public class AccessService {
    private final JdbcClient jdbc;
    private final SupabaseAuthClient auth;
    private final ObjectMapper json;
    private final AccessCache cache;
    private final SecureRandom random = new SecureRandom();

    @Value("${asu.auth.cookie-secure:false}") private boolean cookieSecure;
    @Value("${asu.auth.cookie-same-site:Lax}") private String cookieSameSite;
    @Value("${asu.auth.session-minutes:60}") private long sessionMinutes;
    @Value("${asu.auth.session-hours:24}") private long sessionHours;
    @Value("${asu.auth.email-verification-enabled:true}") private boolean emailVerificationEnabled;
    @Value("${asu.auth.otp-expiry-minutes:60}") private long otpExpiryMinutes;
    @Value("${asu.auth.invite-expiry-days:7}") private long inviteExpiryDays;

    public AccessService(JdbcClient jdbc, SupabaseAuthClient auth, ObjectMapper json, AccessCache cache) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.json = json;
        this.cache = cache;
    }

    private record ContextSnapshot(Long appUserId, Long identityId, String name, List<Integer> allowedUnits,
                                   Set<String> profileCodes, boolean networkAdmin) {}

    public AuthContext contextFor(UUID userId, String email) {
        ContextSnapshot snapshot = cache.get("context:" + userId, 30_000, () -> loadContext(userId, email));
        if (snapshot == null) return null;
        AuthContext context = new AuthContext(userId, email, snapshot.appUserId(), snapshot.name(),
                snapshot.identityId(), false);
        context.setAllowedUnits(snapshot.allowedUnits());
        context.setProfileCodes(snapshot.profileCodes());
        context.setNetworkAdmin(snapshot.networkAdmin());
        return context;
    }

    private ContextSnapshot loadContext(UUID userId, String email) {
        Map<String, Object> user = row("SELECT id,person_identity,display_name,status FROM app_users WHERE user_id=:userId",
                Map.of("userId", userId));
        Map<String, Object> accepted = acceptPendingInvitations(userId, email, user);
        if (accepted != null) user = accepted;
        if (user == null) user = recognize(userId, email);
        if (user == null) return null;
        String status = string(user.get("status"));
        if (!"ACTIVE".equals(status)) throw new AccessDeniedException("Usuário sem acesso ativo.");
        Long appUserId = number(user.get("id"));
        Long identityId = number(user.get("person_identity"));
        String name = string(user.get("display_name"));
        return new ContextSnapshot(appUserId, identityId, name, allowedUnits(appUserId),
                profileCodesFor(appUserId, null), hasNetworkAdmin(appUserId));
    }

    private Map<String, Object> acceptPendingInvitations(UUID userId, String email, Map<String, Object> existing) {
        if (email == null || email.isBlank()) return existing;
        List<Map<String, Object>> invitations = rows("""
                SELECT i.id,i.person_identity,i.person,i.unit,i.profile,i.valid_from,i.valid_until,i.created_by,i.approved_by,
                       pi.full_name,pi.email,pi.phone_digits
                FROM access_invitations i JOIN person_identity pi ON pi.id=i.person_identity
                WHERE lower(pi.email)=lower(:email) AND i.status IN ('APPROVED','SENT') AND i.expires_at > now()
                ORDER BY i.created_at
                """, Map.of("email", email));
        if (invitations.isEmpty()) return existing;
        Map<String, Object> user = existing;
        if (user == null) {
            Map<String, Object> first = invitations.get(0);
            long id = insert("""
                    INSERT INTO app_users(user_id,person_identity,display_name,status,created_by)
                    VALUES (:userId,:identity,:name,'ACTIVE',:createdBy) RETURNING id
                    """, params(
                    "userId", userId,
                    "identity", first.get("person_identity"),
                    "name", first.get("full_name"),
                    "createdBy", first.get("created_by")));
            user = row("SELECT id,person_identity,display_name,status FROM app_users WHERE id=:id", Map.of("id", id));
        }
        if (!"ACTIVE".equals(string(user.get("status")))) return user;
        Long appUserId = number(user.get("id"));
        for (Map<String, Object> invitation : invitations) {
            int unit = ((Number) invitation.get("unit")).intValue();
            int profile = ((Number) invitation.get("profile")).intValue();
            jdbc.sql("""
                    INSERT INTO user_access(user_id,app_user,profile,unit,active,status,valid_from,valid_until,created_by,approved_by)
                    VALUES (:userId,:appUser,:profile,:unit,true,'ACTIVE',:validFrom,:validUntil,:createdBy,:approvedBy)
                    ON CONFLICT (user_id,profile,unit) DO UPDATE SET active=true,status='ACTIVE',
                      valid_from=excluded.valid_from,valid_until=excluded.valid_until,updated_at=now()
                    """).param("userId", userId).param("appUser", appUserId).param("profile", profile)
                    .param("unit", unit).param("validFrom", invitation.get("valid_from"))
                    .param("validUntil", invitation.get("valid_until")).param("createdBy", invitation.get("created_by"))
                    .param("approvedBy", invitation.get("approved_by")).update();
            if (invitation.get("person") instanceof Number person) {
                jdbc.sql("INSERT INTO user_people(app_user,person,unit) VALUES (:appUser,:person,:unit) ON CONFLICT DO NOTHING")
                        .param("appUser", appUserId).param("person", person.longValue()).param("unit", unit).update();
            } else {
                jdbc.sql("""
                        INSERT INTO user_people(app_user,person,unit)
                        SELECT :appUser,p.id,:unit FROM people p
                        WHERE p.unit=:unit AND (lower(coalesce(p.email,''))=lower(:email)
                          OR (coalesce(:phone,'')<>'' AND regexp_replace(coalesce(p.phone,''),'[^0-9]','','g')=:phone))
                        ON CONFLICT DO NOTHING
                        """).param("appUser", appUserId).param("unit", unit).param("email", email)
                        .param("phone", string(invitation.get("phone_digits"))).update();
            }
            jdbc.sql("UPDATE access_invitations SET status='ACCEPTED',accepted_at=now(),app_user=:appUser WHERE id=:id")
                    .param("appUser", appUserId).param("id", invitation.get("id")).update();
        }
        cache.invalidateAll();
        return user;
    }

    private Map<String, Object> recognize(UUID userId, String email) {
        if (blank(email)) return null;
        Map<String, Object> identity = row("""
                SELECT id,full_name,email,phone_digits,cpf_digits FROM person_identity WHERE lower(email)=lower(:email)
                """, Map.of("email", email));
        if (identity == null) {
            Map<String, Object> person = row("""
                    SELECT name,email,phone FROM people WHERE lower(coalesce(email,''))=lower(:email) ORDER BY id LIMIT 1
                    """, Map.of("email", email));
            if (person == null) return null;
            long identityId = upsertIdentity(string(person.get("name")), email, null, string(person.get("phone")), null);
            identity = row("SELECT id,full_name,email,phone_digits,cpf_digits FROM person_identity WHERE id=:id",
                    Map.of("id", identityId));
        }
        long identityId = ((Number) identity.get("id")).longValue();
        String phone = string(identity.get("phone_digits"));
        List<Map<String, Object>> people = rows("""
                SELECT id,unit,name FROM people
                WHERE lower(coalesce(email,''))=lower(:email)
                ORDER BY unit,id
                """, Map.of("email", email));
        if (people.isEmpty() && !blank(phone)) {
            people = rows("""
                    SELECT id,unit,name FROM people
                    WHERE regexp_replace(coalesce(phone,''),'[^0-9]','','g')=:phone
                    ORDER BY unit,id
                    """, Map.of("phone", phone));
        }
        if (people.isEmpty()) return null;
        Map<Integer, LinkedHashSet<String>> profilesByUnit = new java.util.LinkedHashMap<>();
        for (Map<String, Object> person : people) {
            int unit = ((Number) person.get("unit")).intValue();
            long personId = ((Number) person.get("id")).longValue();
            Set<String> profiles = profilesByUnit.computeIfAbsent(unit, key -> new LinkedHashSet<>());
            List<String> roleNames = jdbc.sql("""
                    SELECT r.name FROM assignments a JOIN roles r ON r.id=a.role
                    WHERE a.person=:person AND a.unit=:unit
                    """).param("person", personId).param("unit", unit).query(String.class).list();
            for (String role : roleNames) profiles.add(profileForRole(role));
            if (exists("SELECT EXISTS(SELECT 1 FROM subjects WHERE teacher=:person AND unit=:unit)", personId, unit)) {
                profiles.add("TEACHER");
            }
            if (exists("SELECT EXISTS(SELECT 1 FROM guardians WHERE guardian=:person AND unit=:unit)", personId, unit)) {
                profiles.add("GUARDIAN");
            }
            if (exists("SELECT EXISTS(SELECT 1 FROM enrollments WHERE student=:person AND unit=:unit AND status='Ativa')", personId, unit)) {
                profiles.add("STUDENT");
            }
        }
        for (Set<String> profiles : profilesByUnit.values()) {
            if (profiles.size() > 1) profiles.remove("READ_ONLY");
        }
        profilesByUnit.entrySet().removeIf(entry -> entry.getValue().isEmpty());
        if (profilesByUnit.isEmpty()) return null;
        long appUserId = insert("""
                INSERT INTO app_users(user_id,person_identity,display_name,status)
                VALUES (:userId,:identity,:name,'ACTIVE') RETURNING id
                """, params("userId", userId, "identity", identityId, "name", string(identity.get("full_name"))));
        for (Map.Entry<Integer, LinkedHashSet<String>> entry : profilesByUnit.entrySet()) {
            int unit = entry.getKey();
            for (String code : entry.getValue()) {
                Integer profileId = jdbc.sql("SELECT id FROM access_profiles WHERE code=:code AND active")
                        .param("code", code).query(Integer.class).optional().orElse(null);
                if (profileId == null) continue;
                jdbc.sql("""
                        INSERT INTO user_access(user_id,app_user,profile,unit,active,status)
                        VALUES (:userId,:appUser,:profile,:unit,true,'ACTIVE')
                        ON CONFLICT (user_id,profile,unit) DO NOTHING
                        """).param("userId", userId).param("appUser", appUserId).param("profile", profileId)
                        .param("unit", unit).update();
            }
            for (Map<String, Object> person : people) {
                if (((Number) person.get("unit")).intValue() != unit) continue;
                jdbc.sql("INSERT INTO user_people(app_user,person,unit) VALUES (:appUser,:person,:unit) ON CONFLICT DO NOTHING")
                        .param("appUser", appUserId).param("person", ((Number) person.get("id")).longValue())
                        .param("unit", unit).update();
            }
        }
        audit(userId, identityId, null, "ACCESS_RECOGNIZED", "app_user", String.valueOf(appUserId), null,
                Map.of("profiles", profilesByUnit), null);
        cache.invalidateAll();
        return row("SELECT id,person_identity,display_name,status FROM app_users WHERE id=:id", Map.of("id", appUserId));
    }

    private boolean exists(String sql, long personId, int unit) {
        return Boolean.TRUE.equals(jdbc.sql(sql).param("person", personId).param("unit", unit).query(Boolean.class).single());
    }

    public Object login(LoginInput input, HttpServletRequest request, HttpServletResponse response) {
        if (input == null || blank(input.email()) || blank(input.password())) {
            throw new BusinessException("Informe e-mail e senha.");
        }
        String email = input.email().trim().toLowerCase();
        SupabaseAuthClient.Session session = auth.login(email, input.password());
        AuthContext context = contextFor(UUID.fromString(session.userId()), email);
        if (context == null) throw new AccessDeniedException("Não há acesso configurado para este e-mail.");
        requireActiveAccess(context);
        if (!emailVerificationEnabled) {
            createSession(context, session, request, response);
            audit(context.userId(), context.personIdentityId(), context.unitId(), "LOGIN_SUCCESS", "auth",
                    maskEmail(email), null, null, request);
            return me(context, null);
        }
        auth.sendOtp(email);
        UUID challengeId = UUID.randomUUID();
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(otpExpiryMinutes);
        jdbc.sql("""
                INSERT INTO login_challenges(id,email,app_user,expires_at)
                VALUES (:id,:email,:appUser,:expiresAt)
                """).param("id", challengeId).param("email", email).param("appUser", context.appUserId())
                .param("expiresAt", expiresAt).update();
        audit(context.userId(), context.personIdentityId(), context.unitId(), "LOGIN_CHALLENGE", "auth",
                maskEmail(email), null, null, request);
        return new ChallengeView(challengeId.toString(), maskEmail(email),
                "Código de verificação enviado para o e-mail cadastrado.", expiresAt.toString());
    }

    public MeView verify(VerifyInput input, HttpServletRequest request, HttpServletResponse response) {
        if (input == null || blank(input.challengeId()) || blank(input.code())) {
            throw new BusinessException("Informe o código de verificação.");
        }
        UUID challengeId;
        try { challengeId = UUID.fromString(input.challengeId()); }
        catch (IllegalArgumentException error) { throw new UnauthorizedException("Desafio de login inválido."); }
        Map<String, Object> challenge = row("""
                SELECT id,email,app_user,attempts,(consumed_at IS NOT NULL) consumed,(expires_at < now()) expired
                FROM login_challenges WHERE id=:id
                """, Map.of("id", challengeId));
        if (challenge == null || truthy(challenge.get("consumed")) || truthy(challenge.get("expired"))
                || ((Number) challenge.get("attempts")).intValue() >= 5) {
            throw new UnauthorizedException("Código inválido ou expirado. Solicite um novo código.");
        }
        String email = string(challenge.get("email"));
        SupabaseAuthClient.Session session;
        try {
            session = auth.verifyOtp(email, input.code().trim());
        } catch (UnauthorizedException error) {
            jdbc.sql("UPDATE login_challenges SET attempts=attempts+1 WHERE id=:id").param("id", challengeId).update();
            audit(null, null, null, "LOGIN_CODE_FAILED", "auth", maskEmail(email), null, null, request);
            throw error;
        }
        jdbc.sql("UPDATE login_challenges SET consumed_at=now() WHERE id=:id").param("id", challengeId).update();
        AuthContext context = contextFor(UUID.fromString(session.userId()), email);
        if (context == null) throw new AccessDeniedException("Não há acesso configurado para este e-mail.");
        requireActiveAccess(context);
        createSession(context, session, request, response);
        audit(context.userId(), context.personIdentityId(), context.unitId(), "LOGIN_SUCCESS", "auth",
                maskEmail(email), null, null, request);
        return me(context, null, false);
    }

    public MeView magic(MagicLinkInput input, HttpServletRequest request, HttpServletResponse response) {
        if (input == null || blank(input.accessToken())) throw new UnauthorizedException("Link de acesso inválido.");
        SupabaseAuthClient.UserInfo user = auth.user(input.accessToken());
        if (user == null || blank(user.id())) throw new UnauthorizedException("Link de acesso inválido.");
        UUID userId;
        try { userId = UUID.fromString(user.id()); }
        catch (IllegalArgumentException error) { throw new UnauthorizedException("Link de acesso inválido."); }
        AuthContext context = contextFor(userId, user.email());
        if (context == null) throw new AccessDeniedException("Não há acesso configurado para este e-mail.");
        requireActiveAccess(context);
        long expires = input.expiresIn() == null ? 3600 : Math.max(60, input.expiresIn());
        createSession(context, new SupabaseAuthClient.Session(input.accessToken(), input.refreshToken(),
                expires, user.id(), user.email()), request, response);
        audit(context.userId(), context.personIdentityId(), context.unitId(), "LOGIN_SUCCESS", "auth",
                maskEmail(user.email()), null, null, request);
        return me(context, null);
    }

    public ChallengeView resend(ResendInput input, HttpServletRequest request) {
        if (input == null || blank(input.challengeId())) throw new BusinessException("Desafio de login inválido.");
        UUID challengeId;
        try { challengeId = UUID.fromString(input.challengeId()); }
        catch (IllegalArgumentException error) { throw new UnauthorizedException("Desafio de login inválido."); }
        Map<String, Object> challenge = row("""
                SELECT email,(consumed_at IS NOT NULL) consumed,(expires_at < now()) expired
                FROM login_challenges WHERE id=:id
                """, Map.of("id", challengeId));
        if (challenge == null || truthy(challenge.get("consumed")) || truthy(challenge.get("expired"))) {
            throw new UnauthorizedException("Código expirado. Entre novamente.");
        }
        String email = string(challenge.get("email"));
        auth.sendOtp(email);
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(otpExpiryMinutes);
        jdbc.sql("UPDATE login_challenges SET expires_at=:expires,attempts=0 WHERE id=:id")
                .param("expires", expiresAt).param("id", challengeId).update();
        audit(null, null, null, "LOGIN_CODE_RESENT", "auth", maskEmail(email), null, null, request);
        return new ChallengeView(challengeId.toString(), maskEmail(email), "Novo código enviado.", expiresAt.toString());
    }

    public MeView refresh(HttpServletRequest request, HttpServletResponse response) {
        String refreshToken = cookie(request, "asu_refresh");
        if (blank(refreshToken)) throw new UnauthorizedException("Sessão expirada. Entre novamente.");
        SupabaseAuthClient.Session session = auth.refresh(refreshToken);
        AuthContext context = contextFor(UUID.fromString(session.userId()), session.email());
        if (context == null) throw new AccessDeniedException("Não há acesso configurado para este e-mail.");
        requireActiveAccess(context);
        String oldToken = cookie(request, "asu_session");
        if (!blank(oldToken)) {
            jdbc.sql("UPDATE user_sessions SET revoked_at=now() WHERE token_hash=:hash AND revoked_at IS NULL")
                    .param("hash", hash(oldToken)).update();
        }
        createSession(context, session, request, response);
        return me(context, selectedUnit(request));
    }

    public MessageView logout(AuthContext context, HttpServletRequest request, HttpServletResponse response) {
        String token = request.getAttribute("asu.token") instanceof String value ? value : cookie(request, "asu_session");
        auth.logout(token);
        if (!blank(token)) {
            jdbc.sql("UPDATE user_sessions SET revoked_at=now() WHERE token_hash=:hash")
                    .param("hash", hash(token)).update();
        }
        clearCookie(response, "asu_session", "/");
        clearCookie(response, "asu_refresh", "/api/v1/auth");
        clearCookie(response, "asu_unit", "/");
        audit(context.userId(), context.personIdentityId(), context.unitId(), "LOGOUT", "auth",
                maskEmail(context.email()), null, null, request);
        cache.invalidateAll();
        return new MessageView("Sessão encerrada.");
    }

    public MeView selectUnit(AuthContext context, int unit, HttpServletResponse response) {
        requireUnitAccess(context, unit);
        setCookie(response, "asu_unit", String.valueOf(unit), Duration.ofDays(30).toSeconds(), "/");
        return me(context, unit);
    }

    public MeView me(AuthContext context, Integer selectedUnit) {
        return me(context, selectedUnit, true);
    }

    public MeView me(AuthContext context, Integer selectedUnit, boolean chooseDefault) {
        List<Map<String, Object>> allUnits = rows("SELECT id,name FROM units ORDER BY id", Map.of());
        List<UnitView> units = new ArrayList<>();
        for (Map<String, Object> unit : allUnits) {
            int id = ((Number) unit.get("id")).intValue();
            if (context.allowedUnits().contains(id)) units.add(new UnitView(id, string(unit.get("name"))));
        }
        Integer unit = selectedUnit;
        if (unit == null) unit = context.unitId();
        if (chooseDefault && (unit == null || !context.allowedUnits().contains(unit))) {
            unit = units.isEmpty() ? null : units.get(0).id();
        }
        if (unit != null && !context.allowedUnits().contains(unit)) unit = null;
        List<String> permissions = List.of();
        List<ProfileView> profiles = List.of();
        if (unit != null) {
            context.setUnitId(unit);
            if (context.dev()) {
                context.setPermissions(Set.of("*"));
                context.setProfileCodes(Set.of("NETWORK_ADMIN"));
                permissions = List.of("*");
                profiles = List.of(new ProfileView(0, "NETWORK_ADMIN", "Administrador da rede", "REDE", 100, "Desenvolvimento"));
            } else {
                context.setPermissions(permissionsFor(context.appUserId(), unit));
                context.setProfileCodes(profileCodesFor(context.appUserId(), unit));
                permissions = context.permissions().stream().sorted().toList();
                profiles = profilesFor(context.appUserId(), unit);
            }
        }
        boolean hasPhoto = context.appUserId() != null && context.appUserId() > 0 && Boolean.TRUE.equals(
                jdbc.sql("SELECT EXISTS(SELECT 1 FROM app_users WHERE id=:id AND photo IS NOT NULL)")
                        .param("id", context.appUserId()).query(Boolean.class).single());
        return new MeView(context.userId(), context.displayName(), context.email(), hasPhoto, units, unit, permissions, profiles);
    }

    public MessageView requestAccess(AccessRequestInput input, HttpServletRequest request) {
        if (input == null || blank(input.fullName()) || input.unit() <= 0) {
            throw new BusinessException("Informe nome e unidade.");
        }
        if (row("SELECT id FROM units WHERE id=:id", Map.of("id", input.unit())) == null) {
            throw new NotFoundException("Unidade não encontrada.");
        }
        insert("""
                INSERT INTO access_requests(full_name,cpf_digits,email,phone_digits,birth_date,unit,message)
                VALUES (:name,:cpf,:email,:phone,:birth,:unit,:message) RETURNING id
                """, params("name", input.fullName().trim(), "cpf", digits(input.cpf()),
                "email", clean(input.email()), "phone", digits(input.phone()),
                "birth", parseDate(input.birthDate()), "unit", input.unit(), "message", clean(input.message())));
        audit(null, null, input.unit(), "ACCESS_REQUESTED", "access_request", maskEmail(input.email()), null, null, request);
        return new MessageView("Solicitação enviada. A direção da unidade fará a análise.");
    }

    public Set<String> permissionsFor(Long appUserId, int unit) {
        if (appUserId == null) return Set.of();
        return cache.get("permissions:" + appUserId + ":" + unit, 60_000,
                () -> permissionsForUncached(appUserId, unit));
    }

    private Set<String> permissionsForUncached(Long appUserId, int unit) {
        if (hasNetworkAdmin(appUserId)) return new LinkedHashSet<>(allPermissions());
        List<String> codes = jdbc.sql("""
                SELECT p.code FROM user_access ua
                JOIN profile_permissions pp ON pp.profile=ua.profile
                JOIN permissions p ON p.id=pp.permission
                WHERE ua.app_user=:appUser AND ua.unit=:unit AND ua.active AND ua.status='ACTIVE'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
                  AND NOT EXISTS (SELECT 1 FROM user_permission_overrides o
                    JOIN permissions op ON op.id=o.permission
                    WHERE o.user_access=ua.id AND op.code=p.code AND o.effect='DENY')
                UNION
                SELECT p.code FROM user_permission_overrides o
                JOIN permissions p ON p.id=o.permission
                JOIN user_access ua ON ua.id=o.user_access
                WHERE ua.app_user=:appUser AND ua.unit=:unit AND ua.active AND ua.status='ACTIVE'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
                  AND o.effect='GRANT'
                """).param("appUser", appUserId).param("unit", unit).query(String.class).list();
        return new LinkedHashSet<>(codes);
    }

    public List<Integer> allowedUnits(Long appUserId) {
        if (appUserId == null) return List.of();
        return cache.get("units:" + appUserId, 60_000, () -> allowedUnitsUncached(appUserId));
    }

    private List<Integer> allowedUnitsUncached(Long appUserId) {
        if (hasNetworkAdmin(appUserId)) {
            return jdbc.sql("SELECT id FROM units ORDER BY id").query(Integer.class).list();
        }
        return jdbc.sql("""
                SELECT DISTINCT ua.unit FROM user_access ua
                WHERE ua.app_user=:appUser AND ua.active AND ua.status='ACTIVE'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
                ORDER BY ua.unit
                """).param("appUser", appUserId).query(Integer.class).list();
    }

    public Set<String> profileCodesFor(Long appUserId, Integer unit) {
        if (appUserId == null) return Set.of();
        String key = "profile-codes:" + appUserId + ":" + (unit == null ? "all" : unit);
        return cache.get(key, 60_000, () -> profileCodesForUncached(appUserId, unit));
    }

    private Set<String> profileCodesForUncached(Long appUserId, Integer unit) {
        String sql = """
                SELECT DISTINCT ap.code FROM user_access ua JOIN access_profiles ap ON ap.id=ua.profile
                WHERE ua.app_user=:appUser AND ua.active AND ua.status='ACTIVE'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
                """ + (unit == null ? "" : " AND ua.unit=:unit");
        var spec = jdbc.sql(sql).param("appUser", appUserId);
        if (unit != null) spec = spec.param("unit", unit);
        return new LinkedHashSet<>(spec.query(String.class).list());
    }

    public List<ProfileView> profilesFor(Long appUserId, int unit) {
        return cache.get("profile-views:" + appUserId + ":" + unit, 60_000, () -> jdbc.sql("""
                SELECT DISTINCT ap.id,ap.code,ap.name,ap.scope,ap.rank,ap.description
                FROM user_access ua JOIN access_profiles ap ON ap.id=ua.profile
                WHERE ua.app_user=:appUser AND ua.unit=:unit AND ua.active AND ua.status='ACTIVE'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
                ORDER BY ap.rank DESC, ap.name
                """).param("appUser", appUserId).param("unit", unit).query((rs, rowNum) ->
                new ProfileView(rs.getInt("id"), rs.getString("code"), rs.getString("name"),
                        rs.getString("scope"), rs.getInt("rank"), rs.getString("description"))).list());
    }

    public boolean hasNetworkAdmin(Long appUserId) {
        if (appUserId == null) return false;
        return cache.get("network-admin:" + appUserId, 60_000, () -> Boolean.TRUE.equals(jdbc.sql("""
                SELECT EXISTS(SELECT 1 FROM user_access ua JOIN access_profiles ap ON ap.id=ua.profile
                WHERE ua.app_user=:appUser AND ua.active AND ua.status='ACTIVE' AND ap.code='NETWORK_ADMIN'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
                """).param("appUser", appUserId).query(Boolean.class).single()));
    }

    public List<String> allPermissions() {
        return cache.get("all-permissions", 300_000,
                () -> jdbc.sql("SELECT code FROM permissions ORDER BY code").query(String.class).list());
    }

    public boolean canAccessClass(Long appUserId, int unit, int classId) {
        if (appUserId == null) return false;
        return Boolean.TRUE.equals(jdbc.sql("""
                SELECT EXISTS(SELECT 1 FROM subjects s JOIN user_people up ON up.person=s.teacher
                WHERE s.unit=:unit AND s.class=:classId AND up.app_user=:appUser)
                """).param("unit", unit).param("classId", classId).param("appUser", appUserId)
                .query(Boolean.class).single());
    }

    private void createSession(AuthContext context, SupabaseAuthClient.Session session,
                               HttpServletRequest request, HttpServletResponse response) {
        String tokenHash = hash(session.accessToken());
        String ip = ip(request);
        jdbc.sql("""
                INSERT INTO user_sessions(id,app_user,token_hash,user_agent,ip_address,expires_at)
                VALUES (:id,:appUser,:hash,:userAgent,CAST(:ip AS inet),:expiresAt)
                """).param("id", UUID.randomUUID()).param("appUser", context.appUserId())
                .param("hash", tokenHash).param("userAgent", userAgent(request))
                .param("ip", validIp(ip))
                .param("expiresAt", OffsetDateTime.now().plusSeconds(Math.max(60, session.expiresIn()))).update();
        jdbc.sql("UPDATE app_users SET last_login_at=now(),updated_at=now() WHERE id=:id")
                .param("id", context.appUserId()).update();
        setCookie(response, "asu_session", session.accessToken(), Math.max(60, session.expiresIn()), "/");
        setCookie(response, "asu_refresh", session.refreshToken(),
                Duration.ofHours(Math.max(1, sessionHours)).toSeconds(), "/api/v1/auth");
    }

    private boolean secureCookie() { return cookieSecure || "None".equalsIgnoreCase(cookieSameSite); }

    private void setCookie(HttpServletResponse response, String name, String value, long maxAge, String path) {
        if (value == null) return;
        ResponseCookie cookie = ResponseCookie.from(name, value).httpOnly(true).secure(secureCookie())
                .sameSite(cookieSameSite).path(path).maxAge(Duration.ofSeconds(maxAge)).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private void clearCookie(HttpServletResponse response, String name, String path) {
        ResponseCookie cookie = ResponseCookie.from(name, "").httpOnly(true).secure(secureCookie())
                .sameSite(cookieSameSite).path(path).maxAge(0).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    public Integer selectedUnit(HttpServletRequest request) {
        String header = request.getHeader("X-ASU-Unit");
        String value = blank(header) ? cookie(request, "asu_unit") : header;
        try { return blank(value) ? null : Integer.valueOf(value.trim()); }
        catch (NumberFormatException error) { return null; }
    }

    private static String cookie(HttpServletRequest request, String name) {
        if (request.getCookies() == null) return null;
        for (Cookie cookie : request.getCookies()) if (name.equals(cookie.getName())) return cookie.getValue();
        return null;
    }

    private static String validIp(String value) {
        if (blank(value)) return null;
        String candidate = value.trim();
        if (candidate.matches("(\\d{1,3}\\.){3}\\d{1,3}")) {
            for (String part : candidate.split("\\.")) {
                if (Integer.parseInt(part) > 255) return null;
            }
            return candidate;
        }
        return candidate.matches("[0-9a-fA-F:]+") && candidate.contains(":") ? candidate : null;
    }

    private static String ip(HttpServletRequest request) {
        if (request == null) return null;
        String forwarded = request.getHeader("X-Forwarded-For");
        if (!blank(forwarded)) return forwarded.split(",")[0].trim();
        return request.getRemoteAddr();
    }

    private static String userAgent(HttpServletRequest request) {
        if (request == null) return "";
        String value = request.getHeader("User-Agent");
        return value == null ? "" : value;
    }

    public void audit(UUID actorUserId, Long actorPersonId, Integer unit, String action, String entityType,
                      String entityId, Object before, Object after, HttpServletRequest request) {
        jdbc.sql("""
                INSERT INTO audit_log(occurred_at,user_id,unit,action,entity_type,entity_id,before_data,after_data,
                  actor_user_id,actor_person_id,ip_address,user_agent,request_id)
                VALUES (now(),:userId,:unit,:action,:entityType,:entityId,CAST(:before AS jsonb),CAST(:after AS jsonb),
                  :actorUserId,:actorPersonId,CAST(:ip AS inet),:userAgent,:requestId)
                """).param("userId", actorUserId).param("unit", unit).param("action", action)
                .param("entityType", entityType).param("entityId", entityId)
                .param("before", before == null ? null : json.writeValueAsString(before))
                .param("after", after == null ? null : json.writeValueAsString(after))
                .param("actorUserId", actorUserId).param("actorPersonId", actorPersonId)
                .param("ip", validIp(ip(request))).param("userAgent", userAgent(request))
                .param("requestId", UUID.randomUUID()).update();
    }

    private void requireActiveAccess(AuthContext context) {
        if (context.allowedUnits().isEmpty()) throw new AccessDeniedException("Não há acesso ativo para este e-mail.");
    }

    private void requireUnitAccess(AuthContext context, int unit) {
        if (unit <= 0) throw new BusinessException("Selecione a unidade.");
        if (!context.allowedUnits().contains(unit)) {
            throw new AccessDeniedException("Você não tem acesso a esta unidade.");
        }
    }

    private List<Map<String, Object>> rows(String sql, Map<String, Object> params) {
        var spec = jdbc.sql(sql);
        for (Map.Entry<String, Object> entry : params.entrySet()) spec = spec.param(entry.getKey(), entry.getValue());
        return spec.query().listOfRows();
    }

    private Map<String, Object> row(String sql, Map<String, Object> params) {
        List<Map<String, Object>> result = rows(sql, params);
        return result.isEmpty() ? null : result.get(0);
    }

    private long insert(String sql, Map<String, Object> params) {
        var spec = jdbc.sql(sql);
        for (Map.Entry<String, Object> entry : params.entrySet()) spec = spec.param(entry.getKey(), entry.getValue());
        return spec.query(Long.class).single();
    }

    private int update(String sql, Map<String, Object> params) {
        var spec = jdbc.sql(sql);
        for (Map.Entry<String, Object> entry : params.entrySet()) spec = spec.param(entry.getKey(), entry.getValue());
        return spec.update();
    }

    private static Map<String, Object> params(Object... values) {
        Map<String, Object> result = new java.util.LinkedHashMap<>();
        for (int index = 0; index < values.length; index += 2) result.put(String.valueOf(values[index]), values[index + 1]);
        return result;
    }

    public static String hash(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private String randomCode() { return String.format("%06d", random.nextInt(1_000_000)); }

    private String randomToken() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static boolean inSelectedUnit(AuthContext context, Map<String, Object> row) {
        Object unit = row.get("unit");
        return unit instanceof Number number && context.unitId() != null && number.intValue() == context.unitId();
    }

    private static String maskEmail(String email) {
        if (blank(email)) return "";
        int at = email.indexOf('@');
        if (at <= 1) return "***" + (at >= 0 ? email.substring(at) : "");
        return email.charAt(0) + "***" + email.substring(at);
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private static boolean blank(String value) { return value == null || value.isBlank(); }
    private static String digits(String value) { return value == null ? "" : value.replaceAll("[^0-9]", ""); }
    private static String string(Object value) { return value == null ? "" : String.valueOf(value); }
    private static Long number(Object value) { return value instanceof Number number ? number.longValue() : null; }
    private static boolean truthy(Object value) { return Boolean.TRUE.equals(value); }

    private static LocalDate parseDate(String value) {
        if (blank(value)) return null;
        try { return LocalDate.parse(value.trim()); }
        catch (RuntimeException error) { throw new BusinessException("Data inválida: " + value); }
    }

    private static String date(Object value) {
        if (value == null) return null;
        if (value instanceof LocalDate localDate) return localDate.toString();
        if (value instanceof java.sql.Date sqlDate) return sqlDate.toLocalDate().toString();
        if (value instanceof OffsetDateTime offsetDateTime) return offsetDateTime.toLocalDate().toString();
        if (value instanceof java.sql.Timestamp timestamp) return timestamp.toLocalDateTime().toLocalDate().toString();
        return String.valueOf(value);
    }

    private static String timestamp(Object value) {
        if (value == null) return null;
        if (value instanceof OffsetDateTime offsetDateTime) return offsetDateTime.toString();
        if (value instanceof java.sql.Timestamp timestamp) return timestamp.toInstant().toString();
        return String.valueOf(value);
    }

    private record CreatedInvitation(long id, String code) {}

    public List<UserAccessView> users(AuthContext context) {
        require(context, "users.read");
        List<Map<String, Object>> rows = rows("""
                SELECT au.id app_user,au.user_id,au.status,au.last_login_at,(au.photo IS NOT NULL) has_photo,
                       coalesce(pi.full_name,au.display_name,'') name,coalesce(pi.email,'') email,
                       ua.id access_id,ua.unit,u.name unit_name,ua.profile,ap.name profile_name,ua.active,ua.valid_from,ua.valid_until
                FROM app_users au
                LEFT JOIN person_identity pi ON pi.id=au.person_identity
                LEFT JOIN user_access ua ON ua.app_user=au.id
                LEFT JOIN units u ON u.id=ua.unit
                LEFT JOIN access_profiles ap ON ap.id=ua.profile
                ORDER BY name,u.name
                """, Map.of());
        if (!context.isNetworkAdmin()) rows = rows.stream().filter(row -> inSelectedUnit(context, row)).toList();
        return rows.stream().map(this::userAccessView).toList();
    }

    public List<ProfileView> profiles(AuthContext context) {
        return jdbc.sql("SELECT id,code,name,scope,rank,description FROM access_profiles WHERE active ORDER BY rank DESC,name")
                .query((rs, rowNum) -> {
                    int id = rs.getInt("id");
                    return new ProfileView(id, rs.getString("code"), rs.getString("name"), rs.getString("scope"),
                            rs.getInt("rank"), rs.getString("description"), canManageProfile(context, id));
                }).list();
    }

    public List<String> profilePermissions(int profileId) {
        return cache.get("profile-permissions:" + profileId, 300_000, () -> jdbc.sql("""
                SELECT p.code FROM profile_permissions pp JOIN permissions p ON p.id=pp.permission
                WHERE pp.profile=:profile ORDER BY p.code
                """).param("profile", profileId).query(String.class).list());
    }

    public List<PermissionView> permissionCatalog() {
        return cache.get("permission-catalog", 300_000, () -> jdbc.sql("""
                SELECT code,module_key module,description FROM permissions ORDER BY module_key,code
                """).query((rs, rowNum) -> new PermissionView(rs.getString("code"), rs.getString("module"),
                rs.getString("description"))).list());
    }

    public List<InvitationView> invitations(AuthContext context) {
        require(context, "users.read");
        List<Map<String, Object>> rows = rows("""
                SELECT i.id,coalesce(pi.email,'') email,coalesce(pi.full_name,'') person_name,
                       i.unit,u.name unit_name,i.profile,ap.name profile_name,i.status,
                       i.expires_at,i.created_at,i.created_by,i.approved_by
                FROM access_invitations i
                JOIN units u ON u.id=i.unit
                JOIN access_profiles ap ON ap.id=i.profile
                LEFT JOIN person_identity pi ON pi.id=i.person_identity
                ORDER BY i.created_at DESC
                """, Map.of());
        if (!context.isNetworkAdmin()) rows = rows.stream().filter(row -> inSelectedUnit(context, row)).toList();
        return rows.stream().map(row -> invitationView(row, null, null)).toList();
    }

    public InvitationView createInvitation(AuthContext context, InvitationInput input, HttpServletRequest request) {
        require(context, "users.invite");
        if (input == null || input.personId() == null) throw new BusinessException("Selecione a pessoa.");
        requireUnitAccess(context, input.unit());
        Map<String, Object> person = person(input.unit(), input.personId());
        if (person == null) throw new NotFoundException("Pessoa não encontrada nesta unidade.");
        Map<String, Object> profile = row("SELECT id,code,name,rank FROM access_profiles WHERE id=:id AND active",
                Map.of("id", input.profileId()));
        if (profile == null) throw new BusinessException("Perfil inválido.");
        if (!canManageProfileInUnit(context, input.unit(), input.profileId())) {
            throw new AccessDeniedException("Você não pode conceder este perfil.");
        }
        String email = firstNonBlank(input.email(), string(person.get("email")));
        if (blank(email)) throw new BusinessException("Informe o e-mail de acesso.");
        LocalDate validFrom = parseDate(input.validFrom());
        LocalDate validUntil = parseDate(input.validUntil());
        long identityId = upsertIdentity(string(person.get("name")), email, null, string(person.get("phone")),
                parseDate(string(person.get("birth"))));
        boolean approval = requiresApprovalInUnit(context, input.unit(), input.profileId());
        String status = approval ? "PENDING_APPROVAL" : "APPROVED";
        CreatedInvitation created = createInvitationRow(context, identityId, input.personId(), input.unit(),
                input.profileId(), status, context.userId(), validFrom, validUntil);
        String link = approval ? null : trySendInvite(created.id(), email);
        audit(context.userId(), context.personIdentityId(), input.unit(), "INVITATION_CREATED",
                "access_invitation", String.valueOf(created.id()), null,
                Map.of("email", maskEmail(email), "profile", input.profileId(), "status", status), request);
        return invitationView(invitationById(created.id()), created.code(), link);
    }

    public InvitationView approveInvitation(AuthContext context, long id, HttpServletRequest request) {
        require(context, "users.approve");
        Map<String, Object> invitation = invitationById(id);
        if (invitation == null) throw new NotFoundException("Convite não encontrado.");
        int unit = ((Number) invitation.get("unit")).intValue();
        requireUnitAccess(context, unit);
        int profile = ((Number) invitation.get("profile")).intValue();
        if (!canManageProfileInUnit(context, unit, profile)) throw new AccessDeniedException("Você não pode aprovar este perfil.");
        if (!"PENDING_APPROVAL".equals(string(invitation.get("status")))) {
            return invitationView(invitation, null, null);
        }
        String code = randomCode();
        update("UPDATE access_invitations SET status='APPROVED',approved_by=:approved,code_hash=:codeHash WHERE id=:id",
                params("approved", context.userId(), "codeHash", hash(code), "id", id));
        String link = trySendInvite(id, emailForInvitation(id));
        audit(context.userId(), context.personIdentityId(), unit, "INVITATION_APPROVED", "access_invitation",
                String.valueOf(id), Map.of("status", "PENDING_APPROVAL"), Map.of("status", "APPROVED"), request);
        cache.invalidateAll();
        return invitationView(invitationById(id), code, link);
    }

    public InvitationView resendInvitation(AuthContext context, long id, HttpServletRequest request) {
        require(context, "users.invite");
        Map<String, Object> invitation = invitationById(id);
        if (invitation == null) throw new NotFoundException("Convite não encontrado.");
        int unit = ((Number) invitation.get("unit")).intValue();
        requireUnitAccess(context, unit);
        String status = string(invitation.get("status"));
        if ("PENDING_APPROVAL".equals(status)) throw new BusinessException("O convite ainda aguarda aprovação.");
        if ("CANCELLED".equals(status) || "ACCEPTED".equals(status)) {
            throw new BusinessException("Este convite não pode ser reenviado.");
        }
        String email = emailForInvitation(id);
        if (blank(email)) throw new BusinessException("O convite não possui e-mail.");
        String code = randomCode();
        update("UPDATE access_invitations SET status='APPROVED',code_hash=:codeHash,expires_at=:expires WHERE id=:id",
                params("codeHash", hash(code), "expires", OffsetDateTime.now().plusDays(inviteExpiryDays), "id", id));
        String link = trySendInvite(id, email);
        audit(context.userId(), context.personIdentityId(), unit, "INVITATION_RESENT", "access_invitation",
                String.valueOf(id), null, Map.of("email", maskEmail(email)), request);
        return invitationView(invitationById(id), code, link);
    }

    public InvitationView cancelInvitation(AuthContext context, long id, HttpServletRequest request) {
        require(context, "users.invite");
        Map<String, Object> invitation = invitationById(id);
        if (invitation == null) throw new NotFoundException("Convite não encontrado.");
        int unit = ((Number) invitation.get("unit")).intValue();
        requireUnitAccess(context, unit);
        update("UPDATE access_invitations SET status='CANCELLED' WHERE id=:id", Map.of("id", id));
        audit(context.userId(), context.personIdentityId(), unit, "INVITATION_CANCELLED", "access_invitation",
                String.valueOf(id), Map.of("status", string(invitation.get("status"))), Map.of("status", "CANCELLED"), request);
        cache.invalidateAll();
        return invitationView(invitationById(id), null, null);
    }

    public List<AccessRequestView> accessRequests(AuthContext context) {
        require(context, "users.read");
        List<Map<String, Object>> rows = rows("""
                SELECT ar.*,u.name unit_name,ap.name requested_profile_name
                FROM access_requests ar JOIN units u ON u.id=ar.unit
                LEFT JOIN access_profiles ap ON ap.id=ar.requested_profile
                ORDER BY ar.created_at DESC
                """, Map.of());
        if (!context.isNetworkAdmin()) rows = rows.stream().filter(row -> inSelectedUnit(context, row)).toList();
        return rows.stream().map(this::requestView).toList();
    }

    public AccessRequestApproval approveAccessRequest(AuthContext context, long id, ApproveRequestInput input,
                                                      HttpServletRequest request) {
        require(context, "users.approve");
        Map<String, Object> accessRequest = row("SELECT * FROM access_requests WHERE id=:id", Map.of("id", id));
        if (accessRequest == null) throw new NotFoundException("Solicitação não encontrada.");
        if (!"PENDING".equals(string(accessRequest.get("status")))) {
            throw new BusinessException("Esta solicitação já foi analisada.");
        }
        int unit = ((Number) accessRequest.get("unit")).intValue();
        requireUnitAccess(context, unit);
        Integer profileId = input == null ? null : input.profileId();
        if (profileId == null && accessRequest.get("requested_profile") != null) {
            profileId = ((Number) accessRequest.get("requested_profile")).intValue();
        }
        if (profileId == null) throw new BusinessException("Selecione o perfil de acesso.");
        if (!canManageProfileInUnit(context, unit, profileId)) throw new AccessDeniedException("Você não pode conceder este perfil.");
        String email = string(accessRequest.get("email"));
        if (blank(email)) throw new BusinessException("A solicitação não possui e-mail.");
        long personId;
        if (input != null && input.personId() != null) {
            Map<String, Object> person = person(unit, input.personId());
            if (person == null) throw new NotFoundException("Pessoa não encontrada nesta unidade.");
            personId = ((Number) person.get("id")).longValue();
        } else {
            personId = findOrCreatePerson(unit, string(accessRequest.get("full_name")), email,
                    string(accessRequest.get("phone_digits")), string(accessRequest.get("birth_date")), profileId);
        }
        long identityId = upsertIdentity(string(accessRequest.get("full_name")), email,
                string(accessRequest.get("cpf_digits")), string(accessRequest.get("phone_digits")),
                parseDate(string(accessRequest.get("birth_date"))));
        CreatedInvitation created = createInvitationRow(context, identityId, personId, unit, profileId,
                "APPROVED", context.userId(), null, null);
        String link = trySendInvite(created.id(), email);
        update("""
                UPDATE access_requests SET status='APPROVED',reviewed_by=:reviewed,review_notes=:notes,reviewed_at=now()
                WHERE id=:id
                """, params("reviewed", context.userId(), "notes", input == null ? "" : clean(input.notes()), "id", id));
        audit(context.userId(), context.personIdentityId(), unit, "ACCESS_REQUEST_APPROVED", "access_request",
                String.valueOf(id), Map.of("status", "PENDING"),
                Map.of("status", "APPROVED", "profile", profileId, "person", personId), request);
        AccessRequestView view = requestView(row("""
                SELECT ar.*,u.name unit_name,ap.name requested_profile_name
                FROM access_requests ar JOIN units u ON u.id=ar.unit
                LEFT JOIN access_profiles ap ON ap.id=ar.requested_profile WHERE ar.id=:id
                """, Map.of("id", id)));
        cache.invalidateAll();
        return new AccessRequestApproval(view, invitationView(invitationById(created.id()), created.code(), link));
    }

    public AccessRequestView rejectAccessRequest(AuthContext context, long id, ReviewInput input,
                                                 HttpServletRequest request) {
        require(context, "users.approve");
        Map<String, Object> accessRequest = row("SELECT * FROM access_requests WHERE id=:id", Map.of("id", id));
        if (accessRequest == null) throw new NotFoundException("Solicitação não encontrada.");
        if (!"PENDING".equals(string(accessRequest.get("status")))) {
            throw new BusinessException("Esta solicitação já foi analisada.");
        }
        int unit = ((Number) accessRequest.get("unit")).intValue();
        requireUnitAccess(context, unit);
        update("""
                UPDATE access_requests SET status='REJECTED',reviewed_by=:reviewed,review_notes=:notes,reviewed_at=now()
                WHERE id=:id
                """, params("reviewed", context.userId(), "notes", input == null ? "" : clean(input.notes()), "id", id));
        audit(context.userId(), context.personIdentityId(), unit, "ACCESS_REQUEST_REJECTED", "access_request",
                String.valueOf(id), Map.of("status", string(accessRequest.get("status"))), Map.of("status", "REJECTED"), request);
        cache.invalidateAll();
        return requestView(row("""
                SELECT ar.*,u.name unit_name,ap.name requested_profile_name
                FROM access_requests ar JOIN units u ON u.id=ar.unit
                LEFT JOIN access_profiles ap ON ap.id=ar.requested_profile WHERE ar.id=:id
                """, Map.of("id", id)));
    }

    public MessageView updateAccess(AuthContext context, long appUserId, AccessUpdateInput input,
                                    HttpServletRequest request) {
        require(context, "users.manage");
        if (input == null) throw new BusinessException("Informe o acesso.");
        if (context.appUserId() != null && context.appUserId() == appUserId) {
            throw new AccessDeniedException("Você não pode alterar o próprio acesso.");
        }
        Map<String, Object> target = row("SELECT id,user_id,status FROM app_users WHERE id=:id", Map.of("id", appUserId));
        if (target == null) throw new NotFoundException("Usuário não encontrado.");
        if (input.accessId() != null) {
            updateAccessRow(context, appUserId, input, request);
            cache.invalidateAll();
            return new MessageView("Acesso atualizado.");
        }
        requireUnitAccess(context, input.unit());
        if (!canManageProfileInUnit(context, input.unit(), input.profileId())) {
            throw new AccessDeniedException("Você não pode conceder este perfil.");
        }
        if (!canManageUser(context, appUserId, input.unit())) {
            throw new AccessDeniedException("Você não pode gerenciar este usuário.");
        }
        if (lastNetworkAdmin(appUserId) && (!input.active() || !"NETWORK_ADMIN".equals(profileCode(input.profileId())))) {
            throw new BusinessException("O último administrador da rede não pode ser desativado ou perder o perfil.");
        }
        String status = input.active() ? "ACTIVE" : "SUSPENDED";
        update("DELETE FROM user_access WHERE app_user=:appUser AND unit=:unit",
                params("appUser", appUserId, "unit", input.unit()));
        insert("""
                INSERT INTO user_access(user_id,app_user,profile,unit,active,status,valid_from,valid_until,created_by,updated_at)
                VALUES (:userId,:appUser,:profile,:unit,:active,:status,:validFrom,:validUntil,:createdBy,now())
                RETURNING id
                """, params("userId", target.get("user_id"), "appUser", appUserId, "profile", input.profileId(),
                "unit", input.unit(), "active", input.active(), "status", status,
                "validFrom", parseDate(input.validFrom()), "validUntil", parseDate(input.validUntil()),
                "createdBy", context.userId()));
        audit(context.userId(), context.personIdentityId(), input.unit(), "ACCESS_UPDATED", "user_access",
                String.valueOf(appUserId), null,
                Map.of("profile", input.profileId(), "active", input.active()), request);
        cache.invalidateAll();
        return new MessageView("Acesso atualizado.");
    }

    private void updateAccessRow(AuthContext context, long appUserId, AccessUpdateInput input,
                                 HttpServletRequest request) {
        Map<String, Object> current = row("""
                SELECT id,unit,profile,active FROM user_access WHERE id=:id AND app_user=:appUser
                """, params("id", input.accessId(), "appUser", appUserId));
        if (current == null) throw new NotFoundException("Vínculo de acesso não encontrado.");
        int unit = ((Number) current.get("unit")).intValue();
        if (input.unit() != unit) throw new BusinessException("Unidade do acesso não confere.");
        requireUnitAccess(context, unit);
        if (!canManageProfileInUnit(context, unit, input.profileId())) {
            throw new AccessDeniedException("Você não pode conceder este perfil.");
        }
        if (!canManageUser(context, appUserId, unit)) {
            throw new AccessDeniedException("Você não pode gerenciar este usuário.");
        }
        int currentProfile = ((Number) current.get("profile")).intValue();
        if (lastNetworkAdmin(appUserId) && "NETWORK_ADMIN".equals(profileCode(currentProfile))
                && (!input.active() || !"NETWORK_ADMIN".equals(profileCode(input.profileId())))) {
            throw new BusinessException("O último administrador da rede não pode ser desativado ou perder o perfil.");
        }
        Long duplicate = jdbc.sql("""
                SELECT id FROM user_access
                WHERE app_user=:appUser AND unit=:unit AND profile=:profile AND id<>:id
                """).param("appUser", appUserId).param("unit", unit).param("profile", input.profileId())
                .param("id", input.accessId()).query(Long.class).optional().orElse(null);
        if (duplicate != null) throw new BusinessException("O usuário já possui este perfil nesta unidade.");
        String status = input.active() ? "ACTIVE" : "SUSPENDED";
        update("""
                UPDATE user_access SET profile=:profile,active=:active,status=:status,
                  valid_from=:validFrom,valid_until=:validUntil,updated_at=now()
                WHERE id=:id
                """, params("profile", input.profileId(), "active", input.active(), "status", status,
                "validFrom", parseDate(input.validFrom()), "validUntil", parseDate(input.validUntil()),
                "id", input.accessId()));
        audit(context.userId(), context.personIdentityId(), unit, "ACCESS_UPDATED", "user_access",
                String.valueOf(input.accessId()), Map.of("profile", currentProfile, "active", truthy(current.get("active"))),
                Map.of("profile", input.profileId(), "active", input.active()), request);
        cache.invalidateAll();
    }

    public UserPermissionView userPermissions(AuthContext context, long appUserId, int unit) {
        require(context, "users.read");
        Map<String, Object> access = row("""
                SELECT ua.id,ua.unit,u.name unit_name,ua.profile,ap.name profile_name,ap.code profile_code
                FROM user_access ua JOIN units u ON u.id=ua.unit JOIN access_profiles ap ON ap.id=ua.profile
                WHERE ua.app_user=:appUser AND ua.unit=:unit
                ORDER BY ua.active DESC,ua.id LIMIT 1
                """, params("appUser", appUserId, "unit", unit));
        if (access == null) throw new NotFoundException("Vínculo de acesso não encontrado nesta unidade.");
        long accessId = ((Number) access.get("id")).longValue();
        int profileId = ((Number) access.get("profile")).intValue();
        String profileCode = string(access.get("profile_code"));
        List<String> profilePermissions = profilePermissions(profileId);
        List<String> effective = permissionsFor(appUserId, unit).stream().sorted().toList();
        List<PermissionOverrideView> overrides = overrideViews(accessId);
        boolean self = context.appUserId() != null && context.appUserId() == appUserId;
        boolean networkAdmin = "NETWORK_ADMIN".equals(profileCode);
        boolean manageable = canManageUser(context, appUserId, unit);
        boolean editable = context.hasPermission("users.permissions") && !self && !networkAdmin && manageable;
        String reason = networkAdmin ? "O administrador da rede já possui todas as permissões."
                : self ? "Você não pode alterar o próprio acesso."
                : !context.hasPermission("users.permissions") ? "Seu perfil não pode alterar permissões."
                : !manageable ? "Você não pode gerenciar este usuário." : "";
        return new UserPermissionView(appUserId, accessId, unit, string(access.get("unit_name")), profileId,
                string(access.get("profile_name")), profilePermissions, effective, overrides, editable, reason);
    }

    @Transactional
    public UserPermissionView updateUserPermissions(AuthContext context, long appUserId, UserPermissionInput input,
                                                    HttpServletRequest request) {
        require(context, "users.permissions");
        if (input == null || input.unit() <= 0) throw new BusinessException("Informe a unidade do acesso.");
        if (context.appUserId() != null && context.appUserId() == appUserId) {
            throw new AccessDeniedException("Você não pode alterar o próprio acesso.");
        }
        Map<String, Object> access = row("""
                SELECT ua.id,ua.unit,u.name unit_name,ua.profile,ap.name profile_name,ap.code profile_code
                FROM user_access ua JOIN units u ON u.id=ua.unit JOIN access_profiles ap ON ap.id=ua.profile
                WHERE ua.app_user=:appUser AND ua.unit=:unit
                ORDER BY ua.active DESC,ua.id LIMIT 1
                """, params("appUser", appUserId, "unit", input.unit()));
        if (access == null) throw new NotFoundException("Vínculo de acesso não encontrado nesta unidade.");
        if (!canManageUser(context, appUserId, input.unit())) {
            throw new AccessDeniedException("Você não pode gerenciar este usuário.");
        }
        if ("NETWORK_ADMIN".equals(string(access.get("profile_code")))) {
            throw new BusinessException("O administrador da rede já possui todas as permissões.");
        }
        long accessId = ((Number) access.get("id")).longValue();
        Set<String> known = new LinkedHashSet<>(allPermissions());
        Map<String, String> normalized = new LinkedHashMap<>();
        if (input.overrides() != null) {
            for (PermissionOverrideInput override : input.overrides()) {
                if (override == null || blank(override.code())) continue;
                String code = override.code().trim();
                String effect = clean(override.effect()).toUpperCase();
                if (!known.contains(code)) throw new BusinessException("Permissão desconhecida: " + code + ".");
                if (!Set.of("GRANT", "DENY").contains(effect)) {
                    throw new BusinessException("Efeito inválido para " + code + ": use GRANT ou DENY.");
                }
                if (normalized.put(code, effect) != null) {
                    throw new BusinessException("A permissão " + code + " foi informada mais de uma vez.");
                }
            }
        }
        List<PermissionOverrideView> before = overrideViews(accessId);
        jdbc.sql("DELETE FROM user_permission_overrides WHERE user_access=:id")
                .param("id", accessId).update();
        for (Map.Entry<String, String> entry : normalized.entrySet()) {
            jdbc.sql("""
                    INSERT INTO user_permission_overrides(user_access,permission,effect,created_by)
                    SELECT :access,p.id,:effect,:createdBy FROM permissions p WHERE p.code=:code
                    """).param("access", accessId).param("code", entry.getKey())
                    .param("effect", entry.getValue()).param("createdBy", context.userId()).update();
        }
        audit(context.userId(), context.personIdentityId(), input.unit(), "USER_PERMISSIONS_UPDATED",
                "user_access", String.valueOf(accessId), Map.of("overrides", before),
                Map.of("overrides", overrideViews(accessId)), request);
        cache.invalidateAll();
        return userPermissions(context, appUserId, input.unit());
    }

    private List<PermissionOverrideView> overrideViews(long accessId) {
        return jdbc.sql("""
                SELECT p.code,o.effect FROM user_permission_overrides o JOIN permissions p ON p.id=o.permission
                WHERE o.user_access=:id ORDER BY p.code
                """).param("id", accessId).query((rs, rowNum) ->
                new PermissionOverrideView(rs.getString("code"), rs.getString("effect"))).list();
    }

    @Transactional
    public MessageView resetOperationalData(AuthContext context, ResetInput input, HttpServletRequest request) {
        require(context, "settings.manage");
        if (input == null || !"RESETAR".equalsIgnoreCase(clean(input.confirmation()))) {
            throw new BusinessException("Digite RESETAR para confirmar a limpeza dos dados operacionais.");
        }
        jdbc.sql("SELECT asu.reset_operational_data()").query().singleRow();
        cache.invalidateAll();
        audit(context.userId(), context.personIdentityId(), context.unitId(), "OPERATIONAL_DATA_RESET",
                "database", null, null, Map.of("confirmation", "RESETAR"), request);
        return new MessageView("Dados operacionais removidos. O administrador da rede foi preservado.");
    }

    public MeView updateProfile(AuthContext context, ProfileInput input, HttpServletRequest request) {
        if (input == null || blank(input.name())) throw new BusinessException("Informe seu nome.");
        String name = input.name().trim();
        if (name.length() > 120) throw new BusinessException("O nome deve ter no máximo 120 caracteres.");
        update("UPDATE app_users SET display_name=:name,updated_at=now() WHERE id=:id",
                params("name", name, "id", context.appUserId()));
        if (context.personIdentityId() != null) {
            update("UPDATE person_identity SET full_name=:name,updated_at=now() WHERE id=:id",
                    params("name", name, "id", context.personIdentityId()));
        }
        cache.invalidateAll();
        audit(context.userId(), context.personIdentityId(), context.unitId(), "PROFILE_UPDATED", "app_user",
                String.valueOf(context.appUserId()), null, Map.of("name", name), request);
        AuthContext refreshed = contextFor(context.userId(), context.email());
        return me(refreshed, context.unitId());
    }

    public MessageView saveOwnPhoto(AuthContext context, MultipartFile file) {
        Photo photo = readPhoto(file);
        int changed = jdbc.sql("""
                UPDATE app_users SET photo=:data,photo_mime=:mime,photo_updated_at=now(),updated_at=now()
                WHERE id=:id
                """).param("data", photo.data()).param("mime", photo.mimeType())
                .param("id", context.appUserId()).update();
        if (changed == 0) throw new NotFoundException("Usuário não encontrado.");
        cache.invalidateAll();
        return new MessageView("Foto do perfil atualizada.");
    }

    public Photo ownPhoto(AuthContext context) {
        return jdbc.sql("SELECT photo data,photo_mime mime_type FROM app_users WHERE id=:id AND photo IS NOT NULL")
                .param("id", context.appUserId()).query((rs, rowNum) ->
                        new Photo(rs.getBytes("data"), rs.getString("mime_type"))).optional()
                .orElseThrow(() -> new NotFoundException("Este usuário ainda não possui foto."));
    }

    public MessageView removeOwnPhoto(AuthContext context) {
        update("UPDATE app_users SET photo=NULL,photo_mime='',photo_updated_at=now(),updated_at=now() WHERE id=:id",
                Map.of("id", context.appUserId()));
        cache.invalidateAll();
        return new MessageView("Foto do perfil removida.");
    }

    private Photo readPhoto(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new BusinessException("Selecione uma imagem.");
        if (file.getSize() > 2 * 1024 * 1024) throw new BusinessException("A foto deve ter no máximo 2 MB.");
        String mime = clean(file.getContentType()).toLowerCase();
        if (!Set.of("image/jpeg", "image/png", "image/webp").contains(mime)) {
            throw new BusinessException("Envie uma imagem JPEG, PNG ou WebP.");
        }
        try {
            return new Photo(file.getBytes(), mime);
        } catch (java.io.IOException error) {
            throw new BusinessException("Não foi possível ler a imagem enviada.");
        }
    }

    public record Photo(byte[] data, String mimeType) {}

    public MessageView disableUser(AuthContext context, long appUserId, HttpServletRequest request) {
        require(context, "users.manage");
        if (context.appUserId() != null && context.appUserId() == appUserId) {
            throw new AccessDeniedException("Você não pode desativar o próprio acesso.");
        }
        Map<String, Object> target = row("SELECT id,status FROM app_users WHERE id=:id", Map.of("id", appUserId));
        if (target == null) throw new NotFoundException("Usuário não encontrado.");
        if (lastNetworkAdmin(appUserId)) {
            throw new BusinessException("O último administrador da rede não pode ser desativado.");
        }
        for (Integer unit : allowedUnits(appUserId)) {
            if (!canManageUser(context, appUserId, unit)) {
                throw new AccessDeniedException("Você não pode desativar este usuário.");
            }
        }
        update("UPDATE app_users SET status='DISABLED',disabled_at=now(),updated_at=now() WHERE id=:id",
                Map.of("id", appUserId));
        update("UPDATE user_sessions SET revoked_at=now() WHERE app_user=:appUser AND revoked_at IS NULL",
                Map.of("appUser", appUserId));
        audit(context.userId(), context.personIdentityId(), null, "USER_DISABLED", "app_user",
                String.valueOf(appUserId), Map.of("status", string(target.get("status"))), Map.of("status", "DISABLED"), request);
        cache.invalidateAll();
        return new MessageView("Usuário desativado.");
    }

    public MessageView enableUser(AuthContext context, long appUserId, HttpServletRequest request) {
        require(context, "users.manage");
        Map<String, Object> target = row("SELECT id,status FROM app_users WHERE id=:id", Map.of("id", appUserId));
        if (target == null) throw new NotFoundException("Usuário não encontrado.");
        for (Integer unit : allowedUnits(appUserId)) {
            if (!canManageUser(context, appUserId, unit)) {
                throw new AccessDeniedException("Você não pode ativar este usuário.");
            }
        }
        update("UPDATE app_users SET status='ACTIVE',disabled_at=NULL,updated_at=now() WHERE id=:id",
                Map.of("id", appUserId));
        audit(context.userId(), context.personIdentityId(), null, "USER_ENABLED", "app_user",
                String.valueOf(appUserId), Map.of("status", string(target.get("status"))), Map.of("status", "ACTIVE"), request);
        cache.invalidateAll();
        return new MessageView("Usuário ativado.");
    }

    public List<AuditView> auditLog(AuthContext context, int limit) {
        require(context, "audit.read");
        int size = Math.max(1, Math.min(limit, 200));
        List<Map<String, Object>> rows = jdbc.sql("""
                SELECT a.id,a.occurred_at,a.action,a.entity_type,a.entity_id,a.before_data,a.after_data,
                       a.actor_user_id,a.user_id,a.unit,u.name unit_name
                FROM audit_log a LEFT JOIN units u ON u.id=a.unit
                ORDER BY a.occurred_at DESC LIMIT :limit
                """).param("limit", size).query().listOfRows();
        if (!context.isNetworkAdmin()) rows = rows.stream().filter(row -> inSelectedUnit(context, row)).toList();
        return rows.stream().map(row -> new AuditView(((Number) row.get("id")).longValue(),
                timestamp(row.get("occurred_at")), string(row.get("actor_user_id") == null
                        ? row.get("user_id") : row.get("actor_user_id")), string(row.get("unit_name")),
                string(row.get("action")), string(row.get("entity_type")), string(row.get("entity_id")),
                string(row.get("before_data")), string(row.get("after_data")))).toList();
    }

    private void require(AuthContext context, String permission) {
        if (!context.hasPermission(permission)) {
            throw new AccessDeniedException("Você não tem permissão para esta ação.");
        }
    }

    private List<Map<String, Object>> managementRows() {
        return rows("""
                SELECT pm.managed_profile,pm.requires_approval,m.code manager_code
                FROM profile_management pm JOIN access_profiles m ON m.id=pm.manager_profile
                """, Map.of());
    }

    private boolean canManageProfile(AuthContext context, int profileId) {
        return canManageProfile(context.isNetworkAdmin(), context.profileCodes(), profileId);
    }

    private boolean canManageProfile(boolean networkAdmin, Set<String> managerCodes, int profileId) {
        if (networkAdmin) return true;
        for (Map<String, Object> row : managementRows()) {
            if (managerCodes.contains(string(row.get("manager_code")))
                    && ((Number) row.get("managed_profile")).intValue() == profileId) return true;
        }
        return false;
    }

    private boolean canManageProfileInUnit(AuthContext context, int unit, int profileId) {
        if (context.isNetworkAdmin()) return true;
        return canManageProfile(false, profileCodesFor(context.appUserId(), unit), profileId);
    }

    private boolean requiresApproval(boolean networkAdmin, Set<String> managerCodes, int profileId) {
        if (networkAdmin) return false;
        for (Map<String, Object> row : managementRows()) {
            if (managerCodes.contains(string(row.get("manager_code")))
                    && ((Number) row.get("managed_profile")).intValue() == profileId) {
                return truthy(row.get("requires_approval"));
            }
        }
        return false;
    }

    private boolean requiresApprovalInUnit(AuthContext context, int unit, int profileId) {
        if (context.isNetworkAdmin()) return false;
        return requiresApproval(false, profileCodesFor(context.appUserId(), unit), profileId);
    }

    private boolean canManageUser(AuthContext context, long targetAppUserId, int unit) {
        if (context.appUserId() != null && context.appUserId() == targetAppUserId) return false;
        if (targetHasNetworkAdmin(targetAppUserId) && !context.isNetworkAdmin()) return false;
        Set<String> targetProfiles = profileCodesFor(targetAppUserId, unit);
        if (targetProfiles.isEmpty()) return context.isNetworkAdmin();
        if (targetProfiles.contains("NETWORK_ADMIN") && !context.isNetworkAdmin()) return false;
        boolean networkAdmin = context.isNetworkAdmin();
        Set<String> managerCodes = networkAdmin ? Set.of() : profileCodesFor(context.appUserId(), unit);
        for (String code : targetProfiles) {
            Long profileId = jdbc.sql("SELECT id FROM access_profiles WHERE code=:code")
                    .param("code", code).query(Long.class).optional().orElse(null);
            if (profileId == null || !canManageProfile(networkAdmin, managerCodes, profileId.intValue())) return false;
        }
        return true;
    }

    private boolean targetHasNetworkAdmin(long appUserId) {
        return Boolean.TRUE.equals(jdbc.sql("""
                SELECT EXISTS(SELECT 1 FROM user_access ua JOIN access_profiles ap ON ap.id=ua.profile
                WHERE ua.app_user=:appUser AND ua.active AND ua.status='ACTIVE' AND ap.code='NETWORK_ADMIN'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
                """).param("appUser", appUserId).query(Boolean.class).single());
    }

    private boolean lastNetworkAdmin(long appUserId) {
        if (!targetHasNetworkAdmin(appUserId)) return false;
        Long total = jdbc.sql("""
                SELECT count(DISTINCT au.id) FROM app_users au
                JOIN user_access ua ON ua.app_user=au.id
                JOIN access_profiles ap ON ap.id=ua.profile
                WHERE au.status='ACTIVE' AND ua.active AND ua.status='ACTIVE' AND ap.code='NETWORK_ADMIN'
                  AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                  AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
                """).query(Long.class).single();
        return total != null && total <= 1;
    }

    private CreatedInvitation createInvitationRow(AuthContext context, long identityId, long personId, int unit,
                                                  int profileId, String status, UUID approvedBy,
                                                  LocalDate validFrom, LocalDate validUntil) {
        String code = randomCode();
        String token = randomToken();
        long id = insert("""
                INSERT INTO access_invitations(token_hash,code_hash,person_identity,person,unit,profile,valid_from,valid_until,
                  status,created_by,approved_by,expires_at)
                VALUES (:tokenHash,:codeHash,:identity,:person,:unit,:profile,:validFrom,:validUntil,:status,:createdBy,:approvedBy,:expiresAt)
                RETURNING id
                """, params("tokenHash", hash(token), "codeHash", hash(code), "identity", identityId,
                "person", personId, "unit", unit, "profile", profileId, "validFrom", validFrom,
                "validUntil", validUntil, "status", status, "createdBy", context.userId(),
                "approvedBy", approvedBy, "expiresAt", OffsetDateTime.now().plusDays(inviteExpiryDays)));
        return new CreatedInvitation(id, code);
    }

    private String trySendInvite(long id, String email) {
        if (!auth.canInvite() || blank(email)) return null;
        try {
            String link = auth.invite(email);
            update("UPDATE access_invitations SET status='SENT' WHERE id=:id AND status='APPROVED'", Map.of("id", id));
            return link;
        } catch (BusinessException error) {
            return null;
        }
    }

    private String emailForInvitation(long id) {
        return jdbc.sql("""
                SELECT pi.email FROM access_invitations i JOIN person_identity pi ON pi.id=i.person_identity
                WHERE i.id=:id
                """).param("id", id).query(String.class).optional().orElse("");
    }

    private Map<String, Object> invitationById(long id) {
        return row("""
                SELECT i.id,coalesce(pi.email,'') email,coalesce(pi.full_name,'') person_name,
                       i.unit,u.name unit_name,i.profile,ap.name profile_name,i.status,
                       i.expires_at,i.created_at,i.created_by,i.approved_by
                FROM access_invitations i
                JOIN units u ON u.id=i.unit
                JOIN access_profiles ap ON ap.id=i.profile
                LEFT JOIN person_identity pi ON pi.id=i.person_identity
                WHERE i.id=:id
                """, Map.of("id", id));
    }

    private InvitationView invitationView(Map<String, Object> row, String code, String link) {
        return new InvitationView(((Number) row.get("id")).longValue(), string(row.get("email")),
                string(row.get("person_name")), ((Number) row.get("unit")).intValue(), string(row.get("unit_name")),
                ((Number) row.get("profile")).intValue(), string(row.get("profile_name")), string(row.get("status")),
                timestamp(row.get("expires_at")), timestamp(row.get("created_at")), string(row.get("created_by")),
                string(row.get("approved_by")), link, code);
    }

    private AccessRequestView requestView(Map<String, Object> row) {
        Integer requestedProfile = row.get("requested_profile") == null ? null : ((Number) row.get("requested_profile")).intValue();
        return new AccessRequestView(((Number) row.get("id")).longValue(), string(row.get("full_name")),
                string(row.get("cpf_digits")), string(row.get("email")), string(row.get("phone_digits")),
                date(row.get("birth_date")), ((Number) row.get("unit")).intValue(), string(row.get("unit_name")),
                requestedProfile, string(row.get("requested_profile_name")), string(row.get("message")),
                string(row.get("status")), timestamp(row.get("created_at")), timestamp(row.get("reviewed_at")),
                string(row.get("review_notes")));
    }

    private UserAccessView userAccessView(Map<String, Object> row) {
        Integer unitId = row.get("unit") == null ? null : ((Number) row.get("unit")).intValue();
        Integer profileId = row.get("profile") == null ? null : ((Number) row.get("profile")).intValue();
        String name = string(row.get("name"));
        if (blank(name)) name = string(row.get("email"));
        return new UserAccessView(((Number) row.get("app_user")).longValue(), (UUID) row.get("user_id"), name,
                string(row.get("email")), string(row.get("status")), unitId, string(row.get("unit_name")),
                profileId, string(row.get("profile_name")), truthy(row.get("active")),
                date(row.get("valid_from")), date(row.get("valid_until")), timestamp(row.get("last_login_at")),
                number(row.get("access_id")), truthy(row.get("has_photo")));
    }

    private Map<String, Object> person(int unit, int personId) {
        return row("SELECT id,unit,name,email,phone,birth FROM people WHERE id=:id AND unit=:unit",
                params("id", personId, "unit", unit));
    }

    private long findOrCreatePerson(int unit, String name, String email, String phone, String birth, int profileId) {
        Map<String, Object> existing = row("""
                SELECT id FROM people WHERE unit=:unit AND (
                  (coalesce(:email,'')<>'' AND lower(coalesce(email,''))=lower(:email))
                  OR (coalesce(:phone,'')<>'' AND regexp_replace(coalesce(phone,''),'[^0-9]','','g')=:phone)
                ) LIMIT 1
                """, params("unit", unit, "email", clean(email), "phone", digits(phone)));
        if (existing != null) return ((Number) existing.get("id")).longValue();
        return insert("""
                INSERT INTO people(unit,name,category,email,phone,birth)
                VALUES (:unit,:name,:category,:email,:phone,:birth) RETURNING id
                """, params("unit", unit, "name", clean(name), "category", categoryForProfile(profileId),
                "email", clean(email), "phone", clean(phone), "birth", clean(birth)));
    }

    private long upsertIdentity(String name, String email, String cpf, String phone, LocalDate birth) {
        String cpfDigits = digits(cpf);
        String phoneDigits = digits(phone);
        Map<String, Object> existing = null;
        if (!blank(email)) {
            existing = row("SELECT id FROM person_identity WHERE lower(email)=lower(:email)", Map.of("email", email));
        }
        if (existing == null && !blank(cpfDigits)) {
            existing = row("SELECT id FROM person_identity WHERE cpf_digits=:cpf", Map.of("cpf", cpfDigits));
        }
        if (existing != null) {
            long id = ((Number) existing.get("id")).longValue();
            update("""
                    UPDATE person_identity SET full_name=:name,email=coalesce(nullif(:email,''),email),
                      cpf_digits=coalesce(nullif(:cpf,''),cpf_digits),
                      phone_digits=coalesce(nullif(:phone,''),phone_digits),
                      birth_date=coalesce(:birth,birth_date),updated_at=now()
                    WHERE id=:id
                    """, params("name", clean(name), "email", clean(email), "cpf", cpfDigits,
                    "phone", phoneDigits, "birth", birth, "id", id));
            return id;
        }
        return insert("""
                INSERT INTO person_identity(full_name,cpf_digits,email,phone_digits,birth_date)
                VALUES (:name,:cpf,:email,:phone,:birth) RETURNING id
                """, params("name", clean(name), "cpf", blank(cpfDigits) ? null : cpfDigits,
                "email", blank(email) ? null : email, "phone", blank(phoneDigits) ? null : phoneDigits, "birth", birth));
    }

    private String profileCode(int profileId) {
        return jdbc.sql("SELECT code FROM access_profiles WHERE id=:id")
                .param("id", profileId).query(String.class).optional().orElse("");
    }

    private String categoryForProfile(int profileId) {
        String code = profileCode(profileId);
        return switch (code) {
            case "STUDENT" -> "Aluno";
            case "GUARDIAN" -> "Responsável";
            case "TEACHER" -> "Professor";
            default -> "Funcionário";
        };
    }

    private static String profileForRole(String role) {
        return switch (role) {
            case "Administrador da rede" -> "NETWORK_ADMIN";
            case "Diretor escolar", "Vice-diretor" -> "UNIT_DIRECTOR";
            case "Coordenador pedagógico", "Orientador educacional", "Psicólogo escolar" -> "PEDAGOGICAL";
            case "Secretário escolar", "Assistente de secretaria", "Atendente de matrículas", "Recepcionista" -> "SECRETARY";
            case "Professor", "Auxiliar de sala" -> "TEACHER";
            case "Bibliotecário", "Auxiliar de biblioteca" -> "LIBRARIAN";
            case "Gestor financeiro", "Tesoureiro", "Contador" -> "FINANCE";
            case "Gestor de RH", "Assistente de RH" -> "HR";
            case "Almoxarife", "Comprador", "Gestor de operações", "Auxiliar de serviços gerais", "Porteiro",
                 "Motorista", "Nutricionista", "Auxiliar de cozinha", "Inspetor escolar", "Auxiliar de transporte" -> "STOCK";
            default -> "READ_ONLY";
        };
    }

    private String unitName(int unit) {
        return jdbc.sql("SELECT name FROM units WHERE id=:id").param("id", unit)
                .query(String.class).optional().orElse("");
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) if (!blank(value)) return value.trim();
        return "";
    }
}
