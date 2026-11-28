package br.com.asu.painel.concurrency;

import br.com.asu.painel.academic.AcademicService;
import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.enrollment.EnrollmentService;
import br.com.asu.painel.enrollment.EnrollmentOperationsService;
import br.com.asu.painel.enrollment.StudentService;
import br.com.asu.painel.grades.GradesService;
import br.com.asu.painel.network.NetworkService;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

/** Real PostgreSQL tests. Each test owns and drops an isolated synthetic schema. */
@EnabledIfEnvironmentVariable(named="ASU_TEST_JDBC_URL", matches="jdbc:postgresql:.*")
class AcademicConcurrencyTest {
    private DriverManagerDataSource admin;
    private JdbcClient jdbc;
    private TransactionTemplate tx;
    private AcademicService academic;
    private EnrollmentService enrollments;
    private GradesService grades;
    private String schema;

    @BeforeEach void setUp() {
        String url=System.getenv("ASU_TEST_JDBC_URL");
        String user=System.getenv().getOrDefault("ASU_TEST_DB_USER","postgres");
        String password=System.getenv().getOrDefault("ASU_TEST_DB_PASSWORD","");
        admin=new DriverManagerDataSource(url,user,password);
        schema="academic_test_"+UUID.randomUUID().toString().replace("-","");
        JdbcClient.create(admin).sql("CREATE SCHEMA "+schema).update();
        var ds=new DriverManagerDataSource(url+(url.contains("?")?"&":"?")+"currentSchema="+schema,user,password);
        jdbc=JdbcClient.create(ds);tx=new TransactionTemplate(new DataSourceTransactionManager(ds));
        academic=new AcademicService(jdbc,mock(NetworkService.class));
        enrollments=new EnrollmentService(jdbc,mock(NetworkService.class),academic);
        grades=new GradesService(jdbc,academic);
        jdbc.sql("CREATE TABLE years(id int primary key,unit int,name text,periods int,min_grade double precision,min_attendance double precision)").update();
        jdbc.sql("CREATE TABLE classes(id int primary key,unit int,year int,name text,course text,stage text,grade text,shift text,capacity int,evaluation_mode text)").update();
        jdbc.sql("CREATE TABLE people(id int primary key,unit int,name text,category text)").update();
        jdbc.sql("CREATE TABLE person_roles(person int,role text)").update();
        jdbc.sql("CREATE TABLE enrollments(id int generated always as identity primary key,unit int,student int,class int,year int,origin text,status text,previous int,application bigint,notes text default '',financial_status text default 'Não informado',document_status text default 'Pendente',enrolled_on date default current_date,updated_at timestamptz default now())").update();
        jdbc.sql("CREATE UNIQUE INDEX active_student ON enrollments(student,year) WHERE status='Ativa'").update();
        jdbc.sql("CREATE TABLE enrollment_events(unit int,enrollment int,student int,event_type text,description text)").update();
        jdbc.sql("CREATE TABLE subjects(id int primary key,unit int,class int,name text,teacher int)").update();
        jdbc.sql("CREATE TABLE marks(enrollment int,subject int,period int,grade double precision,lessons int,absences int,primary key(enrollment,subject,period))").update();
        jdbc.sql("CREATE TABLE closures(class int,period int,primary key(class,period))").update();
        jdbc.sql("INSERT INTO years VALUES(10,1,'2026',4,6,75)").update();
        jdbc.sql("INSERT INTO classes VALUES(20,1,10,'Grupo','Atividade','','','Tarde',8,'Notas')").update();
        jdbc.sql("INSERT INTO people SELECT n,1,'Pessoa '||n,'Aluno' FROM generate_series(1,80) n").update();
    }
    @AfterEach void tearDown() {
        if(admin!=null&&schema!=null) JdbcClient.create(admin).sql("DROP SCHEMA "+schema+" CASCADE").update();
    }

    @Test void simultaneousEnrollmentsCannotOverbookTheLastSeats() throws Exception {
        List<Boolean> results=race(40,person -> {
            try {
                tx.executeWithoutResult(status -> enrollments.create(1,new EnrollmentService.EnrollmentInput(person,20,"Teste")));
                return true;
            } catch(BusinessException expected) { return false; }
        });
        assertEquals(8,results.stream().filter(Boolean::booleanValue).count());
        assertEquals(8,jdbc.sql("SELECT count(*) FROM enrollments WHERE status='Ativa'").query(Long.class).single());
    }

    @Test void competingReactivationsRespectCapacity() throws Exception {
        jdbc.sql("UPDATE classes SET capacity=1").update();
        jdbc.sql("INSERT INTO enrollments(unit,student,class,year,origin,status) VALUES(1,1,20,10,'Teste','Cancelada'),(1,2,20,10,'Teste','Cancelada')").update();
        List<Boolean> results=race(2,id -> {
            try {tx.executeWithoutResult(status -> enrollments.setStatus(1,id,"Ativa"));return true;}
            catch(BusinessException expected){return false;}
        });
        assertEquals(1,results.stream().filter(Boolean::booleanValue).count());
    }

