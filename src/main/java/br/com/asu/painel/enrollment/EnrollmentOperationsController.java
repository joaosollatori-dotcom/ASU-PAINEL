package br.com.asu.painel.enrollment;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class EnrollmentOperationsController {
    private final EnrollmentOperationsService service;
    public EnrollmentOperationsController(EnrollmentOperationsService service) { this.service = service; }

    @GetMapping("/api/v1/units/{unitId}/enrollment-settings/{yearId}")
    EnrollmentOperationsService.Settings settings(@PathVariable int unitId, @PathVariable int yearId) {
        return service.settings(unitId, yearId);
    }
    @PutMapping("/api/v1/units/{unitId}/enrollment-settings/{yearId}")
    EnrollmentOperationsService.Settings saveSettings(@PathVariable int unitId, @PathVariable int yearId,
            @RequestBody EnrollmentOperationsService.SettingsInput input) {
        return service.saveSettings(unitId, yearId, input);
    }

    @GetMapping("/api/v1/units/{unitId}/enrollment-settings/{yearId}/phases")
    List<EnrollmentOperationsService.Phase> phases(@PathVariable int unitId, @PathVariable int yearId) {
        return service.phases(unitId, yearId);
    }
    @PostMapping("/api/v1/units/{unitId}/enrollment-settings/{yearId}/phases")
    @ResponseStatus(HttpStatus.CREATED)
    EnrollmentOperationsService.Phase createPhase(@PathVariable int unitId, @PathVariable int yearId,
            @Valid @RequestBody EnrollmentOperationsService.PhaseInput input) {
        return service.createPhase(unitId, yearId, input);
    }
    @PutMapping("/api/v1/units/{unitId}/enrollment-settings/{yearId}/phases/{id}")
    EnrollmentOperationsService.Phase updatePhase(@PathVariable int unitId, @PathVariable int yearId,
            @PathVariable int id, @Valid @RequestBody EnrollmentOperationsService.PhaseInput input) {
        return service.updatePhase(unitId, yearId, id, input);
    }
    @DeleteMapping("/api/v1/units/{unitId}/enrollment-settings/{yearId}/phases/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deletePhase(@PathVariable int unitId, @PathVariable int yearId, @PathVariable int id) {
        service.deletePhase(unitId, yearId, id);
    }

    @PostMapping("/api/v1/units/{unitId}/students/{studentId}/pre-enrollment")
    @ResponseStatus(HttpStatus.CREATED)
    EnrollmentOperationsService.Application createPreEnrollment(@PathVariable int unitId, @PathVariable int studentId,
            @Valid @RequestBody EnrollmentOperationsService.PreEnrollmentInput input) {
        return service.createPreEnrollment(unitId, studentId, input);
    }

    @GetMapping("/api/v1/units/{unitId}/enrollment-applications")
    List<EnrollmentOperationsService.Application> applications(@PathVariable int unitId,
            @RequestParam(defaultValue = "") String status) { return service.applications(unitId, status); }
    @PostMapping("/api/v1/units/{unitId}/enrollment-applications")
    @ResponseStatus(HttpStatus.CREATED)
    EnrollmentOperationsService.Application createApplication(@PathVariable int unitId,
            @Valid @RequestBody EnrollmentOperationsService.ApplicationInput input) {
        return service.createApplication(unitId, input);
    }
    @PutMapping("/api/v1/units/{unitId}/enrollment-applications/{id}/status")
    EnrollmentOperationsService.Application applicationStatus(@PathVariable int unitId, @PathVariable long id,
            @Valid @RequestBody EnrollmentOperationsService.ApplicationStatusInput input) {
        return service.updateApplicationStatus(unitId, id, input);
    }
    @PostMapping("/api/v1/units/{unitId}/enrollment-applications/{id}/convert")
    EnrollmentService.Enrollment convertApplication(@PathVariable int unitId, @PathVariable long id,
            @Valid @RequestBody EnrollmentOperationsService.ConvertApplicationInput input) {
        return service.convertApplication(unitId, id, input);
    }

    @GetMapping("/api/v1/units/{unitId}/enrollment-applications/{id}/documents")
    List<EnrollmentOperationsService.ApplicationDocument> applicationDocuments(@PathVariable int unitId, @PathVariable long id) { return service.applicationDocuments(unitId, id); }
    @PostMapping(value="/api/v1/units/{unitId}/enrollment-applications/{id}/documents", consumes="multipart/form-data")
    List<EnrollmentOperationsService.ApplicationDocument> addApplicationDocument(@PathVariable int unitId, @PathVariable long id,
            @RequestParam String documentType, @RequestParam String status, @RequestParam(defaultValue="") String notes,
            @org.springframework.web.bind.annotation.RequestPart(required=false) org.springframework.web.multipart.MultipartFile file) {
        return service.addApplicationDocument(unitId, id, documentType, status, notes, file);
    }
    @GetMapping("/api/v1/units/{unitId}/enrollment-applications/{id}/documents/{document}/download")
    org.springframework.http.ResponseEntity<byte[]> applicationFile(@PathVariable int unitId, @PathVariable long id, @PathVariable long document) {
        var file = service.applicationFile(unitId, id, document);
        return org.springframework.http.ResponseEntity.ok().header("Content-Disposition", org.springframework.http.ContentDisposition.attachment().filename(file.fileName(), java.nio.charset.StandardCharsets.UTF_8).build().toString()).contentType(org.springframework.http.MediaType.parseMediaType(file.mimeType())).body(file.content());
    }

    @GetMapping("/api/v1/units/{unitId}/reenrollment-invitations")
    List<EnrollmentOperationsService.Invitation> invitations(@PathVariable int unitId,
            @RequestParam(required = false) Integer enrollment) { return service.invitations(unitId, enrollment); }
    @PostMapping("/api/v1/units/{unitId}/enrollments/{enrollmentId}/reenrollment-invitations")
    EnrollmentOperationsService.Invitation createInvitation(@PathVariable int unitId,
            @PathVariable int enrollmentId, @Valid @RequestBody EnrollmentOperationsService.InvitationInput input) {
        return service.createInvitation(unitId, enrollmentId, input);
    }
    @PostMapping("/api/v1/units/{unitId}/reenrollment-invitations/{id}/sent")
    EnrollmentOperationsService.Invitation markInvitationSent(@PathVariable int unitId, @PathVariable long id) {
        return service.markInvitationSent(unitId, id);
    }

    @GetMapping("/api/v1/reenrollment/{token}")
    EnrollmentOperationsService.Invitation invitation(@PathVariable UUID token) {
        return service.invitationByToken(token);
    }
    @PostMapping("/api/v1/reenrollment/{token}/accept")
    EnrollmentService.Enrollment acceptInvitation(@PathVariable UUID token,
            @Valid @RequestBody EnrollmentOperationsService.AcceptInvitationInput input) {
        return service.acceptInvitation(token, input);
    }
}
