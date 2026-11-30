package br.com.asu.painel.meetings;

import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MeetingsService {
    private final JdbcClient jdbc;
    private final AcademicService academic;
    public MeetingsService(JdbcClient jdbc, AcademicService academic) { this.jdbc=jdbc; this.academic=academic; }
    public record Meeting(int id, LocalDate date, String topic, Integer subject, String subjectName) {}
    public record MeetingInput(@NotNull LocalDate date, @NotBlank String topic, Integer subject) {}
    public record Attendance(int enrollment, String studentName, String status, String notes) {}
    public record AttendanceInput(int enrollment, @NotBlank String status, String notes) {}
    public record AttendanceBatch(@NotNull List<@Valid AttendanceInput> entries) {}
    public List<Meeting> list(int unit, int schoolClass) {
        academic.schoolClass(unit, schoolClass);
        return jdbc.sql("""
                SELECT m.id,m.held_on date,m.topic,m.subject,coalesce(s.name,'') subjectName
                FROM meetings m LEFT JOIN subjects s ON s.id=m.subject
                WHERE m.unit=:unit AND m.class=:class ORDER BY m.held_on DESC,m.id DESC
                """).param("unit",unit).param("class",schoolClass).query(Meeting.class).list();
    }
    @Transactional
    public Meeting create(int unit, int schoolClass, MeetingInput input) {
        academic.schoolClass(unit, schoolClass);
        validateSubject(unit, schoolClass, input.subject());
        int id=jdbc.sql("INSERT INTO meetings(unit,class,held_on,topic,subject) VALUES (:unit,:class,:date,:topic,:subject) RETURNING id")
            .param("unit",unit).param("class",schoolClass).param("date",input.date()).param("topic",input.topic().trim())
            .param("subject",input.subject()).query(Integer.class).single();
        // Snapshot the eligible participants; future class changes do not rewrite this roster.
        jdbc.sql("INSERT INTO meeting_attendance(meeting,enrollment) SELECT :meeting,id FROM enrollments WHERE unit=:unit AND class=:class AND status='Ativa'")
            .param("meeting",id).param("unit",unit).param("class",schoolClass).update();
        return list(unit,schoolClass).stream().filter(item->item.id()==id).findFirst().orElseThrow();
    }
    @Transactional
    public Meeting update(int unit, int schoolClass, int meeting, MeetingInput input) {
        academic.schoolClass(unit, schoolClass);
        if (list(unit, schoolClass).stream().noneMatch(item -> item.id() == meeting)) {
            throw new NotFoundException("Encontro não encontrado nesta turma.");
        }
        validateSubject(unit, schoolClass, input.subject());
        jdbc.sql("UPDATE meetings SET held_on=:date,topic=:topic,subject=:subject WHERE id=:id AND unit=:unit AND class=:class")
                .param("date", input.date()).param("topic", input.topic().trim()).param("subject", input.subject())
                .param("id", meeting).param("unit", unit).param("class", schoolClass).update();
        return list(unit, schoolClass).stream().filter(item -> item.id() == meeting).findFirst().orElseThrow();
    }

    public List<Attendance> attendance(int unit,int schoolClass,int meeting) {
        if(list(unit,schoolClass).stream().noneMatch(item->item.id()==meeting))throw new NotFoundException("Encontro não encontrado nesta turma.");
        return jdbc.sql("SELECT a.enrollment,p.name studentName,a.status,a.notes FROM meeting_attendance a JOIN enrollments e ON e.id=a.enrollment JOIN people p ON p.id=e.student WHERE a.meeting=:meeting ORDER BY p.name")
            .param("meeting",meeting).query(Attendance.class).list();
    }
    @Transactional
    public List<Attendance> save(int unit,int schoolClass,int meeting,AttendanceBatch input) {
        List<Attendance> roster=attendance(unit,schoolClass,meeting);
        for(AttendanceInput entry:input.entries()) {
            if(roster.stream().noneMatch(item->item.enrollment()==entry.enrollment()))throw new BusinessException("Participante fora da lista deste encontro.");
            if(!List.of("Não registrada","Presente","Ausente","Ausência justificada").contains(entry.status()))throw new BusinessException("Presença inválida.");
            String notes=entry.notes()==null?"":entry.notes().trim();
            if("Ausência justificada".equals(entry.status())&&notes.isEmpty())throw new BusinessException("Informe a justificativa da ausência.");
            jdbc.sql("INSERT INTO meeting_attendance_history(meeting,enrollment,previous_status,previous_notes) SELECT meeting,enrollment,status,notes FROM meeting_attendance WHERE meeting=:meeting AND enrollment=:enrollment AND (status<>:status OR notes<>:notes)")
                .param("meeting",meeting).param("enrollment",entry.enrollment()).param("status",entry.status()).param("notes",notes).update();
            jdbc.sql("UPDATE meeting_attendance SET status=:status,notes=:notes,updated_at=now() WHERE meeting=:meeting AND enrollment=:enrollment")
                .param("meeting",meeting).param("enrollment",entry.enrollment()).param("status",entry.status()).param("notes",notes).update();
        }
        return attendance(unit,schoolClass,meeting);
    }
    private void validateSubject(int unit, int schoolClass, Integer subject) {
        if (subject == null) return;
        boolean valid = academic.subjects(unit, schoolClass).stream().anyMatch(item -> item.id() == subject);
        if (!valid) throw new BusinessException("Matéria não pertence à turma selecionada.");
    }
}
