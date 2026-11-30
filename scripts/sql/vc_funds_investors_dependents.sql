-- READ-ONLY. What depends on the old `investors` table — run in the Supabase SQL editor and send the five results. Nothing is changed.
-- 1. foreign keys that point at investors
select conrelid::regclass as table_with_fk, conname, pg_get_constraintdef(oid) as definition from pg_constraint where confrelid = 'public.investors'::regclass;
-- 2. views / materialized views that read it
select 'view' as kind, schemaname || '.' || viewname as name from pg_views where schemaname = 'public' and definition ~* '\minvestors\M' and viewname not like 'fund\_%' and viewname <> 'vc_directory'
union all select 'matview', schemaname || '.' || matviewname from pg_matviews where schemaname = 'public' and definition ~* '\minvestors\M';
-- 3. functions whose code mentions it (a column called investors on another table also matches: read the names)
select p.proname as function_name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) ~* '(from|join)\s+(public\.)?investors\M' order by 1;
-- 4. columns that hold an investor id (watchlist, deal feed, ...)
select table_name, column_name from information_schema.columns where table_schema = 'public' and column_name in ('investor_id', 'investor_ids') order by 1, 2;
-- 5. what is in it
select count(*) as rows, count(*) filter (where is_manually_verified) as manually_verified, count(*) filter (where tier is not null) as with_tier from public.investors;
