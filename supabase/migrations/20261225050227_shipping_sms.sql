create table if not exists public.pado_shipping_sms_settings (
  id boolean primary key default true check (id),
  enabled_at timestamptz
);
insert into public.pado_shipping_sms_settings(id) values (true) on conflict do nothing;

create table if not exists public.pado_shipping_sms_outbox (
  order_id uuid not null references public.orders(id) on delete cascade,
  stage text not null check (stage in ('shipped', 'delivered')),
  carrier text not null,
  tracking_number text not null,
  state text not null default 'queued' check (state in ('queued','sending','accepted','rejected','unknown','skipped')),
  created_at timestamptz not null default clock_timestamp(),
  attempted_at timestamptz,
  provider_id text,
  primary key (order_id, stage)
);
create index if not exists pado_shipping_sms_pending_idx
  on public.pado_shipping_sms_outbox(created_at) where state = 'queued';

alter table public.pado_shipping_sms_settings enable row level security;
alter table public.pado_shipping_sms_outbox enable row level security;
revoke all on public.pado_shipping_sms_settings, public.pado_shipping_sms_outbox from public, anon, authenticated;
grant select, update on public.pado_shipping_sms_settings, public.pado_shipping_sms_outbox to service_role;

create or replace function public.pado_queue_shipping_sms() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status is not distinct from new.status
    or new.status not in ('shipped', 'delivered')
    or not exists (select 1 from public.pado_shipping_sms_settings where id and enabled_at is not null)
    or exists (select 1 from public.operation_logs where order_id = new.id and event_type = 'prelaunch.test_order')
    or regexp_replace(coalesce(new.recipient_phone, ''), '[[:space:]-]', '', 'g') !~ '^010[0-9]{8}$'
  then
    return new;
  end if;

  insert into public.pado_shipping_sms_outbox(order_id, stage, carrier, tracking_number)
  select new.id, new.status, s.carrier, s.tracking_number
  from public.shipments s
  join public.payments p on p.order_id = s.order_id
  where s.order_id = new.id
    and nullif(btrim(s.carrier), '') is not null
    and nullif(btrim(s.tracking_number), '') is not null
    and p.status = 'paid' and nullif(btrim(p.payment_key), '') is not null and p.approved_at is not null
  on conflict (order_id, stage) do nothing;
  return new;
end;
$$;
revoke all on function public.pado_queue_shipping_sms() from public, anon, authenticated;
create trigger pado_queue_shipping_sms after update of status on public.orders
for each row execute function public.pado_queue_shipping_sms();
