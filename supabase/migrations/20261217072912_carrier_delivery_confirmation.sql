create or replace function public.pado_confirm_carrier_delivery(p_order_id uuid, p_carrier text, p_tracking_number text, p_delivered_at timestamptz)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare o public.orders%rowtype; s public.shipments%rowtype;
begin
 select * into o from public.orders where id=p_order_id for update;
 if not found or o.status <> 'shipped' then return false; end if;
 select * into s from public.shipments where order_id=p_order_id for update;
 if not found or s.carrier is distinct from p_carrier or regexp_replace(s.tracking_number,'[-[:space:]]','','g') is distinct from p_tracking_number then return false; end if;
 if s.shipped_at is null or p_delivered_at is null or p_delivered_at < s.shipped_at or p_delivered_at > now() then return false; end if;
 if not exists(select 1 from public.payments where order_id=p_order_id and status='paid' and payment_key is not null and approved_at is not null) then return false; end if;
 update public.orders set status='delivered',updated_at=now() where id=p_order_id;
 insert into public.order_status_history(order_id,from_status,to_status,actor,note) values(p_order_id,'shipped','delivered','{"role":"system","provider":"delivery-tracker"}'::jsonb,'택배사 배송 완료 확인');
 insert into public.operation_logs(order_id,event_type,summary,payload,actor) values(p_order_id,'shipping.carrier_delivered','택배사 확인으로 배송완료 자동 반영',jsonb_build_object('carrier',p_carrier,'deliveredAt',p_delivered_at),'{"role":"system"}'::jsonb);
 return true;
end; $$;
revoke all on function public.pado_confirm_carrier_delivery(uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.pado_confirm_carrier_delivery(uuid,text,text,timestamptz) to service_role;
