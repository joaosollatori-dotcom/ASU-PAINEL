package br.com.asu.painel.enrollment;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class StudentServiceTest {
    @Test
    void validatesCpfChecksum() {
        assertTrue(StudentService.validCpf("52998224725"));
        assertFalse(StudentService.validCpf("11111111111"));
        assertFalse(StudentService.validCpf("52998224724"));
        assertFalse(StudentService.validCpf("123"));
    }
}
