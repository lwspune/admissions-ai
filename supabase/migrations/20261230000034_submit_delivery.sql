-- Finished tests that never reached us get submitted (2026-12-30).
--
-- A candidate answered all 30 questions, pressed Submit and was thanked, but
-- the request never arrived, and nothing on the server closed the test.
--
--   • attempt_events takes a 'submit' event: each time the page tries to
--     submit, so a press that failed leaves a trace.
--   • finished_unsubmitted_attempts(): which tests to submit for the candidate.
--     Finished means every question answered, or Submit pressed. A test left
--     half done is NOT submitted: issue_assessment refuses a lead who has a
--     submitted test, and a dead phone at question 3 must stay reissuable.
--   • pg_cron asks every ten minutes and calls the app only when there is one.
--     The app grades it (src/lib/grade.ts), so the marking rule stays in one
--     place. The URL is a Vault secret set by hand after the route is live,
--     and until it exists the job does nothing:
--       select vault.create_secret('https://aptitudetestai.vercel.app/api/cron/submit-expired', 'submit_expired_url');
--     The bearer secret is the GoPost job's, gopost_sync_secret: both routes
--     check the same CRON_SECRET.
--
-- The code before this tolerates it: it sends no 'submit' events.

alter table public.attempt_events drop constraint attempt_events_kind;
alter table public.attempt_events
  add constraint attempt_events_kind check (kind in (
    'pause', 'resume', 'paste', 'copy',
    'blur', 'focus', 'answer_set', 'nav', 'context', 'lang', 'submit'));

create or replace function public.finished_unsubmitted_attempts()
returns table (attempt_id uuid, expires_at timestamptz, limit_minutes int)
language sql
stable
security invoker
set search_path = public
as $$
  select t.id, a.expires_at, a.limit_minutes
    from attempts t
    join assessments a on a.id = t.assessment_id
   where t.submitted_at is null
     and a.mode = 'online'
     and a.state = 'started'
     and a.expires_at <= now()
     and (
       (select count(*) from attempt_answers x
         where x.attempt_id = t.id
           and (x.choice is not null or x.numeric_value is not null)) >= a.question_count
       or exists (select 1 from attempt_events e where e.attempt_id = t.id and e.kind = 'submit')
     )
   order by a.expires_at
   limit 100
$$;

revoke all on function public.finished_unsubmitted_attempts() from public, anon, authenticated;
grant execute on function public.finished_unsubmitted_attempts() to service_role;

create or replace function internal.trigger_submit_expired() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url    text := (select decrypted_secret from vault.decrypted_secrets where name = 'submit_expired_url');
  v_secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'gopost_sync_secret');
begin
  if v_url is null or v_secret is null then return; end if;
  if not exists (select 1 from public.finished_unsubmitted_attempts()) then return; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end
$$;

revoke all on function internal.trigger_submit_expired() from public, anon, authenticated;

select cron.schedule('submit-expired-tests', '*/10 * * * *', $$select internal.trigger_submit_expired()$$);
