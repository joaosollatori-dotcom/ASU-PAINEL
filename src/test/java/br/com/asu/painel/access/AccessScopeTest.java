package br.com.asu.painel.access;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class AccessScopeTest {
    @Test
    void enforcesNetworkUnitClassAndOwnRecordScopes() {
        var network = new AccessScope.Grant(AccessScope.Scope.REDE, null, null, null);
        var unit = new AccessScope.Grant(AccessScope.Scope.UNIDADE, 1, null, null);
        var schoolClass = new AccessScope.Grant(AccessScope.Scope.TURMA, 1, 10, null);
        var own = new AccessScope.Grant(AccessScope.Scope.PROPRIO, 1, null, 99);

        assertThat(AccessScope.allows(network, 2, 20, 100)).isTrue();
        assertThat(AccessScope.allows(unit, 1, 20, 100)).isTrue();
        assertThat(AccessScope.allows(unit, 2, 20, 100)).isFalse();
        assertThat(AccessScope.allows(schoolClass, 1, 10, 100)).isTrue();
        assertThat(AccessScope.allows(schoolClass, 1, 11, 100)).isFalse();
        assertThat(AccessScope.allows(own, 1, 10, 99)).isTrue();
        assertThat(AccessScope.allows(own, 1, 10, 100)).isFalse();
    }
}
