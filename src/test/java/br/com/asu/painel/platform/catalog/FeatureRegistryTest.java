package br.com.asu.painel.platform.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashSet;
import java.util.Set;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class FeatureRegistryTest {
    @Test
    void coversEverySelectedAsuCapabilityExactlyOnce() {
        Set<String> expected = selectedCodes();
        var features = FeatureRegistry.all();

        assertThat(features).hasSize(264);
        assertThat(features).extracting(FeatureSpec::code)
                .doesNotHaveDuplicates()
                .containsExactlyInAnyOrderElementsOf(expected);
    }

    @Test
    void everyCapabilityHasDomainOwnershipAndExecutableContract() {
        assertThat(FeatureRegistry.all()).allSatisfy(feature -> {
            assertThat(feature.area()).isNotBlank();
            assertThat(feature.name()).isNotBlank();
            assertThat(feature.boundedContext()).isNotBlank();
            assertThat(feature.capability()).isNotNull();
            assertThat(feature.apiPath()).startsWith("/api/v1/");
            assertThat(feature.stakeholders()).isNotEmpty();
            assertThat(feature.acceptanceCriteria()).isNotEmpty();
        });
    }

    @Test
    void unknownCodeIsNotSilentlyAccepted() {
        assertThat(FeatureRegistry.find("ASU-999")).isEmpty();
    }

    private static Set<String> selectedCodes() {
        Set<String> result = new LinkedHashSet<>();
        addRange(result, 1, 108);
        addRange(result, 111, 137);
        add(result, 139, 140, 141, 143, 144, 170, 171, 190, 191, 192, 194, 196, 198, 199);
        addRange(result, 201, 204);
        addRange(result, 206, 236);
        add(result, 239, 245, 248, 251);
        addRange(result, 253, 326);
        add(result, 328, 334);
        return result;
    }

    private static void addRange(Set<String> target, int first, int last) {
        IntStream.rangeClosed(first, last).forEach(number -> target.add(code(number)));
    }

    private static void add(Set<String> target, int... values) {
        for (int value : values) target.add(code(value));
    }

    private static String code(int number) {
        return "ASU-%03d".formatted(number);
    }
}
