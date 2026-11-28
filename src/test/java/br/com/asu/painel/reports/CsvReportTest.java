package br.com.asu.painel.reports;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class CsvReportTest {
    @Test void emitsAdministrativeEnvelopeAndRoundTripsUnicodeSeparatorsQuotesAndNewlines() {
        String value="José; \"aluno\"\nsegunda linha";
        String csv=new String(CsvReport.create("Matrículas", "Mutuns · cód. 1", null,
                "Situação: Ativa; Período: 2026", List.of("Nome","Código"), List.of(List.of(value,"42"))), StandardCharsets.UTF_8);
        assertTrue(csv.startsWith("\uFEFF"));
        List<List<String>> rows=parse(csv.substring(1));
        assertTrue(rows.stream().allMatch(row->row.size()==2));
        for(String key:List.of("Título do relatório","Data de emissão","Horário de emissão","Fuso horário","Unidade","Usuário","Filtros / período","Total de registros","Identificador da emissão"))
            assertTrue(rows.stream().anyMatch(row->row.get(0).equals(key)),key);
        assertTrue(rows.contains(List.of("Usuário","Não identificado (sem sessão autenticada)")));
        assertTrue(rows.contains(List.of("Total de registros","1")));
        assertEquals(List.of(value,"42"), rows.getLast());
    }
    @Test void guardsFormulaValuesAndHandlesAnEmptyReport() {
        for(String value:List.of("=1+1"," +SUM(A1:A2)","@SUM(A1)","-1+2","\t=1","\n=1"))
            assertTrue(CsvReport.cell(value).startsWith("\"'"),value);
        assertEquals("\"João\"",CsvReport.cell("João"));
        String csv=new String(CsvReport.create("Vazio","Unidade","joao","Todos", List.of("ID","Nome"),List.of()),StandardCharsets.UTF_8);
        assertTrue(csv.contains("\"Total de registros\";\"0\""));
        assertTrue(csv.contains("\"Usuário\";\"joao\""));
        assertTrue(csv.endsWith("\"ID\";\"Nome\"\r\n"));
    }
    private List<List<String>> parse(String text) {
        var rows=new ArrayList<List<String>>();var row=new ArrayList<String>();var cell=new StringBuilder();boolean quoted=false;
        for(int i=0;i<text.length();i++) {
            char c=text.charAt(i);
            if(c=='"') { if(quoted&&i+1<text.length()&&text.charAt(i+1)=='"'){cell.append('"');i++;}else quoted=!quoted; }
            else if(c==';'&&!quoted){row.add(cell.toString());cell.setLength(0);}
            else if(c=='\r'&&!quoted&&i+1<text.length()&&text.charAt(i+1)=='\n'){row.add(cell.toString());cell.setLength(0);rows.add(row);row=new ArrayList<>();i++;}
            else cell.append(c);
        }
        assertFalse(quoted);assertTrue(row.isEmpty());return rows;
    }
}
