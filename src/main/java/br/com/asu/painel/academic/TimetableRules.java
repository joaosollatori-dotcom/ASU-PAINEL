package br.com.asu.painel.academic;

import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

public final class TimetableRules {
    private TimetableRules() {}

    public record Slot(long id, String day, LocalTime startsAt, LocalTime endsAt,
            int schoolClass, int teacher, String room) {}
    public record Conflict(String type, long leftId, long rightId) {}

    public static List<Conflict> conflicts(List<Slot> slots) {
        List<Conflict> result = new ArrayList<>();
        for (int left = 0; left < slots.size(); left++) {
            for (int right = left + 1; right < slots.size(); right++) {
                Slot a = slots.get(left), b = slots.get(right);
                if (!a.day().equals(b.day()) || !overlaps(a, b)) continue;
                if (a.teacher() == b.teacher()) result.add(new Conflict("PROFESSOR", a.id(), b.id()));
                if (a.schoolClass() == b.schoolClass()) result.add(new Conflict("TURMA", a.id(), b.id()));
                if (!a.room().isBlank() && a.room().equalsIgnoreCase(b.room()))
                    result.add(new Conflict("SALA", a.id(), b.id()));
            }
        }
        return result;
    }

    private static boolean overlaps(Slot left, Slot right) {
        return left.startsAt().isBefore(right.endsAt()) && right.startsAt().isBefore(left.endsAt());
    }
}
