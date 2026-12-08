-- Leads already in EIS move to In EIS (2026-12-08).
--
-- EIS (the institute's enquiry software) is where staff enter an enquiry once
-- it is worked. Each "update leads" run in the marketing engine reads EIS's
-- enquiry list and hands the numbers here, by script on service role
-- (`npm run leads:eis`). Every lead of the org whose mobile EIS holds moves to
-- In EIS, from any stage, Not interested included (owner, 2026-12-08): the
-- enquiry is in EIS, so this pipeline is done with it. A lead already In EIS
-- is left alone and gets no line.
--
-- Each move writes its history line through leads_stage_history as usual,
-- signed "EIS check": the claims carry that name for the update only and are
-- put back afterwards. A dry run counts the leads it would move by stage and
-- writes nothing. Service role only: staff move leads through move_leads.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.mark_leads_in_eis(p_org uuid, p_mobiles text[], p_dry_run boolean default false)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_from   jsonb;
  v_claims text;
  v_moved  int;
begin
  if not exists (select 1 from organizations where id = p_org) then
    raise exception 'no such org';
  end if;
  if p_mobiles is null then
    raise exception 'give a list of mobiles';
  end if;
  if exists (select 1 from unnest(p_mobiles) m where m is null or m !~ '^[6-9][0-9]{9}$') then
    raise exception 'every mobile must be 10 digits starting 6-9, without +91' using errcode = 'check_violation';
  end if;

  select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb) into v_from
    from (select stage, count(*)::int as n
            from leads
           where org_id = p_org and stage <> 'in_eis' and contact_mobile = any (p_mobiles)
           group by stage) s;

  if p_dry_run then
    return jsonb_build_object(
      'moved', (select coalesce(sum(value::int), 0) from jsonb_each_text(v_from)),
      'from', v_from);
  end if;

  v_claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claims',
    (coalesce(nullif(v_claims, ''), '{}')::jsonb || '{"app_metadata": {"name": "EIS check"}}'::jsonb)::text, true);

  update leads set stage = 'in_eis'
   where org_id = p_org and stage <> 'in_eis' and contact_mobile = any (p_mobiles);
  get diagnostics v_moved = row_count;

  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return jsonb_build_object('moved', v_moved, 'from', v_from);
end
$$;

revoke all on function public.mark_leads_in_eis(uuid, text[], boolean) from public, anon, authenticated;
grant execute on function public.mark_leads_in_eis(uuid, text[], boolean) to service_role;
