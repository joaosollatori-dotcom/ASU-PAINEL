package br.com.asu.painel.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class LegacyDesktopUiContractTest {
    @Test
    void providesACompleteEnterpriseDesktopShell() throws IOException {
        String html = resource("/static/index.html");

        assertThat(html).contains("class=\"application-titlebar\"");
        assertThat(html).contains("class=\"application-menu\"");
        assertThat(html).contains("class=\"quick-toolbar\"");
        assertThat(html).contains("class=\"workspace-window\"");
        assertThat(html).contains("class=\"status-bar\"");
        assertThat(html).contains("id=\"unit-picker\"");
    }

    @Test
    void usesDenseSquareDesktopControlsInsteadOfConsumerCards() throws IOException {
        String css = resource("/static/style.css");

        assertThat(css).contains("--desktop-border:");
        assertThat(css).contains("min-width: 1180px");
        assertThat(css).contains(".application-menu");
        assertThat(css).contains(".quick-toolbar");
        assertThat(css).contains(".status-bar");
        assertThat(css).contains("border-radius: 2px");
    }

    private static String resource(String path) throws IOException {
        try (var stream = LegacyDesktopUiContractTest.class.getResourceAsStream(path)) {
            if (stream == null) throw new IOException("Recurso não encontrado: " + path);
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
