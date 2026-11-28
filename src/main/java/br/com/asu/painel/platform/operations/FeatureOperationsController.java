package br.com.asu.painel.platform.operations;

import br.com.asu.painel.platform.catalog.FeatureRegistry;
import br.com.asu.painel.platform.catalog.FeatureSpec;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class FeatureOperationsController {
    private final FeatureOperationsService service;
    public FeatureOperationsController(FeatureOperationsService service) { this.service = service; }

    @GetMapping("/api/v1/features") List<FeatureSpec> features() { return FeatureRegistry.all(); }

    @GetMapping("/api/v1/features/{code}") FeatureSpec feature(@PathVariable String code) {
        return FeatureRegistry.find(code).orElseThrow(() -> new br.com.asu.painel.common.NotFoundException("Função ASU não encontrada."));
    }

    @GetMapping("/api/v1/units/{unitId}/features/{code}/records")
    List<FeatureOperationsService.OperationRecord> records(@PathVariable int unitId, @PathVariable String code,
            @RequestParam(defaultValue = "") String status) { return service.list(unitId, code, status); }

    @PostMapping("/api/v1/units/{unitId}/features/{code}/records")
    @ResponseStatus(HttpStatus.CREATED)
    FeatureOperationsService.OperationRecord create(@PathVariable int unitId, @PathVariable String code,
            @Valid @RequestBody FeatureOperationsService.OperationInput input) { return service.create(unitId, code, input); }

    @GetMapping("/api/v1/units/{unitId}/feature-records/{id}")
    FeatureOperationsService.OperationRecord record(@PathVariable int unitId, @PathVariable long id) {
        return service.require(unitId, id);
    }

    @PutMapping("/api/v1/units/{unitId}/feature-records/{id}")
    FeatureOperationsService.OperationRecord update(@PathVariable int unitId, @PathVariable long id,
            @Valid @RequestBody FeatureOperationsService.OperationInput input) { return service.update(unitId, id, input); }

    @PostMapping("/api/v1/units/{unitId}/feature-records/{id}/transition")
    FeatureOperationsService.OperationRecord transition(@PathVariable int unitId, @PathVariable long id,
            @Valid @RequestBody FeatureOperationsService.TransitionInput input) { return service.transition(unitId, id, input); }

    @GetMapping("/api/v1/units/{unitId}/feature-records/{id}/events")
    List<FeatureOperationsService.OperationEvent> events(@PathVariable int unitId, @PathVariable long id) {
        return service.events(unitId, id);
    }

    @GetMapping(value = "/api/v1/units/{unitId}/features/{code}/report.csv", produces = "text/csv")
    ResponseEntity<byte[]> report(@PathVariable int unitId, @PathVariable String code,
            @RequestParam(defaultValue = "") String status) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType("text/csv;charset=UTF-8"));
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(code.toLowerCase() + ".csv", StandardCharsets.UTF_8).build());
        return ResponseEntity.ok().headers(headers).body(service.reportCsv(unitId, code, status));
    }

    @GetMapping("/api/v1/units/{unitId}/feature-records/{id}/attachments")
    List<FeatureOperationsService.Attachment> attachments(@PathVariable int unitId, @PathVariable long id) {
        return service.attachments(unitId, id);
    }

    @PostMapping(value = "/api/v1/units/{unitId}/feature-records/{id}/attachments",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    FeatureOperationsService.Attachment upload(@PathVariable int unitId, @PathVariable long id,
            @RequestParam String displayName, @RequestPart("file") MultipartFile file) {
        return service.upload(unitId, id, displayName, file);
    }

    @PutMapping(value = "/api/v1/units/{unitId}/feature-records/{id}/attachments/{attachmentId}/file",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    FeatureOperationsService.Attachment replaceAttachment(@PathVariable int unitId, @PathVariable long id,
            @PathVariable long attachmentId, @RequestPart("file") MultipartFile file) {
        return service.replaceAttachment(unitId, id, attachmentId, file);
    }

    @GetMapping("/api/v1/units/{unitId}/feature-records/{id}/attachments/{attachmentId}/download")
    ResponseEntity<byte[]> downloadAttachment(@PathVariable int unitId, @PathVariable long id,
            @PathVariable long attachmentId) {
        var file = service.downloadAttachment(unitId, id, attachmentId);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(file.fileName(), StandardCharsets.UTF_8).build());
        headers.setContentType(MediaType.parseMediaType(file.mimeType()));
        return ResponseEntity.ok().headers(headers).body(file.content());
    }
}
