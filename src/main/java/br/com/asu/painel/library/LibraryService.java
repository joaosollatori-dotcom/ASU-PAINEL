package br.com.asu.painel.library;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.FutureOrPresent;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LibraryService {
    private final JdbcClient jdbc;
    private final NetworkService network;
    public LibraryService(JdbcClient jdbc, NetworkService network) { this.jdbc = jdbc; this.network = network; }

    public record Book(int id, int unit, String name, String author, String publisher, String media,
                       String language, String collection, String subject, String digitalUrl, String videoUrl) {}
    public record BookInput(@NotBlank String name, @NotBlank String author, String publisher, String media,
                            String language, String collection, String subject, String digitalUrl, String videoUrl) {}
    public record Copy(int id, int unit, int book, String bookName, String name, boolean available) {}
    public record CopyInput(@NotNull Integer book, @NotBlank String name) {}
    public record Loan(int id, int unit, int copy, String copyName, String bookName, int student,
                       String studentName, LocalDate dueOn, OffsetDateTime loanedAt, OffsetDateTime returnedAt, boolean overdue) {}
    public record LoanInput(@NotNull Integer copy, @NotNull Integer student, @FutureOrPresent LocalDate dueOn) {}

    public List<Book> books(int unit, String query) {
        network.requireUnit(unit);
        String term = "%" + clean(query).toLowerCase() + "%";
        return jdbc.sql("""
                SELECT id,unit,name,author,publisher,media,language,collection,subject,
                       digital_url digitalUrl,video_url videoUrl FROM books
                WHERE unit=:unit AND (:term='%%' OR lower(name) LIKE :term OR lower(author) LIKE :term OR lower(subject) LIKE :term)
                ORDER BY name
                """).param("unit", unit).param("term", term).query(Book.class).list();
    }

    @Transactional
    public Book createBook(int unit, BookInput input) {
        network.requireUnit(unit);
        int id = jdbc.sql("""
                INSERT INTO books(unit,name,author,publisher,media,language,collection,subject,digital_url,video_url)
                VALUES (:unit,:name,:author,:publisher,:media,:language,:collection,:subject,:digital,:video) RETURNING id
                """).param("unit", unit).param("name", input.name().trim()).param("author", input.author().trim())
                .param("publisher", clean(input.publisher())).param("media", clean(input.media()))
                .param("language", clean(input.language())).param("collection", clean(input.collection()))
                .param("subject", clean(input.subject())).param("digital", clean(input.digitalUrl()))
                .param("video", clean(input.videoUrl())).query(Integer.class).single();
        return books(unit, "").stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public Book updateBook(int unit, int id, BookInput input) {
        network.requireUnit(unit);
        int changed = jdbc.sql("""
                UPDATE books SET name=:name,author=:author,publisher=:publisher,media=:media,
                  language=:language,collection=:collection,subject=:subject,digital_url=:digital,video_url=:video
                WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).param("name", input.name().trim())
                .param("author", input.author().trim()).param("publisher", clean(input.publisher()))
                .param("media", clean(input.media())).param("language", clean(input.language()))
                .param("collection", clean(input.collection())).param("subject", clean(input.subject()))
                .param("digital", clean(input.digitalUrl())).param("video", clean(input.videoUrl())).update();
        if (changed == 0) throw new NotFoundException("Obra não encontrada nesta unidade.");
        return books(unit, "").stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public List<Copy> copies(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT c.id,c.unit,c.book,b.name bookName,c.name,
                       NOT EXISTS(SELECT 1 FROM book_loans l WHERE l.copy=c.id AND l.returned_at IS NULL) available
                FROM book_copies c JOIN books b ON b.id=c.book AND b.unit=c.unit
                WHERE c.unit=:unit ORDER BY b.name,c.name
                """).param("unit", unit).query(Copy.class).list();
    }

    @Transactional
    public Copy createCopy(int unit, CopyInput input) {
        boolean valid = books(unit, "").stream().anyMatch(item -> item.id() == input.book());
        if (!valid) throw new BusinessException("Obra inválida para esta unidade.");
        int id = jdbc.sql("INSERT INTO book_copies(unit,book,name) VALUES (:unit,:book,:name) RETURNING id")
                .param("unit", unit).param("book", input.book()).param("name", input.name().trim()).query(Integer.class).single();
        return copies(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public Copy updateCopy(int unit, int id, CopyInput input) {
        boolean valid = books(unit, "").stream().anyMatch(item -> item.id() == input.book());
        if (!valid) throw new BusinessException("Obra inválida para esta unidade.");
        int changed = jdbc.sql("""
                UPDATE book_copies SET book=:book,name=:name WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).param("book", input.book())
                .param("name", input.name().trim()).update();
        if (changed == 0) throw new NotFoundException("Exemplar não encontrado nesta unidade.");
        return copies(unit).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public List<Loan> loans(int unit, boolean openOnly) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT l.id,l.unit,l.copy,c.name copyName,b.name bookName,l.student,p.name studentName,
                       l.due_on dueOn,l.loaned_at loanedAt,l.returned_at returnedAt,
                       (l.returned_at IS NULL AND l.due_on<current_date) overdue
                FROM book_loans l JOIN book_copies c ON c.id=l.copy AND c.unit=l.unit
                JOIN books b ON b.id=c.book JOIN people p ON p.id=l.student
                WHERE l.unit=:unit AND (:openOnly=false OR l.returned_at IS NULL)
                ORDER BY l.loaned_at DESC
                """).param("unit", unit).param("openOnly", openOnly).query(Loan.class).list();
    }

    @Transactional
    public Loan loan(int unit, LoanInput input) {
        Copy copy = copies(unit).stream().filter(item -> item.id() == input.copy()).findFirst()
                .orElseThrow(() -> new NotFoundException("Exemplar não encontrado."));
        if (!copy.available()) throw new BusinessException("Exemplar já está emprestado.");
        boolean student = jdbc.sql("SELECT EXISTS(SELECT 1 FROM people WHERE id=:id AND unit=:unit AND (category='Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=people.id AND pr.role='Aluno')))")
                .param("id", input.student()).param("unit", unit).query(Boolean.class).single();
        if (!student) throw new BusinessException("Aluno inválido para esta unidade.");
        int id = jdbc.sql("INSERT INTO book_loans(unit,copy,student,due_on) VALUES (:unit,:copy,:student,:due) RETURNING id")
                .param("unit", unit).param("copy", input.copy()).param("student", input.student())
                .param("due", input.dueOn()).query(Integer.class).single();
        return loans(unit, false).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    @Transactional
    public Loan giveBack(int unit, int loanId) {
        int changed = jdbc.sql("UPDATE book_loans SET returned_at=now() WHERE id=:id AND unit=:unit AND returned_at IS NULL")
                .param("id", loanId).param("unit", unit).update();
        if (changed == 0) throw new NotFoundException("Empréstimo aberto não encontrado.");
        return loans(unit, false).stream().filter(item -> item.id() == loanId).findFirst().orElseThrow();
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
