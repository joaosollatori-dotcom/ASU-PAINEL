package br.com.asu.painel.library;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/units/{unitId}/library")
public class LibraryController {
    private final LibraryService service;
    public LibraryController(LibraryService service) { this.service = service; }

    @GetMapping("/books") List<LibraryService.Book> books(@PathVariable int unitId,
            @RequestParam(defaultValue = "") String query) { return service.books(unitId, query); }
    @PostMapping("/books") @ResponseStatus(HttpStatus.CREATED)
    LibraryService.Book book(@PathVariable int unitId, @Valid @RequestBody LibraryService.BookInput input) {
        return service.createBook(unitId, input);
    }
    @PutMapping("/books/{id}") LibraryService.Book updateBook(@PathVariable int unitId, @PathVariable int id,
            @Valid @RequestBody LibraryService.BookInput input) { return service.updateBook(unitId, id, input); }
    @GetMapping("/copies") List<LibraryService.Copy> copies(@PathVariable int unitId) { return service.copies(unitId); }
    @PostMapping("/copies") @ResponseStatus(HttpStatus.CREATED)
    LibraryService.Copy copy(@PathVariable int unitId, @Valid @RequestBody LibraryService.CopyInput input) {
        return service.createCopy(unitId, input);
    }
    @PutMapping("/copies/{id}") LibraryService.Copy updateCopy(@PathVariable int unitId, @PathVariable int id,
            @Valid @RequestBody LibraryService.CopyInput input) { return service.updateCopy(unitId, id, input); }
    @GetMapping("/loans") List<LibraryService.Loan> loans(@PathVariable int unitId,
            @RequestParam(defaultValue = "false") boolean openOnly) { return service.loans(unitId, openOnly); }
    @PostMapping("/loans") @ResponseStatus(HttpStatus.CREATED)
    LibraryService.Loan loan(@PathVariable int unitId, @Valid @RequestBody LibraryService.LoanInput input) {
        return service.loan(unitId, input);
    }
    @PostMapping("/loans/{loanId}/return") LibraryService.Loan giveBack(@PathVariable int unitId,
            @PathVariable int loanId) { return service.giveBack(unitId, loanId); }
}
