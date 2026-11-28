package br.com.asu.painel.concurrency;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.library.LibraryService;
import br.com.asu.painel.network.NetworkService;
import br.com.asu.painel.stock.StockService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Real PostgreSQL sessions; intentionally opt-in and restricted to a loopback test server. */
@EnabledIfEnvironmentVariable(named="ASU_TEST_DATABASE_URL", matches="jdbc:postgresql://(localhost|127\\.0\\.0\\.1):.*")
class StockLibraryConcurrencyTest {
    private JdbcClient jdbc;
    private TransactionTemplate transaction;
    private StockService stock;
    private LibraryService library;
    private String schema;

    @BeforeEach void setup() {
        schema = "race_" + UUID.randomUUID().toString().replace("-", "");
        var base = new DriverManagerDataSource(System.getenv("ASU_TEST_DATABASE_URL"),
                System.getenv().getOrDefault("ASU_TEST_DATABASE_USER", "postgres"),
                System.getenv().getOrDefault("ASU_TEST_DATABASE_PASSWORD", "postgres"));
        JdbcClient.create(base).sql("CREATE SCHEMA " + schema).update();
        var source = new DriverManagerDataSource(base.getUrl() + (base.getUrl().contains("?") ? "&" : "?") + "currentSchema=" + schema,
                base.getUsername(), base.getPassword());
        jdbc = JdbcClient.create(source);
        transaction = new TransactionTemplate(new JdbcTransactionManager(source));
        var network = mock(NetworkService.class);
        stock = new StockService(jdbc, network);
        library = new LibraryService(jdbc, network);
        jdbc.sql("""
                CREATE TABLE stock_items(id integer PRIMARY KEY,unit integer,name text,code text,measure text);
                CREATE TABLE stock_movements(id serial PRIMARY KEY,unit integer,item integer,delta numeric(15,3),note text,
                    purpose text,recipient_type text,person integer,recipient_reference text,created_at timestamptz DEFAULT now());
                CREATE INDEX stock_movement_item ON stock_movements(unit,item);
                CREATE TABLE books(id integer PRIMARY KEY,unit integer,name text);
                CREATE TABLE book_copies(id integer PRIMARY KEY,unit integer,book integer,name text);
                CREATE TABLE people(id integer PRIMARY KEY,unit integer,name text,category text);
                CREATE TABLE person_roles(person integer,role text);
                CREATE TABLE book_loans(id serial PRIMARY KEY,unit integer,copy integer,student integer,due_on date,
                    loaned_at timestamptz DEFAULT now(),returned_at timestamptz);
                CREATE UNIQUE INDEX one_open_loan ON book_loans(copy) WHERE returned_at IS NULL;
                INSERT INTO stock_items VALUES(1,1,'Arroz','AR','kg');
                INSERT INTO books VALUES(1,1,'Obra');
                INSERT INTO book_copies VALUES(1,1,1,'Exemplar');
                INSERT INTO people VALUES(1,1,'Participante','Aluno');
                """).update();
    }

    @AfterEach void cleanup() {
        if (jdbc != null) jdbc.sql("DROP SCHEMA " + schema + " CASCADE").update();
    }

    private boolean move(String direction, String quantity) {
        try {
            transaction.executeWithoutResult(status -> stock.move(1, new StockService.MovementInput(1, direction,
                    new BigDecimal(quantity), "Teste concorrente", "Movimento", null, null, null)));
            return true;
        } catch (BusinessException expected) { return false; }
    }

    private List<Boolean> race(int count, Callable<Boolean> operation) throws Exception {
        try (var pool = Executors.newFixedThreadPool(count)) {
            var ready = new CountDownLatch(count);
            var start = new CountDownLatch(1);
            var results = new ArrayList<java.util.concurrent.Future<Boolean>>();
            for (int i = 0; i < count; i++) results.add(pool.submit(() -> {
                ready.countDown();
                if (!start.await(15, TimeUnit.SECONDS)) throw new AssertionError("Start barrier timed out");
                return operation.call();
            }));
            assertTrue(ready.await(15, TimeUnit.SECONDS));
            start.countDown();
            var values = new ArrayList<Boolean>();
            for (var result : results) values.add(result.get(60, TimeUnit.SECONDS));
            return values;
        }
    }

    @Test void concurrentWithdrawalsNeverOverspend() throws Exception {
        assertTrue(move("Entrada", "10.000"));
        var results = race(40, () -> move("Saída", "1.000"));
        assertEquals(10, results.stream().filter(Boolean::booleanValue).count());
        assertEquals(0, jdbc.sql("SELECT sum(delta) FROM stock_movements").query(BigDecimal.class).single().signum());
        assertEquals(11, jdbc.sql("SELECT count(*) FROM stock_movements").query(Integer.class).single());
    }

    @Test void concurrentFractionalEntriesPreserveEveryMovement() throws Exception {
        assertEquals(40, race(40, () -> move("Entrada", "0.125")).stream().filter(Boolean::booleanValue).count());
        assertEquals(0, new BigDecimal("5.000").compareTo(jdbc.sql("SELECT sum(delta) FROM stock_movements").query(BigDecimal.class).single()));
    }

    @Test void entriesAndWithdrawalsCanCommitTogetherWithoutLosingBalance() throws Exception {
        assertTrue(move("Entrada", "20.000"));
        var sequence = new java.util.concurrent.atomic.AtomicInteger();
        var results = race(40, () -> move(sequence.getAndIncrement() % 2 == 0 ? "Entrada" : "Saída", "0.125"));
        assertEquals(40, results.stream().filter(Boolean::booleanValue).count());
        assertEquals(0, new BigDecimal("20.000").compareTo(jdbc.sql("SELECT sum(delta) FROM stock_movements").query(BigDecimal.class).single()));
        assertEquals(41, jdbc.sql("SELECT count(*) FROM stock_movements").query(Integer.class).single());
    }

    @Test void onlyOneBorrowerWinsAndOnlyOneReturnSucceeds() throws Exception {
        var loans = race(40, () -> {
            try {
                transaction.executeWithoutResult(status -> library.loan(1, new LibraryService.LoanInput(1,1,LocalDate.now().plusDays(7))));
                return true;
            } catch (BusinessException expected) { return false; }
        });
        assertEquals(1, loans.stream().filter(Boolean::booleanValue).count());
        int id = jdbc.sql("SELECT id FROM book_loans WHERE returned_at IS NULL").query(Integer.class).single();
        var returns = race(40, () -> {
            try {
                transaction.executeWithoutResult(status -> library.giveBack(1, id));
                return true;
            } catch (NotFoundException expected) { return false; }
        });
        assertEquals(1, returns.stream().filter(Boolean::booleanValue).count());
        assertEquals(0, jdbc.sql("SELECT count(*) FROM book_loans WHERE returned_at IS NULL").query(Integer.class).single());
        transaction.executeWithoutResult(status -> library.loan(1, new LibraryService.LoanInput(1,1,LocalDate.now().plusDays(7))));
        assertEquals(1, jdbc.sql("SELECT count(*) FROM book_loans WHERE returned_at IS NULL").query(Integer.class).single());
    }
}
