alter table public.orders add column if not exists admin_archived_at timestamptz;

create or replace function public.pado_set_order_archive(
  p_order_id uuid, p_archived boolean, p_admin_id uuid
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.orders
  set admin_archived_at = case when p_archived then now() else null end
  where id = p_order_id and (admin_archived_at is not null) <> p_archived;
  if found then
    insert into public.operation_logs(order_id, event_type, summary, payload, actor)
    values (p_order_id,
      case when p_archived then 'order.archived' else 'order.restored' end,
      case when p_archived then '관리자 목록에서 삭제' else '관리자 목록으로 복구' end,
      '{}'::jsonb, jsonb_build_object('id', p_admin_id, 'role', 'admin'));
    return true;
  end if;
  return exists (select 1 from public.orders where id = p_order_id);
end;
$$;
revoke all on function public.pado_set_order_archive(uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.pado_set_order_archive(uuid, boolean, uuid) to service_role;
