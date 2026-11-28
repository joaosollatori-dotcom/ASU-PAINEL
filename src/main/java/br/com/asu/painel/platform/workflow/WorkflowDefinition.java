package br.com.asu.painel.platform.workflow;

import java.util.HashSet;
import java.util.List;
import java.util.Map;

public final class WorkflowDefinition {
    private final String key;
    private final String initialStatus;
    private final List<String> statuses;
    private final Map<String, List<String>> transitions;

    public WorkflowDefinition(String key, String initialStatus, List<String> statuses,
            Map<String, List<String>> transitions) {
        if (key == null || key.isBlank()) throw new IllegalArgumentException("A chave do workflow é obrigatória.");
        if (statuses == null || statuses.isEmpty() || new HashSet<>(statuses).size() != statuses.size())
            throw new IllegalArgumentException("Os status do workflow devem ser únicos.");
        if (!statuses.contains(initialStatus)) throw new IllegalArgumentException("O status inicial deve estar declarado.");
        for (var transition : transitions.entrySet()) {
            if (!statuses.contains(transition.getKey()) || !statuses.containsAll(transition.getValue()))
                throw new IllegalArgumentException("Toda transição deve usar status declarados.");
        }
        this.key = key;
        this.initialStatus = initialStatus;
        this.statuses = List.copyOf(statuses);
        this.transitions = Map.copyOf(transitions);
    }

    public String key() { return key; }
    public String initialStatus() { return initialStatus; }
    public List<String> statuses() { return statuses; }
    public boolean canMove(String from, String to) {
        return transitions.getOrDefault(from, List.of()).contains(to);
    }
}
