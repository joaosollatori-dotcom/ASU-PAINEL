SET search_path TO asu, public;

DO $$
DECLARE
    v_books text[][] := ARRAY[
        ARRAY['O Pequeno Príncipe', 'Antoine de Saint-Exupéry', 'Agir', 'Livro', 'Português', 'Literatura infantojuvenil'],
        ARRAY['A Menina que Roubava Livros', 'Markus Zusak', 'Intrínseca', 'Livro', 'Português', 'Romance'],
        ARRAY['Vidas Secas', 'Graciliano Ramos', 'Record', 'Livro', 'Português', 'Literatura brasileira'],
        ARRAY['O Menino Maluquinho', 'Ziraldo', 'Melhoramentos', 'Livro', 'Português', 'Literatura infantil'],
        ARRAY['Turma da Mônica: Coleção Especial', 'Mauricio de Sousa', 'Panini', 'Livro', 'Português', 'História em quadrinhos']
    ];
    v_copies integer[] := ARRAY[2, 2, 2, 3, 2];
    v_book integer;
    v_index integer;
    v_copy integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM units WHERE id = 1) THEN
        RAISE NOTICE 'Unidade 1 não encontrada; seed da biblioteca ignorado.';
        RETURN;
    END IF;

    FOR v_index IN 1..array_length(v_books, 1) LOOP
        SELECT id INTO v_book
        FROM books
        WHERE unit = 1 AND name = v_books[v_index][1] AND author = v_books[v_index][2]
        LIMIT 1;

        IF v_book IS NULL THEN
            INSERT INTO books(unit, name, author, publisher, media, language, collection, subject)
            VALUES (1, v_books[v_index][1], v_books[v_index][2], v_books[v_index][3], v_books[v_index][4], v_books[v_index][5], '', v_books[v_index][6])
            RETURNING id INTO v_book;
        END IF;

        FOR v_copy IN 1..v_copies[v_index] LOOP
            INSERT INTO book_copies(unit, book, name)
            VALUES (1, v_book, format('BIB-%s-%s', lpad(v_index::text, 2, '0'), lpad(v_copy::text, 2, '0')))
            ON CONFLICT (unit, name) DO UPDATE SET book = EXCLUDED.book;
        END LOOP;
    END LOOP;

    RAISE NOTICE 'Seed da biblioteca concluído: 5 obras e 11 exemplares na unidade 1.';
END $$;