    @Test void diaryWaitingOnPeriodClosureCannotWriteAfterClosure() throws Exception {
        jdbc.sql("INSERT INTO enrollments(unit,student,class,year,origin,status) VALUES(1,1,20,10,'Teste','Ativa')").update();
        jdbc.sql("INSERT INTO subjects VALUES(50,1,20,'Matemática',NULL)").update();
        jdbc.sql("INSERT INTO marks VALUES(1,50,1,7,10,0)").update();
        CountDownLatch closed=new CountDownLatch(1),release=new CountDownLatch(1),started=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            Future<?> closure=pool.submit(() -> tx.executeWithoutResult(status -> {
                grades.closePeriod(1,20,1);closed.countDown();await(release);
            }));
            assertTrue(closed.await(10,TimeUnit.SECONDS));
            Future<?> saving=pool.submit(() -> {
                started.countDown();
                assertThrows(BusinessException.class,() -> tx.executeWithoutResult(status ->
                        grades.saveDiary(1,20,new GradesService.DiaryInput(50,1,List.of(new GradesService.MarkInput(1,9,10,0))))));
            });
            assertTrue(started.await(10,TimeUnit.SECONDS));release.countDown();
            closure.get(20,TimeUnit.SECONDS);saving.get(20,TimeUnit.SECONDS);
        } finally {release.countDown();}
        assertEquals(7,jdbc.sql("SELECT grade FROM marks").query(Double.class).single());
    }

    @Test void simultaneousInvitationAcceptancesCreateOnlyOneReenrollment() throws Exception {
        jdbc.sql("ALTER TABLE enrollment_events ADD COLUMN application bigint").update();
        jdbc.sql("ALTER TABLE people ADD COLUMN email text, ADD COLUMN phone text").update();
        jdbc.sql("CREATE TABLE enrollment_settings(unit int,year int,portal_enabled boolean,reenrollment_enabled boolean,financial_stage_required boolean,documents_required_before_approval boolean,instructions text,terms text,updated_at timestamptz)").update();
        jdbc.sql("CREATE TABLE reenrollment_invitations(id bigint,unit int,enrollment int,guardian int,token uuid,channel text,destination_class int,status text,expires_at timestamptz,sent_at timestamptz,accepted_at timestamptz,created_at timestamptz default now())").update();
        jdbc.sql("INSERT INTO years VALUES(11,1,'2027',4,6,75)").update();
        jdbc.sql("INSERT INTO classes VALUES(21,1,11,'Grupo futuro','Atividade','','','Tarde',8,'Notas')").update();
        jdbc.sql("INSERT INTO enrollment_settings VALUES(1,11,true,true,false,false,'','',now())").update();
        jdbc.sql("INSERT INTO enrollments(unit,student,class,year,origin,status) VALUES(1,1,20,10,'Teste','Ativa')").update();
        UUID token=UUID.randomUUID();
        jdbc.sql("INSERT INTO reenrollment_invitations(id,unit,enrollment,token,channel,destination_class,status,expires_at) VALUES(1,1,1,:token,'Link',21,'Criado',now()+interval '1 day')").param("token",token).update();
        var operations=new EnrollmentOperationsService(jdbc,academic,mock(StudentService.class),enrollments,new tools.jackson.databind.ObjectMapper());
        List<Boolean> results=race(20,id -> {
            try {tx.executeWithoutResult(status -> operations.acceptInvitation(token,new EnrollmentOperationsService.AcceptInvitationInput(null)));return true;}
            catch(BusinessException expected){return false;}
        });
        assertEquals(1,results.stream().filter(Boolean::booleanValue).count());
        assertEquals(1,jdbc.sql("SELECT count(*) FROM enrollments WHERE previous=1").query(Long.class).single());
        assertEquals("Aceito",jdbc.sql("SELECT status FROM reenrollment_invitations").query(String.class).single());
    }

    private static List<Boolean> race(int count,java.util.function.IntFunction<Boolean> action) throws Exception {
        CountDownLatch start=new CountDownLatch(1);List<Future<Boolean>> futures=new ArrayList<>();
        try(var pool=Executors.newFixedThreadPool(count)) {
            for(int n=1;n<=count;n++){int id=n;futures.add(pool.submit(() -> {await(start);return action.apply(id);}));}
            start.countDown();List<Boolean> results=new ArrayList<>();
            for(var future:futures)results.add(future.get(45,TimeUnit.SECONDS));
            return results;
        }
    }
    private static void await(CountDownLatch latch) {
        try {if(!latch.await(20,TimeUnit.SECONDS))throw new AssertionError("Barrier timed out");}
        catch(InterruptedException error){Thread.currentThread().interrupt();throw new AssertionError(error);}
    }
}
