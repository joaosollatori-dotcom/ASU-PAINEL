package br.com.asu.painel.platform.operations;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.asu.painel.common.ApiExceptionHandler;
import br.com.asu.painel.platform.catalog.FeatureRegistry;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.mock.web.MockMultipartFile;

class FeatureOperationsControllerTest {
    private FeatureOperationsService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = org.mockito.Mockito.mock(FeatureOperationsService.class);
        mvc = MockMvcBuilders.standaloneSetup(new FeatureOperationsController(service))
                .setControllerAdvice(new ApiExceptionHandler()).build();
    }

    @Test
    void listsTheCompleteFeatureContract() throws Exception {
        mvc.perform(get("/api/v1/features"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(264))
                .andExpect(jsonPath("$[0].code").value("ASU-001"));
    }

    @Test
    void createsAUnitScopedOperationalRecord() throws Exception {
        var record = new FeatureOperationsService.OperationRecord(10, 1, "ASU-128", "Requerimento de histórico",
                "ABERTO", "NORMAL", null, null, null, BigDecimal.ZERO, LocalDate.of(2026, 12, 10),
                Map.of("requester", "Aluno"), OffsetDateTime.parse("2026-11-28T10:00:00Z"),
                OffsetDateTime.parse("2026-11-28T10:00:00Z"));
        when(service.create(any(Integer.class), any(String.class), any())).thenReturn(record);

        mvc.perform(post("/api/v1/units/1/features/ASU-128/records")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Requerimento de histórico","priority":"NORMAL",
                                 "dueOn":"2026-12-10","amount":0,"data":{"requester":"Aluno"}}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.featureCode").value("ASU-128"))
                .andExpect(jsonPath("$.status").value("ABERTO"));
    }

    @Test
    void returnsHistoryForAuditability() throws Exception {
        when(service.events(1, 10)).thenReturn(List.of(
                new FeatureOperationsService.OperationEvent(1, 10, "CRIADO", "", "ABERTO",
                        "Registro criado", Map.of(), OffsetDateTime.parse("2026-11-28T10:00:00Z"))));

        mvc.perform(get("/api/v1/units/1/feature-records/10/events"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].eventType").value("CRIADO"));
    }

    @Test
    void uploadsVersionedEvidenceToAnOperationalRecord() throws Exception {
        var attachment = new FeatureOperationsService.Attachment(5, 10, "Comprovante", "recibo.pdf",
                "application/pdf", 4, 1, OffsetDateTime.parse("2026-11-28T10:00:00Z"));
        when(service.upload(any(Integer.class), any(Long.class), any(String.class), any())).thenReturn(attachment);
        var file = new MockMultipartFile("file", "recibo.pdf", "application/pdf", "PDF".getBytes());

        mvc.perform(multipart("/api/v1/units/1/feature-records/10/attachments")
                        .file(file).param("displayName", "Comprovante"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.fileName").value("recibo.pdf"))
                .andExpect(jsonPath("$.version").value(1));
    }
}
