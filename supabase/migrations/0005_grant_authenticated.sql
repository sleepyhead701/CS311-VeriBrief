-- Grant table privileges to Supabase role `authenticated` on 0001_init.sql tables.
-- 0001_init.sql defined RLS policies targeting `authenticated`, assuming Supabase default table
-- privileges were present; projects without those defaults fail with SQLSTATE 42501 on user queries.
-- Idempotent: safe to re-run. Keeps `anon` ungranted and leaves RLS as row-level enforcement.

grant usage on schema public to authenticated;

grant select, insert, update, delete on table
    public.profiles,
    public.sources,
    public.articles,
    public.runs,
    public.feedback,
    public.crawl_cache,
    public.collections,
    public.collection_articles
to authenticated;
