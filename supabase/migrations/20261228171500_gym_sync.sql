-- One person's gym tracker, copied up from one paired device.
-- Nothing here is readable with the app's publishable key: the tables sit in a schema the Data API
-- does not expose, and the only public entry points are the two functions at the bottom.
create schema if not exists private;
revoke all on schema private from public;

-- Single row. The first device to upload while pairing is open becomes the only one accepted.
create table private.sync_device (
  id boolean primary key default true check (id),
  key_hash bytea,
  pairing_open_until timestamptz,
  paired_at timestamptz
);
insert into private.sync_device default values;

-- One full copy per UTC day (the latest wins), so a bad upload can be undone.
create table private.snapshots (
  day date primary key,
  received_at timestamptz not null default now(),
  data jsonb not null
);

-- Short-lived tickets for the daily dashboard update, created by the project owner over SQL.
create table private.read_tickets (
  token_hash bytea primary key,
  expires_at timestamptz not null
);

alter table private.sync_device enable row level security;
alter table private.snapshots enable row level security;
alter table private.read_tickets enable row level security;

create function private.upload_gym_data(p_key text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hash bytea;
  v_device private.sync_device%rowtype;
  v_at timestamptz := now();
begin
  if p_key is null or length(p_key) < 32 or length(p_key) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'bad_key');
  end if;
  v_hash := sha256(convert_to(p_key, 'UTF8'));

  select * into v_device from private.sync_device where id for update;
  if v_device.key_hash is null then
    if v_device.pairing_open_until is null or v_device.pairing_open_until < v_at then
      return jsonb_build_object('ok', false, 'reason', 'pairing_closed');
    end if;
  elsif v_device.key_hash <> v_hash then
    return jsonb_build_object('ok', false, 'reason', 'other_device');
  end if;

  if p_data is null or jsonb_typeof(p_data) <> 'object' or p_data->>'version' is distinct from '1'
    or jsonb_typeof(p_data->'routines') is distinct from 'array'
    or jsonb_typeof(p_data->'exercises') is distinct from 'array'
    or jsonb_typeof(p_data->'sessions') is distinct from 'array'
    or jsonb_typeof(p_data->'sets') is distinct from 'array'
    or jsonb_typeof(p_data->'bodyWeights') is distinct from 'array' then
    return jsonb_build_object('ok', false, 'reason', 'bad_data');
  end if;
  if octet_length(p_data::text) > 10000000 then
    return jsonb_build_object('ok', false, 'reason', 'too_large');
  end if;

  if v_device.key_hash is null then
    update private.sync_device set key_hash = v_hash, paired_at = v_at, pairing_open_until = null where id;
  end if;
  insert into private.snapshots (day, received_at, data)
    values ((v_at at time zone 'UTC')::date, v_at, p_data)
    on conflict (day) do update set received_at = excluded.received_at, data = excluded.data;
  delete from private.snapshots
    where day not in (select day from private.snapshots order by day desc limit 30);
  return jsonb_build_object('ok', true, 'received_at', v_at);
end $$;

create function private.read_gym_data(p_ticket text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_ticket is null or not exists (
    select 1 from private.read_tickets
    where token_hash = sha256(convert_to(p_ticket, 'UTF8')) and expires_at > now()
  ) then
    return jsonb_build_object('ok', false, 'reason', 'bad_ticket');
  end if;
  return coalesce(
    (select jsonb_build_object('ok', true, 'received_at', received_at, 'data', data)
       from private.snapshots order by day desc limit 1),
    jsonb_build_object('ok', false, 'reason', 'no_data'));
end $$;

create function public.upload_gym_data(p_key text, p_data jsonb)
returns jsonb language sql security invoker set search_path = '' as
$$ select private.upload_gym_data(p_key, p_data) $$;

create function public.read_gym_data(p_ticket text)
returns jsonb language sql security invoker set search_path = '' as
$$ select private.read_gym_data(p_ticket) $$;

revoke all on all functions in schema private from public;
revoke all on function public.upload_gym_data(text, jsonb), public.read_gym_data(text) from public, authenticated;
grant usage on schema private to anon;
grant execute on function private.upload_gym_data(text, jsonb), private.read_gym_data(text) to anon;
grant execute on function public.upload_gym_data(text, jsonb), public.read_gym_data(text) to anon;
