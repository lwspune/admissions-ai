-- Probe: leads already in EIS move to In EIS (migration 0033). Run with `npm run db:probe -- 0033`.
--
-- mark_leads_in_eis moves every lead of the org whose mobile EIS holds, from any
-- stage (Not interested too), leaves leads already In EIS and other orgs' leads
-- alone, signs each history line "EIS check", previews without writing, refuses
-- a malformed number, and is the service role's only. One DO block that always
-- ends by raising, so every row it writes rolls back.

do $$
declare
  v_org    uuid := 'b31b8575-91c2-434a-b025-a7d12d3c0988';
  v_other  uuid;
  v_new    uuid;
  v_ni     uuid;
  v_con    uuid;
  v_eis    uuid;
  v_far    uuid;
  v_res    jsonb;
  v_n      int;
  v_out    text := '';
  v_fail   boolean := false;
  v_nums   text[] := array['9700003301', '9700003302', '9700003303', '9700003304', '9700003399'];
begin
  select id into v_other from public.organizations where id <> v_org order by slug limit 1;

  insert into public.leads (name, contact_mobile, stage, org_id) values ('Probe New', '9700003301', 'new', v_org) returning id into v_new;
  insert into public.leads (name, contact_mobile, stage, org_id) values ('Probe NI', '9700003302', 'not_interested', v_org) returning id into v_ni;
  insert into public.leads (name, contact_mobile, stage, org_id) values ('Probe Con', '9700003303', 'contacted', v_org) returning id into v_con;
  insert into public.leads (name, contact_mobile, stage, org_id) values ('Probe EIS', '9700003304', 'in_eis', v_org) returning id into v_eis;
  insert into public.leads (name, contact_mobile, stage, org_id) values ('Probe Far', '9700003301', 'new', v_other) returning id into v_far;

  -- Signed-in staff cannot call it.
  if has_function_privilege('authenticated', 'public.mark_leads_in_eis(uuid, text[], boolean)', 'execute')
     or has_function_privilege('anon', 'public.mark_leads_in_eis(uuid, text[], boolean)', 'execute') then
    v_fail := true; v_out := v_out || 'FAIL: signed-in staff or anon can call it. ';
  else
    v_out := v_out || 'ok: service role only. ';
  end if;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- A dry run counts by stage and writes nothing.
  v_res := public.mark_leads_in_eis(v_org, v_nums, true);
  if (v_res ->> 'moved')::int = 3
     and v_res -> 'from' = '{"new": 1, "not_interested": 1, "contacted": 1}'::jsonb
     and (select stage from public.leads where id = v_new) = 'new' then
    v_out := v_out || 'ok: dry run counts 3 by stage, moves none. ';
  else
    v_fail := true; v_out := v_out || 'FAIL: dry run gave ' || coalesce(v_res::text, 'null') || '. ';
  end if;

  -- The real run moves them, Not interested included.
  v_res := public.mark_leads_in_eis(v_org, v_nums, false);
  select count(*) into v_n from public.leads where id in (v_new, v_ni, v_con) and stage = 'in_eis';
  if (v_res ->> 'moved')::int = 3 and v_n = 3 then
    v_out := v_out || 'ok: moves New, Not interested and Contacted. ';
  else
    v_fail := true; v_out := v_out || 'FAIL: run gave ' || coalesce(v_res::text, 'null') || ', ' || v_n || ' moved. ';
  end if;

  if (select stage from public.leads where id = v_far) = 'new' then
    v_out := v_out || 'ok: another org''s lead stays. ';
  else
    v_fail := true; v_out := v_out || 'FAIL: another org''s lead moved. ';
  end if;

  if not exists (select 1 from public.lead_comments where lead_id = v_eis and kind = 'stage') then
    v_out := v_out || 'ok: a lead already In EIS gets no line. ';
  else
    v_fail := true; v_out := v_out || 'FAIL: a lead already In EIS got a line. ';
  end if;

  select count(*) into v_n from public.lead_comments
   where lead_id in (v_new, v_ni, v_con) and kind = 'stage' and author_name = 'EIS check';
  if v_n = 3 then
    v_out := v_out || 'ok: history lines signed EIS check. ';
  else
    v_fail := true; v_out := v_out || 'FAIL: ' || v_n || ' of 3 history lines signed EIS check. ';
  end if;

  -- Running it again moves nothing.
  v_res := public.mark_leads_in_eis(v_org, v_nums, false);
  if (v_res ->> 'moved')::int = 0 then
    v_out := v_out || 'ok: a second run moves none. ';
  else
    v_fail := true; v_out := v_out || 'FAIL: a second run moved ' || (v_res ->> 'moved') || '. ';
  end if;

  -- A malformed number is refused.
  begin
    perform public.mark_leads_in_eis(v_org, array['+919700003301'], true);
    v_fail := true; v_out := v_out || 'FAIL: a malformed number was accepted. ';
  exception when others then
    v_out := v_out || 'ok: refuses a malformed number. ';
  end;

  raise exception '% %', case when v_fail then 'PROBE-FAIL' else 'PROBE-PASS' end, v_out;
end
$$;
