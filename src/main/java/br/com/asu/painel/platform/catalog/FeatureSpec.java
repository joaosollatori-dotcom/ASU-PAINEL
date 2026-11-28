package br.com.asu.painel.platform.catalog;

import java.util.List;

public record FeatureSpec(String code, String area, String name, String boundedContext,
        Capability capability, String apiPath, List<String> stakeholders,
        List<String> acceptanceCriteria) {
    public enum Capability {
        CADASTRO, PROCESSO, CONSULTA, RELATORIO, CONFIGURACAO, TRANSACAO, INTEGRACAO, AUTOMACAO
    }
}
