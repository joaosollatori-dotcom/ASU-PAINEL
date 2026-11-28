package br.com.asu.painel.platform.workflow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class WorkflowDefinitionTest {
    @Test
    void acceptsOnlyDeclaredStateTransitions() {
        WorkflowDefinition definition = new WorkflowDefinition(
                "requerimento",
                "ABERTO",
                List.of("ABERTO", "EM_ANALISE", "CONCLUIDO", "CANCELADO"),
                Map.of("ABERTO", List.of("EM_ANALISE", "CANCELADO"),
                        "EM_ANALISE", List.of("CONCLUIDO", "CANCELADO")));

        assertThat(definition.canMove("ABERTO", "EM_ANALISE")).isTrue();
        assertThat(definition.canMove("ABERTO", "CONCLUIDO")).isFalse();
        assertThat(definition.canMove("CONCLUIDO", "ABERTO")).isFalse();
    }

    @Test
    void rejectsInvalidOrAmbiguousDefinitions() {
        assertThatThrownBy(() -> new WorkflowDefinition("", "ABERTO", List.of("ABERTO"), Map.of()))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new WorkflowDefinition("x", "NOVO", List.of("ABERTO"), Map.of()))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new WorkflowDefinition("x", "ABERTO", List.of("ABERTO", "ABERTO"), Map.of()))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
