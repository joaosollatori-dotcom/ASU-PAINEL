-- O schema `asu` não é exposto pelo PostgREST (apenas public/graphql_public) e o
-- Worker acessa o banco com um único usuário, aplicando autorização no código.
-- RLS habilitado aqui não protege nada externamente e bloqueia a própria
-- aplicação quando a política depende de `request.jwt.claim.sub`, que o Worker
-- não define na conexão do Hyperdrive.
DO $$
DECLARE table_name TEXT;
BEGIN
    FOR table_name IN
        SELECT c.relname FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'asu' AND c.relkind = 'r' AND c.relrowsecurity
    LOOP
        EXECUTE format('ALTER TABLE asu.%I DISABLE ROW LEVEL SECURITY', table_name);
    END LOOP;
END $$;
