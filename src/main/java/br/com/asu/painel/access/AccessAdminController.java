package br.com.asu.painel.access;

import br.com.asu.painel.access.AccessDtos.AccessRequestApproval;
import br.com.asu.painel.access.AccessDtos.AccessRequestView;
import br.com.asu.painel.access.AccessDtos.AccessUpdateInput;
import br.com.asu.painel.access.AccessDtos.ApproveRequestInput;
import br.com.asu.painel.access.AccessDtos.AuditView;
import br.com.asu.painel.access.AccessDtos.InvitationInput;
import br.com.asu.painel.access.AccessDtos.InvitationView;
import br.com.asu.painel.access.AccessDtos.MessageView;
import br.com.asu.painel.access.AccessDtos.PermissionView;
import br.com.asu.painel.access.AccessDtos.ProfileView;
import br.com.asu.painel.access.AccessDtos.ResetInput;
import br.com.asu.painel.access.AccessDtos.ReviewInput;
import br.com.asu.painel.access.AccessDtos.UserAccessView;
import br.com.asu.painel.access.AccessDtos.UserPermissionInput;
import br.com.asu.painel.access.AccessDtos.UserPermissionView;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/access")
public class AccessAdminController {
    private final AccessService service;

    public AccessAdminController(AccessService service) { this.service = service; }

    @GetMapping("/users")
    @RequirePermission("users.read")
    List<UserAccessView> users() {
        return service.users(AuthContextHolder.require());
    }

    @GetMapping("/profiles")
    @RequirePermission("users.read")
    List<ProfileView> profiles() {
        return service.profiles(AuthContextHolder.require());
    }

    @GetMapping("/profiles/{id}/permissions")
    @RequirePermission("users.read")
    List<String> profilePermissions(@PathVariable int id) {
        return service.profilePermissions(id);
    }

    @GetMapping("/permissions")
    @RequirePermission("users.read")
    List<PermissionView> permissions() {
        return service.permissionCatalog();
    }

    @GetMapping("/users/{id}/permissions")
    @RequirePermission("users.read")
    UserPermissionView userPermissions(@PathVariable long id, @RequestParam int unit) {
        return service.userPermissions(AuthContextHolder.require(), id, unit);
    }

    @PutMapping("/users/{id}/permissions")
    @RequirePermission("users.permissions")
    UserPermissionView updateUserPermissions(@PathVariable long id, @RequestBody UserPermissionInput input,
                                             HttpServletRequest request) {
        return service.updateUserPermissions(AuthContextHolder.require(), id, input, request);
    }

    @PostMapping("/maintenance/reset")
    @RequirePermission("settings.manage")
    MessageView resetOperationalData(@RequestBody ResetInput input, HttpServletRequest request) {
        return service.resetOperationalData(AuthContextHolder.require(), input, request);
    }

    @GetMapping("/invitations")
    @RequirePermission("users.read")
    List<InvitationView> invitations() {
        return service.invitations(AuthContextHolder.require());
    }

    @PostMapping("/invitations")
    @RequirePermission("users.invite")
    InvitationView createInvitation(@RequestBody InvitationInput input, HttpServletRequest request) {
        return service.createInvitation(AuthContextHolder.require(), input, request);
    }

    @PostMapping("/invitations/{id}/approve")
    @RequirePermission("users.approve")
    InvitationView approveInvitation(@PathVariable long id, HttpServletRequest request) {
        return service.approveInvitation(AuthContextHolder.require(), id, request);
    }

    @PostMapping("/invitations/{id}/resend")
    @RequirePermission("users.invite")
    InvitationView resendInvitation(@PathVariable long id, HttpServletRequest request) {
        return service.resendInvitation(AuthContextHolder.require(), id, request);
    }

    @PostMapping("/invitations/{id}/cancel")
    @RequirePermission("users.invite")
    InvitationView cancelInvitation(@PathVariable long id, HttpServletRequest request) {
        return service.cancelInvitation(AuthContextHolder.require(), id, request);
    }

    @GetMapping("/requests")
    @RequirePermission("users.read")
    List<AccessRequestView> requests() {
        return service.accessRequests(AuthContextHolder.require());
    }

    @PostMapping("/requests/{id}/approve")
    @RequirePermission("users.approve")
    AccessRequestApproval approveRequest(@PathVariable long id, @RequestBody ApproveRequestInput input, HttpServletRequest request) {
        return service.approveAccessRequest(AuthContextHolder.require(), id, input, request);
    }

    @PostMapping("/requests/{id}/reject")
    @RequirePermission("users.approve")
    AccessRequestView rejectRequest(@PathVariable long id, @RequestBody ReviewInput input, HttpServletRequest request) {
        return service.rejectAccessRequest(AuthContextHolder.require(), id, input, request);
    }

    @PutMapping("/users/{id}")
    @RequirePermission("users.manage")
    MessageView updateAccess(@PathVariable long id, @RequestBody AccessUpdateInput input, HttpServletRequest request) {
        return service.updateAccess(AuthContextHolder.require(), id, input, request);
    }

    @PostMapping("/users/{id}/disable")
    @RequirePermission("users.manage")
    MessageView disableUser(@PathVariable long id, HttpServletRequest request) {
        return service.disableUser(AuthContextHolder.require(), id, request);
    }

    @PostMapping("/users/{id}/enable")
    @RequirePermission("users.manage")
    MessageView enableUser(@PathVariable long id, HttpServletRequest request) {
        return service.enableUser(AuthContextHolder.require(), id, request);
    }

    @GetMapping("/audit")
    @RequirePermission("audit.read")
    List<AuditView> audit(@RequestParam(defaultValue = "100") int limit) {
        return service.auditLog(AuthContextHolder.require(), limit);
    }
}
