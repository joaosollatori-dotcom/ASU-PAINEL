package br.com.asu.painel.access;

import java.util.List;
import java.util.Set;
import java.util.UUID;

public final class AuthContext {
    private final UUID userId;
    private final String email;
    private final Long appUserId;
    private final String displayName;
    private final Long personIdentityId;
    private final boolean dev;
    private boolean networkAdmin;
    private Integer unitId;
    private List<Integer> allowedUnits = List.of();
    private Set<String> permissions = Set.of();
    private Set<String> profileCodes = Set.of();

    public AuthContext(UUID userId, String email, Long appUserId, String displayName, Long personIdentityId, boolean dev) {
        this.userId = userId;
        this.email = email;
        this.appUserId = appUserId;
        this.displayName = displayName == null || displayName.isBlank() ? email : displayName;
        this.personIdentityId = personIdentityId;
        this.dev = dev;
    }

    public static AuthContext development() {
        AuthContext context = new AuthContext(UUID.randomUUID(), "dev@asu.local", 0L, "Desenvolvimento", null, true);
        context.allowedUnits = List.of(1, 2);
        context.permissions = Set.of("*");
        context.profileCodes = Set.of("NETWORK_ADMIN");
        context.networkAdmin = true;
        return context;
    }

    public UUID userId() { return userId; }
    public String email() { return email; }
    public Long appUserId() { return appUserId; }
    public String displayName() { return displayName; }
    public Long personIdentityId() { return personIdentityId; }
    public boolean dev() { return dev; }
    public void setNetworkAdmin(boolean networkAdmin) { this.networkAdmin = networkAdmin; }
    public Integer unitId() { return unitId; }
    public void setUnitId(Integer unitId) { this.unitId = unitId; }
    public List<Integer> allowedUnits() { return allowedUnits; }
    public void setAllowedUnits(List<Integer> allowedUnits) { this.allowedUnits = allowedUnits == null ? List.of() : List.copyOf(allowedUnits); }
    public Set<String> permissions() { return permissions; }
    public void setPermissions(Set<String> permissions) { this.permissions = permissions == null ? Set.of() : Set.copyOf(permissions); }
    public Set<String> profileCodes() { return profileCodes; }
    public void setProfileCodes(Set<String> profileCodes) { this.profileCodes = profileCodes == null ? Set.of() : Set.copyOf(profileCodes); }
    public boolean hasPermission(String permission) { return dev || permissions.contains("*") || permissions.contains(permission); }
    public boolean isNetworkAdmin() { return dev || networkAdmin || profileCodes.contains("NETWORK_ADMIN"); }
}
