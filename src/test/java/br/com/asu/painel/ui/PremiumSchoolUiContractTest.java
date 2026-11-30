package br.com.asu.painel.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class PremiumSchoolUiContractTest {
    @Test
    void providesAModernPrivateSchoolApplicationShell() throws IOException {
        String html = resource("/static/index.html");

        assertThat(html).contains("premium-shell app-shell");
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

        assertThat(css).contains("--bg: #f5f5f7");
        assertThat(css).contains("--accent: #0071e3");
        assertThat(css).contains("--success: #248a3d");
        assertThat(css).contains("--info: #0071e3");
        assertThat(css).contains("border-radius: var(--radius-lg)");
        assertThat(css).contains("backdrop-filter: blur");
        assertThat(css).doesNotContain("min-width: 1180px");
    }

    @Test
    void keepsOperationalTextAndControlsReadable() throws IOException {
        String css = resource("/static/style.css");

        assertThat(css).contains("font-size: 16px");
        assertThat(css).contains("min-height: 44px");
        assertThat(css).contains(":focus-visible");
    }

    private static String resource(String path) throws IOException {
        try (var stream = PremiumSchoolUiContractTest.class.getResourceAsStream(path)) {
            if (stream == null) throw new IOException("Recurso não encontrado: " + path);
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
