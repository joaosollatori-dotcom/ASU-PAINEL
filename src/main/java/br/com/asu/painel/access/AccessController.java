package br.com.asu.painel.access;

import br.com.asu.painel.access.AccessDtos.AccessRequestInput;
import br.com.asu.painel.access.AccessDtos.ChallengeView;
import br.com.asu.painel.access.AccessDtos.LoginInput;
import br.com.asu.painel.access.AccessDtos.MagicLinkInput;
import br.com.asu.painel.access.AccessDtos.MeView;
import br.com.asu.painel.access.AccessDtos.MessageView;
import br.com.asu.painel.access.AccessDtos.ResendInput;
import br.com.asu.painel.access.AccessDtos.UnitSelectionInput;
import br.com.asu.painel.access.AccessDtos.VerifyInput;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AccessController {
    private final AccessService service;

    public AccessController(AccessService service) { this.service = service; }

    @PostMapping("/login")
    Object login(@RequestBody LoginInput input, HttpServletRequest request, HttpServletResponse response) {
        return service.login(input, request, response);
    }

    @PostMapping("/verify")
    MeView verify(@RequestBody VerifyInput input, HttpServletRequest request, HttpServletResponse response) {
        return service.verify(input, request, response);
    }

    @PostMapping("/magic")
    MeView magic(@RequestBody MagicLinkInput input, HttpServletRequest request, HttpServletResponse response) {
        return service.magic(input, request, response);
    }

    @PostMapping("/resend")
    MessageView resend(@RequestBody ResendInput input, HttpServletRequest request) {
        return service.resend(input, request);
    }

    @PostMapping("/refresh")
    MeView refresh(HttpServletRequest request, HttpServletResponse response) {
        return service.refresh(request, response);
    }

    @PostMapping("/logout")
    MessageView logout(HttpServletRequest request, HttpServletResponse response) {
        return service.logout(AuthContextHolder.require(), request, response);
    }

    @GetMapping("/me")
    MeView me(HttpServletRequest request) {
        return service.me(AuthContextHolder.require(), service.selectedUnit(request));
    }

    @PostMapping("/select-unit")
    MeView selectUnit(@RequestBody UnitSelectionInput input, HttpServletResponse response) {
        return service.selectUnit(AuthContextHolder.require(), input.unit(), response);
    }

    @PostMapping("/access-request")
    MessageView requestAccess(@RequestBody AccessRequestInput input, HttpServletRequest request) {
        return service.requestAccess(input, request);
    }
}
