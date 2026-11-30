package br.com.asu.painel.network;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import br.com.asu.painel.access.AuthContext;
import br.com.asu.painel.access.AuthContextHolder;
import br.com.asu.painel.common.ApiExceptionHandler;
import br.com.asu.painel.common.NotFoundException;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class NetworkControllerTest {
    private NetworkService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        AuthContextHolder.set(AuthContext.development());
        service = org.mockito.Mockito.mock(NetworkService.class);
        mvc = MockMvcBuilders.standaloneSetup(new NetworkController(service))
                .setControllerAdvice(new ApiExceptionHandler()).build();
    }

    @AfterEach
    void tearDown() {
        AuthContextHolder.clear();
    }

    @Test
    void listsTheTwoManagedUnits() throws Exception {
        when(service.units(List.of(1, 2))).thenReturn(List.of(
                new NetworkService.Unit(1, "ASU - Mutuns", "", ""),
                new NetworkService.Unit(2, "ASU - R. de Palha", "", "")));

        mvc.perform(get("/api/v1/units"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("ASU - Mutuns"))
                .andExpect(jsonPath("$[1].name").value("ASU - R. de Palha"));
    }

    @Test
    void returnsAConsistentNotFoundResponse() throws Exception {
        when(service.requireUnit(99)).thenThrow(new NotFoundException("Unidade escolar não encontrada."));

        mvc.perform(get("/api/v1/units/99"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404))
                .andExpect(jsonPath("$.message").value("Unidade escolar não encontrada."));
    }

    @Test
    void exposesConsolidatedDashboardTotals() throws Exception {
        when(service.dashboard(List.of(1, 2))).thenReturn(Map.of("totals", Map.of("students", 12), "units", List.of()));

        mvc.perform(get("/api/v1/dashboard"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totals.students").value(12));
    }
}
