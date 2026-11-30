package br.com.asu.painel.access;

import java.util.List;
import java.util.UUID;

public final class AccessDtos {
    private AccessDtos() {}

    public record LoginInput(String email, String password) {}
    public record VerifyInput(String challengeId, String code) {}
    public record MagicLinkInput(String accessToken, String refreshToken, Long expiresIn) {}
    public record ResendInput(String challengeId) {}
    public record UnitSelectionInput(int unit) {}
    public record AccessRequestInput(String fullName, String cpf, String email, String phone, String birthDate, int unit, String message) {}
    public record InvitationInput(String email, Integer personId, int unit, int profileId, String validFrom, String validUntil) {}
    public record AccessUpdateInput(Long accessId, int unit, int profileId, String validFrom, String validUntil, boolean active) {}
    public record ProfileInput(String name) {}
    public record ResetInput(String confirmation) {}
    public record PermissionOverrideInput(String code, String effect) {}
    public record UserPermissionInput(int unit, List<PermissionOverrideInput> overrides) {}
    public record ReviewInput(String notes) {}
    public record ApproveRequestInput(Integer profileId, Integer personId, String notes) {}

    public record UnitView(int id, String name) {}
    public record ProfileView(int id, String code, String name, String scope, int rank, String description,
                              boolean manageable) {
        public ProfileView(int id, String code, String name, String scope, int rank, String description) {
            this(id, code, name, scope, rank, description, false);
        }
    }
    public record MeView(UUID userId, String name, String email, boolean hasPhoto, List<UnitView> units,
            Integer selectedUnit, List<String> permissions, List<ProfileView> profiles) {}
    public record ChallengeView(String challengeId, String email, String message, String expiresAt) {}
    public record UserAccessView(long appUserId, UUID userId, String name, String email, String status,
            Integer unitId, String unitName, Integer profileId, String profileName, boolean active,
            String validFrom, String validUntil, String lastLoginAt, Long accessId, boolean hasPhoto) {}
    public record PermissionView(String code, String module, String description) {}
    public record PermissionOverrideView(String code, String effect) {}
    public record UserPermissionView(long appUserId, long accessId, int unitId, String unitName, int profileId,
            String profileName, List<String> profilePermissions, List<String> effectivePermissions,
            List<PermissionOverrideView> overrides, boolean editable, String reason) {}
    public record InvitationView(long id, String email, String personName, int unitId, String unitName,
            int profileId, String profileName, String status, String expiresAt, String createdAt,
            String createdBy, String approvedBy, String inviteLink, String code) {}
    public record AccessRequestView(long id, String fullName, String cpf, String email, String phone,
            String birthDate, int unitId, String unitName, Integer requestedProfileId,
            String requestedProfileName, String message, String status, String createdAt,
            String reviewedAt, String reviewNotes) {}
    public record AccessRequestApproval(AccessRequestView request, InvitationView invitation) {}
    public record AuditView(long id, String occurredAt, String actor, String unitName, String action,
            String entityType, String entityId, String beforeData, String afterData) {}
    public record MessageView(String message) {}
}
