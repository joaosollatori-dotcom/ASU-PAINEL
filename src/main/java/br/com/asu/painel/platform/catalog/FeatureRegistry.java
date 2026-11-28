package br.com.asu.painel.platform.catalog;

import br.com.asu.painel.platform.catalog.FeatureSpec.Capability;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

public final class FeatureRegistry {
    private static final Map<String, String[]> NAMES = loadNames();
    private static final Map<String, FeatureSpec> FEATURES = build();

    private FeatureRegistry() {}

    public static List<FeatureSpec> all() { return List.copyOf(FEATURES.values()); }
    public static Optional<FeatureSpec> find(String code) { return Optional.ofNullable(FEATURES.get(code)); }

    private static Map<String, FeatureSpec> build() {
        Map<String, FeatureSpec> result = new LinkedHashMap<>();
        addRange(result, 1, 9, "Rede e unidades", "rede-identidade", Capability.CONFIGURACAO, "Direção", "Administrador");
        addRange(result, 10, 22, "Cadastros e vínculos", "rede-identidade", Capability.CADASTRO, "Secretaria", "Responsável");
        addRange(result, 23, 43, "Matrículas e vagas", "admissao-matriculas", Capability.PROCESSO, "Secretaria", "Responsável");
        addRange(result, 44, 64, "Estrutura acadêmica", "academico", Capability.CONFIGURACAO, "Coordenação", "Professor");
        addRange(result, 65, 79, "Docência e aulas", "ensino-aprendizagem", Capability.PROCESSO, "Professor", "Coordenação");
        addRange(result, 80, 96, "Avaliações e aprendizagem", "ensino-aprendizagem", Capability.PROCESSO, "Professor", "Aluno");
        addRange(result, 97, 108, "Notas, frequência e resultados", "ensino-aprendizagem", Capability.TRANSACAO, "Professor", "Coordenação");
        addRange(result, 111, 117, "Notas, frequência e resultados", "ensino-aprendizagem", Capability.CONFIGURACAO, "Coordenação", "Aluno");
        addRange(result, 118, 137, "Documentos e secretaria", "secretaria-documentos", Capability.PROCESSO, "Secretaria", "Aluno");
        add(result, "Contratos, bolsas e preços", "financeiro-fiscal", Capability.TRANSACAO,
                List.of("Financeiro", "Responsável"), 139, 140, 141, 143);
        add(result, "Financeiro e pagamentos", "financeiro-fiscal", Capability.TRANSACAO,
                List.of("Financeiro", "Responsável"), 144, 170, 171);
        add(result, "Fiscal, contabilidade e orçamento", "financeiro-fiscal", Capability.PROCESSO,
                List.of("Financeiro", "Direção"), 190, 191, 192);
        add(result, "Captação e processo seletivo", "admissao-matriculas", Capability.PROCESSO,
                List.of("Secretaria", "Candidato"), 194, 196, 198, 199, 201, 202, 203, 204);
        addRange(result, 206, 227, "Comunicação e calendário", "comunicacao-atendimento", Capability.PROCESSO, "Secretaria", "Família");
        addRange(result, 228, 232, "Ocorrências e atendimento", "comunicacao-atendimento", Capability.PROCESSO, "Coordenação", "Aluno");
        addRange(result, 233, 236, "Pessoas, cargos e RH", "rede-identidade", Capability.CADASTRO, "RH", "Direção");
        add(result, "Pessoas, cargos e RH", "rede-identidade", Capability.RELATORIO,
                List.of("RH", "Direção"), 239, 245, 248);
        add(result, "Biblioteca e acervo", "recursos-escolares", Capability.PROCESSO,
                List.of("Biblioteca", "Aluno"), 251);
        addRange(result, 253, 276, "Biblioteca e acervo", "recursos-escolares", Capability.PROCESSO, "Biblioteca", "Aluno");
        addRange(result, 277, 282, "Estoque, patrimônio e compras", "recursos-escolares", Capability.TRANSACAO, "Almoxarifado", "Direção");
        addRange(result, 283, 289, "Transporte e alimentação", "recursos-escolares", Capability.PROCESSO, "Operação", "Aluno");
        addRange(result, 290, 291, "Acesso físico à escola", "recursos-escolares", Capability.TRANSACAO, "Portaria", "Aluno");
        addRange(result, 292, 304, "Indicadores e relatórios", "inteligencia-integracoes", Capability.RELATORIO, "Direção", "Coordenação");
        addRange(result, 305, 321, "Permissões e administração", "rede-identidade", Capability.CONFIGURACAO, "Administrador", "Direção");
        addRange(result, 322, 326, "Portais e integrações", "inteligencia-integracoes", Capability.INTEGRACAO, "Família", "Professor");
        add(result, "Portais e integrações", "inteligencia-integracoes", Capability.INTEGRACAO,
                List.of("Professor", "Administrador"), 328);
        add(result, "Automação e IA", "inteligencia-integracoes", Capability.AUTOMACAO,
                List.of("Direção", "Administrador"), 334);
        return result;
    }

    private static void addRange(Map<String, FeatureSpec> target, int first, int last, String area,
            String context, Capability capability, String... stakeholders) {
        for (int number = first; number <= last; number++) {
            addOne(target, number, area, context, capability, List.of(stakeholders));
        }
    }

    private static void add(Map<String, FeatureSpec> target, String area, String context,
            Capability capability, List<String> stakeholders, int... numbers) {
        for (int number : numbers) addOne(target, number, area, context, capability, stakeholders);
    }

    private static void addOne(Map<String, FeatureSpec> target, int number, String area, String context,
            Capability capability, List<String> stakeholders) {
        String code = "ASU-%03d".formatted(number);
        String[] catalog = NAMES.getOrDefault(code, new String[] {area, "Operação " + code});
        target.put(code, new FeatureSpec(code, catalog[0], catalog[1], context, capability,
                "/api/v1/features/" + code, stakeholders,
                List.of("A operação persiste dados da unidade selecionada",
                        "A alteração fica disponível para consulta e auditoria")));
    }

    private static Map<String, String[]> loadNames() {
        Map<String, String[]> result = new LinkedHashMap<>();
        try (var stream = FeatureRegistry.class.getResourceAsStream("/features.csv")) {
            if (stream == null) throw new IllegalStateException("Catálogo features.csv não encontrado.");
            try (var reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                reader.lines().skip(1).filter(line -> !line.isBlank()).forEach(line -> {
                    String[] parts = line.split("\\|", 3);
                    if (parts.length != 3) throw new IllegalStateException("Linha inválida no catálogo: " + line);
                    result.put(parts[0], new String[] {parts[1], parts[2]});
                });
            }
        } catch (IOException error) {
            throw new IllegalStateException("Não foi possível carregar o catálogo ASU.", error);
        }
        return Map.copyOf(result);
    }
}
