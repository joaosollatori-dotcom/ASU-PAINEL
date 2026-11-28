package br.com.asu.painel.enrollment;

import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/units/{unitId}")
public class StudentOperationsController {
    private final StudentOperationsService service;
    public StudentOperationsController(StudentOperationsService service) { this.service = service; }

    @GetMapping("/required-documents") List<StudentOperationsService.RequiredDocument> requiredDocuments(
            @PathVariable int unitId) { return service.requiredDocuments(unitId); }
    @PostMapping("/required-documents") StudentOperationsService.RequiredDocument createRequiredDocument(
            @PathVariable int unitId, @Valid @RequestBody StudentOperationsService.RequiredDocumentInput input) {
        return service.createRequiredDocument(unitId, input);
    }
    @PutMapping("/required-documents/{id}") StudentOperationsService.RequiredDocument updateRequiredDocument(
            @PathVariable int unitId, @PathVariable int id,
            @Valid @RequestBody StudentOperationsService.RequiredDocumentInput input) {
        return service.updateRequiredDocument(unitId, id, input);
    }

    @GetMapping("/students/{studentId}/document-expectations") List<StudentOperationsService.Expectation> expectations(@PathVariable int unitId, @PathVariable int studentId) { return service.expectations(unitId, studentId); }
    @PutMapping("/students/{studentId}/document-expectations") List<StudentOperationsService.Expectation> expectation(@PathVariable int unitId, @PathVariable int studentId, @Valid @RequestBody StudentOperationsService.ExpectationInput input) { return service.saveExpectation(unitId, studentId, input); }

    @GetMapping("/students/{studentId}/documents") List<StudentOperationsService.Document> documents(
            @PathVariable int unitId, @PathVariable int studentId) { return service.documents(unitId, studentId); }
    @PostMapping(value = "/students/{studentId}/documents", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    StudentOperationsService.Document upload(@PathVariable int unitId, @PathVariable int studentId,
            @Valid @RequestPart("data") StudentOperationsService.DocumentInput input,
            @RequestPart("file") MultipartFile file) { return service.upload(unitId, studentId, input, file); }
    @PutMapping("/students/{studentId}/documents/{documentId}") StudentOperationsService.Document updateDocument(
            @PathVariable int unitId, @PathVariable int studentId, @PathVariable long documentId,
            @Valid @RequestBody StudentOperationsService.DocumentInput input) {
        return service.updateDocument(unitId, studentId, documentId, input);
    }
    @PutMapping(value = "/students/{studentId}/documents/{documentId}/file", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    StudentOperationsService.Document replaceFile(@PathVariable int unitId, @PathVariable int studentId,
            @PathVariable long documentId, @RequestPart("file") MultipartFile file) {
        return service.replaceFile(unitId, studentId, documentId, file);
    }
    @GetMapping("/students/{studentId}/documents/{documentId}/download") ResponseEntity<byte[]> download(
            @PathVariable int unitId, @PathVariable int studentId, @PathVariable long documentId) {
        StudentOperationsService.StoredFile file = service.download(unitId, studentId, documentId);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(file.fileName(), StandardCharsets.UTF_8).build());
        headers.setContentType(MediaType.parseMediaType(file.mimeType()));
        return ResponseEntity.ok().headers(headers).body(file.content());
    }

    @GetMapping("/students/{studentId}/documents/{documentId}/versions")
    List<StudentOperationsService.FileVersion> versions(@PathVariable int unitId, @PathVariable int studentId, @PathVariable long documentId) {
        return service.versions(unitId, studentId, documentId);
    }
    @GetMapping("/students/{studentId}/documents/{documentId}/versions/{version}/download")
    ResponseEntity<byte[]> downloadVersion(@PathVariable int unitId, @PathVariable int studentId, @PathVariable long documentId, @PathVariable int version) {
        var file = service.downloadVersion(unitId, studentId, documentId, version);
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file.fileName(), StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType(file.mimeType())).body(file.content());
    }

    @GetMapping("/uniforms") List<StudentOperationsService.UniformRequest> uniforms(@PathVariable int unitId,
            @RequestParam(required = false) Integer student) { return service.uniforms(unitId, student); }
    @PostMapping("/students/{studentId}/uniforms") StudentOperationsService.UniformRequest requestUniform(
            @PathVariable int unitId, @PathVariable int studentId,
            @Valid @RequestBody StudentOperationsService.UniformInput input) {
        return service.requestUniform(unitId, studentId, input);
    }
    @PutMapping("/uniforms/{id}/status") StudentOperationsService.UniformRequest updateUniformStatus(
            @PathVariable int unitId, @PathVariable long id,
            @Valid @RequestBody StudentOperationsService.UniformStatusInput input) {
        return service.updateUniformStatus(unitId, id, input);
    }
}
