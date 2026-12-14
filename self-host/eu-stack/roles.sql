\getenv pass POSTGRES_PASSWORD
ALTER ROLE postgres WITH PASSWORD :'pass';
\getenv pass REST_PASSWORD
ALTER ROLE authenticator WITH PASSWORD :'pass';
\getenv pass AUTH_PASSWORD
ALTER ROLE supabase_auth_admin WITH PASSWORD :'pass';
\getenv pass STORAGE_PASSWORD
ALTER ROLE supabase_storage_admin WITH PASSWORD :'pass';
