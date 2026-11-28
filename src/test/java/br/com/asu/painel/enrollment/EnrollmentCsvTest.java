package br.com.asu.painel.enrollment;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import br.com.asu.painel.network.NetworkService;
import br.com.asu.painel.academic.AcademicService;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class EnrollmentCsvTest {
    @Test void exportReflectsParticipantSearchAndUnitWithoutClaimingAnAuthenticatedUser() {
        NetworkService network=mock(NetworkService.class);
        when(network.requireUnit(1)).thenReturn(new NetworkService.Unit(1,"Mutuns","",""));
        var service=spy(new EnrollmentService(mock(JdbcClient.class),network,mock(AcademicService.class)));
        doReturn(List.of(enrollment(1,2,"João"),enrollment(2,3,"Maria"))).when(service).list(1,"Ativa");
        String csv=new String(service.reportCsv(1,"Ativa",2,"JOÃO",null),StandardCharsets.UTF_8);
        assertTrue(csv.contains("Mutuns · cód. 1"));assertTrue(csv.contains("Não identificado"));
        assertTrue(csv.contains("\"Total de registros\";\"1\""));
        assertTrue(csv.contains("Participante: cód. 2"));assertTrue(csv.contains("Busca: JOÃO"));
        assertTrue(csv.contains("\"João\""));assertFalse(csv.contains("Maria"));
        assertTrue(csv.contains("28/11/2026"));
        String empty=new String(service.reportCsv(1,"Ativa",2,"inexistente",null),StandardCharsets.UTF_8);
        assertTrue(empty.contains("\"Total de registros\";\"0\""));
    }
    @Test void endpointPropagatesOnlyServerPrincipalAndCarriesDownloadHeaders() throws Exception {
        EnrollmentService service=mock(EnrollmentService.class);
        byte[] payload="csv".getBytes(StandardCharsets.UTF_8);
        when(service.reportCsv(1,"Ativa",2,"João","operador")).thenReturn(payload);
        var mvc=MockMvcBuilders.standaloneSetup(new EnrollmentController(service)).build();
        mvc.perform(get("/api/v1/units/1/enrollments/report.csv").param("status","Ativa").param("student","2").param("search","João").principal(()->"operador"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(header().string("Content-Disposition","attachment; filename=\"matriculas-unidade-1.csv\""))
                .andExpect(content().bytes(payload));
        verify(service).reportCsv(1,"Ativa",2,"João","operador");
    }
    private EnrollmentService.Enrollment enrollment(int id,int student,String name) {
        return new EnrollmentService.Enrollment(id,1,student,name,20,"Grupo A",10,"2026","Presencial","Ativa",null,null,"","","Pendente",LocalDate.of(2026,11,28),null);
    }
}
