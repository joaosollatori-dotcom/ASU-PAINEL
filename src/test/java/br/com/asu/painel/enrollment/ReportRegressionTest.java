package br.com.asu.painel.enrollment;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.grades.GradesService;
import br.com.asu.painel.network.NetworkService;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import java.time.LocalDate;
import java.util.Optional;

class ReportRegressionTest {
    private AcademicService.SchoolClass schoolClass(String mode) {
        return new AcademicService.SchoolClass(20,1,10,"2026","Grupo","Atividade","","","Tarde",10,1,9,mode);
    }
    @Test void enrollmentEditPreservesOmittedNotesAndLegacyFinancialValue() {
        JdbcClient jdbc=mock(JdbcClient.class);
        JdbcClient.StatementSpec sql=mock(JdbcClient.StatementSpec.class,RETURNS_SELF);
        when(jdbc.sql(anyString())).thenReturn(sql);
        AcademicService academic=mock(AcademicService.class);
        when(academic.schoolClass(1,20)).thenReturn(schoolClass("Notas"));
        EnrollmentService service=spy(new EnrollmentService(jdbc,mock(NetworkService.class),academic));
        var current=new EnrollmentService.Enrollment(30,1,2,"Pessoa",20,"Grupo",10,"2026","Presencial","Ativa",null,null,"Manter esta observação","Isento","Pendente",LocalDate.now(),null);
        doReturn(current).when(service).require(1,30);
        service.update(1,30,new EnrollmentService.EnrollmentUpdateInput(20,"Presencial","Ativa",null,null,"Completo"));
        verify(sql).param("notes","Manter esta observação");verify(sql).param("financial","Isento");
    }
    @Test void documentEditPreservesOmittedEnrollmentAndNotes() {
        JdbcClient jdbc=mock(JdbcClient.class);
        JdbcClient.StatementSpec sql=mock(JdbcClient.StatementSpec.class,RETURNS_SELF);
        when(jdbc.sql(anyString())).thenReturn(sql);
        @SuppressWarnings("unchecked") JdbcClient.MappedQuerySpec<StudentOperationsService.Document> result=mock(JdbcClient.MappedQuerySpec.class);
        when(sql.query(StudentOperationsService.Document.class)).thenReturn(result);
        var document=new StudentOperationsService.Document(40,1,2,30,"ID","Documento","arquivo.pdf","application/pdf",100,1,"Entregue",LocalDate.now(),null,"Observação preservada",null,null);
        when(result.optional()).thenReturn(Optional.of(document));
        var service=new StudentOperationsService(jdbc,mock(StudentService.class),mock(br.com.asu.painel.stock.StockService.class));
        service.updateDocument(1,2,40,new StudentOperationsService.DocumentInput("ID","Nome atualizado","Validado",null,null,null));
        verify(sql).param("enrollment",30);verify(sql).param("notes","Observação preservada");
    }
    @Test void invalidPeriodAndNonNumericActivityNeverReachDiaryQuery() {
        JdbcClient jdbc=mock(JdbcClient.class);AcademicService academic=mock(AcademicService.class);
        when(academic.schoolClass(1,20)).thenReturn(schoolClass("Notas"));
        when(academic.year(1,10)).thenReturn(new AcademicService.AcademicYear(10,1,"2026",4,6,75));
        var service=new GradesService(jdbc,academic);
        assertThrows(BusinessException.class,()->service.diary(1,20,50,5));
        when(academic.schoolClass(1,20)).thenReturn(schoolClass("Frequência"));
        assertThrows(BusinessException.class,()->service.diary(1,20,50,1));
        assertTrue(service.results(1,20).isEmpty());verifyNoInteractions(jdbc);
    }
}
