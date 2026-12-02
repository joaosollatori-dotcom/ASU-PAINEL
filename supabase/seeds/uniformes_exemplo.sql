SET search_path TO asu, public;

ALTER TABLE stock_items
    ADD COLUMN IF NOT EXISTS variations jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE stock_items
    DROP CONSTRAINT IF EXISTS stock_items_variations_array;

ALTER TABLE stock_items
    ADD CONSTRAINT stock_items_variations_array
    CHECK (jsonb_typeof(variations) = 'array' AND jsonb_array_length(variations) <= 50);

DO $$
DECLARE
    v_names text[] := ARRAY['Camiseta uniforme', 'Calça uniforme', 'Short uniforme', 'Agasalho uniforme', 'Kit uniforme'];
    v_codes text[] := ARRAY['UNIF-CAM', 'UNIF-CAL', 'UNIF-SHO', 'UNIF-AGA', 'UNIF-KIT'];
    v_sizes text[] := ARRAY['P', 'M', 'G', 'GG', 'M'];
    v_variations jsonb[] := ARRAY[
        '["PP","P","M","G","GG"]'::jsonb,
        '["P","M","G","GG"]'::jsonb,
        '["P","M","G","GG"]'::jsonb,
        '["M","G","GG","XG"]'::jsonb,
        '["P","M","G"]'::jsonb
    ];
    v_quantities integer[] := ARRAY[1, 1, 1, 1, 2];
    v_statuses text[] := ARRAY['Solicitado', 'Separado', 'Entregue', 'Entregue', 'Solicitado'];
    v_students integer[];
    v_item integer;
    v_movement integer;
    v_student integer;
    i integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM units WHERE id = 1) THEN
        RAISE NOTICE 'Unidade 1 não encontrada; seed de uniformes ignorado.';
        RETURN;
    END IF;

    FOR i IN 1..array_length(v_names, 1) LOOP
        INSERT INTO stock_items(unit, name, code, measure, variations)
        VALUES (1, v_names[i], v_codes[i], 'un', v_variations[i])
        ON CONFLICT (unit, code) DO UPDATE
            SET name = EXCLUDED.name, measure = EXCLUDED.measure, variations = EXCLUDED.variations
        RETURNING id INTO v_item;

        IF NOT EXISTS (
            SELECT 1 FROM stock_movements
            WHERE unit = 1 AND item = v_item AND note = 'Seed uniformes: carga inicial'
        ) THEN
            INSERT INTO stock_movements(unit, item, delta, note, purpose)
            VALUES (1, v_item, 50, 'Seed uniformes: carga inicial', 'Movimento');
        END IF;
    END LOOP;

    SELECT array_agg(id ORDER BY id) INTO v_students
    FROM (
        SELECT id FROM people
        WHERE unit = 1 AND category = 'Aluno'
        ORDER BY id
        LIMIT 5
    ) students;

    IF coalesce(array_length(v_students, 1), 0) = 0 THEN
        RAISE NOTICE 'Nenhum aluno na unidade 1; estoque criado, solicitações não inseridas.';
        RETURN;
    END IF;

    FOR i IN 1..array_length(v_names, 1) LOOP
        IF EXISTS (
            SELECT 1 FROM uniform_requests
            WHERE unit = 1 AND notes = 'Seed uniformes #' || i
        ) THEN
            CONTINUE;
        END IF;

        SELECT id INTO v_item FROM stock_items WHERE unit = 1 AND code = v_codes[i];
        v_student := v_students[((i - 1) % array_length(v_students, 1)) + 1];

        INSERT INTO stock_movements(unit, item, delta, note, purpose, recipient_type, person)
        VALUES (1, v_item, -v_quantities[i], 'Uniforme: seed #' || i, 'Distribuição', 'Pessoa', v_student)
        RETURNING id INTO v_movement;

        INSERT INTO uniform_requests(
            unit, student, item, size, quantity, status, requested_on, delivered_on,
            notes, stock_item, delivered_movement
        )
        VALUES (
            1, v_student, v_names[i], v_sizes[i], v_quantities[i], v_statuses[i],
            current_date - (6 - i),
            CASE WHEN v_statuses[i] = 'Entregue' THEN current_date - i ELSE NULL END,
            'Seed uniformes #' || i, v_item, v_movement
        );
    END LOOP;
END $$;
