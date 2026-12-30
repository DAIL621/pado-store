create table if not exists public.pado_order_notice_contacts (
  order_id uuid primary key references public.orders(id) on delete cascade,
  buyer_phone text not null check (buyer_phone ~ '^010[0-9]{8}$')
);

alter table public.pado_order_notice_contacts enable row level security;
revoke all on public.pado_order_notice_contacts from public, anon, authenticated;
grant select, insert on public.pado_order_notice_contacts to service_role;

create or replace function public.pado_record_carrier_pickup(
  p_order_id uuid, p_carrier text, p_tracking_number text, p_picked_up_at timestamptz
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  ordered_at timestamptz;
  shipment public.shipments%rowtype;
begin
  select created_at into ordered_at from public.orders
  where id = p_order_id and status = 'shipped' for update;
  if not found then return false; end if;
  select * into shipment from public.shipments where order_id = p_order_id for update;
  if not found or p_carrier is null or shipment.carrier is distinct from p_carrier
    or p_tracking_number is null or p_tracking_number !~ '^[0-9]{12}$'
    or regexp_replace(shipment.tracking_number, '[-[:space:]]', '', 'g') is distinct from p_tracking_number
    or p_picked_up_at is null or shipment.shipped_at is null
    or p_picked_up_at < ordered_at or p_picked_up_at > clock_timestamp()
  then
    return false;
  end if;
  if exists (
    select 1 from public.operation_logs
    where order_id = p_order_id and event_type = 'shipping.carrier_pickup'
      and created_at >= shipment.shipped_at and payload->>'trackingNumber' = p_tracking_number
  ) then
    return false;
  end if;
  insert into public.operation_logs(order_id, event_type, summary, payload, actor)
  values (
    p_order_id, 'shipping.carrier_pickup', '택배사 배송 시작 확인',
    jsonb_build_object('carrier', p_carrier, 'trackingNumber', p_tracking_number, 'pickedUpAt', p_picked_up_at),
    '{"role":"system","provider":"delivery-tracker"}'::jsonb
  );
  return true;
end;
$$;

revoke all on function public.pado_record_carrier_pickup(uuid,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.pado_record_carrier_pickup(uuid,text,text,timestamptz) to service_role;
