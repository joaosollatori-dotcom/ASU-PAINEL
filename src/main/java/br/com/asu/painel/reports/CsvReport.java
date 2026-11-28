package br.com.asu.painel.reports;

import java.nio.charset.StandardCharsets;
import java.time.ZonedDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.UUID;

/** Shared administrative report envelope. Every record has the same column count. */
public final class CsvReport {
    private CsvReport() {}

    public static byte[] create(String title, String unit, String user, String filters,
            List<String> headings, List<List<String>> rows) {
        ZonedDateTime now = ZonedDateTime.now(ZoneId.of("America/Sao_Paulo"));
        StringBuilder csv = new StringBuilder("\uFEFF");
        metadata(csv, headings.size(), "Sistema", "Painel ASU");
        metadata(csv, headings.size(), "Título do relatório", title);
        metadata(csv, headings.size(), "Identificador da emissão", UUID.randomUUID().toString());
        metadata(csv, headings.size(), "Data de emissão", now.format(DateTimeFormatter.ofPattern("dd/MM/yyyy")));
        metadata(csv, headings.size(), "Horário de emissão", now.format(DateTimeFormatter.ofPattern("HH:mm:ss XXX")));
        metadata(csv, headings.size(), "Fuso horário", now.getZone().getId());
        metadata(csv, headings.size(), "Unidade", unit);
        metadata(csv, headings.size(), "Usuário", user == null || user.isBlank() ? "Não identificado (sem sessão autenticada)" : user);
        metadata(csv, headings.size(), "Filtros / período", filters);
        metadata(csv, headings.size(), "Total de registros", Integer.toString(rows.size()));
        append(csv, headings);
        for (List<String> row : rows) {
            if (row.size() != headings.size()) throw new IllegalArgumentException("Quantidade de colunas inconsistente.");
            append(csv, row);
        }
        return csv.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static void metadata(StringBuilder csv, int width, String key, String value) {
        var fields = new java.util.ArrayList<String>(java.util.Collections.nCopies(width, ""));
        fields.set(0, key); fields.set(1, value); append(csv, fields);
    }

    private static void append(StringBuilder csv, List<String> fields) {
        csv.append(fields.stream().map(CsvReport::cell).collect(java.util.stream.Collectors.joining(";"))).append("\r\n");
    }

    public static String cell(String value) {
        String text = value == null ? "" : value;
        // Spreadsheet programs can evaluate formulas even inside quoted CSV cells.
        if (text.stripLeading().matches("(?s)^[=+@-].*") || text.startsWith("\t") || text.startsWith("\r") || text.startsWith("\n")) text = "'" + text;
        return "\"" + text.replace("\"", "\"\"") + "\"";
    }
}
