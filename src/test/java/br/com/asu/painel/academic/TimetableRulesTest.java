package br.com.asu.painel.academic;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Test;

class TimetableRulesTest {
    @Test
    void findsTeacherClassAndRoomConflictsButAllowsAdjacentLessons() {
        var slots = List.of(
                new TimetableRules.Slot(1, "SEGUNDA", LocalTime.of(8, 0), LocalTime.of(8, 50), 10, 20, "A1"),
                new TimetableRules.Slot(2, "SEGUNDA", LocalTime.of(8, 30), LocalTime.of(9, 20), 11, 20, "A2"),
                new TimetableRules.Slot(3, "SEGUNDA", LocalTime.of(8, 10), LocalTime.of(8, 40), 10, 21, "A3"),
                new TimetableRules.Slot(4, "SEGUNDA", LocalTime.of(8, 15), LocalTime.of(8, 35), 12, 22, "A1"),
                new TimetableRules.Slot(5, "SEGUNDA", LocalTime.of(8, 50), LocalTime.of(9, 40), 10, 20, "A1"));

        var conflicts = TimetableRules.conflicts(slots);

        assertThat(conflicts).extracting(TimetableRules.Conflict::type)
                .contains("PROFESSOR", "TURMA", "SALA");
        assertThat(conflicts).noneMatch(conflict -> conflict.leftId() == 1 && conflict.rightId() == 5);
    }
}
