-- O Worker e o pooler do Supabase não preservam o search_path como parâmetro de sessão.
-- Define o schema padrão no banco e no role usado pelo Hyperdrive.
ALTER DATABASE postgres SET search_path TO asu, public;
ALTER ROLE postgres SET search_path TO asu, public;
