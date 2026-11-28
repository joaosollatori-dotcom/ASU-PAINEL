package br.com.asu.painel.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class PremiumSchoolUiContractTest {
    @Test
    void providesAModernPrivateSchoolApplicationShell() throws IOException {
        String html = resource("/static/index.html");

        assertThat(html).contains("class=\"premium-shell\"");
        assertThat(html).contains("class=\"brand-lockup\"");
        assertThat(html).contains("class=\"topbar-actions\"");
        assertThat(html).contains("class=\"content-frame\"");
        assertThat(html).contains("class=\"sidebar-footer\"");
        assertThat(html).contains("id=\"unit-picker\"");
        assertThat(html).doesNotContain("application-menu", "window-controls", "status-bar");
    }

    @Test
    void usesSoberTailwindColorTokensAndPremiumSurfaces() throws IOException {
        String css = resource("/static/style.css");

        assertThat(css).contains("--slate-950: #020617");
        assertThat(css).contains("--slate-50: #f8fafc");
        assertThat(css).contains("--blue-600: #2563eb");
        assertThat(css).contains("--sky-500: #0ea5e9");
        assertThat(css).contains("border-radius: 16px");
        assertThat(css).contains("backdrop-filter: blur");
        assertThat(css).doesNotContain("min-width: 1180px");
    }

    @Test
    void keepsOperationalTextAndControlsReadable() throws IOException {
        String css = resource("/static/style.css");

        assertThat(css).contains("font-size: 1rem");
        assertThat(css).contains("min-height: 42px");
        assertThat(css).contains(":focus-visible");
    }

    private static String resource(String path) throws IOException {
        try (var stream = PremiumSchoolUiContractTest.class.getResourceAsStream(path)) {
            if (stream == null) throw new IOException("Recurso não encontrado: " + path);
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
