CREATE OR REPLACE FUNCTION public.pado_quantity_unit_price(p_base integer, p_detail jsonb, p_name text, p_quantity integer) RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
declare r jsonb; v_price integer; v_min integer;
begin
 r := p_detail->'quantityPricing'->p_name;
 if r is null then return p_base; end if;
 begin v_price := (r->>'unitPrice')::integer; v_min := (r->>'minQuantity')::integer;
 exception when others then return p_base; end;
 if v_min >= 2 and p_quantity >= v_min and v_price > 0 and v_price <= p_base then return v_price; end if;
 return p_base;
end; $$;
CREATE OR REPLACE FUNCTION public.pado_create_order_v2(p_user_id uuid, p_order_no text, p_idempotency_key uuid, p_request_fingerprint text, p_items jsonb, p_recipient_name text, p_recipient_phone text, p_postcode text, p_address text, p_address_detail text, p_memo text, p_expires_at timestamp with time zone)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_existing public.orders;
  v_order public.orders;
  v_item jsonb;
  v_option record;
  v_quantity integer;
  v_subtotal bigint := 0;
begin
  if p_user_id is null or p_idempotency_key is null or p_expires_at <= now() then
    raise exception using errcode = '22023', message = 'INVALID_ORDER_ARGUMENTS';
  end if;

  select * into v_existing
    from public.orders
   where user_id = p_user_id and idempotency_key = p_idempotency_key and security_version = 2;
  if found then
    if v_existing.request_fingerprint <> p_request_fingerprint then
      raise exception using errcode = 'P0001', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return v_existing;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
    raise exception using errcode = '22023', message = 'INVALID_ORDER_ITEMS';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 20 then
      raise exception using errcode = '22023', message = 'INVALID_QUANTITY';
    end if;
    select po.id, po.product_id, po.name option_name, po.stock, po.price, po.price_delta,
           p.slug, p.name product_name, p.base_price, p.image_url, p.detail_json
      into v_option
      from public.product_options po
      join public.products p on p.id = po.product_id
     where po.id = (v_item->>'optionId')::uuid
       and p.slug = v_item->>'productSlug'
       and p.is_active = true;
    if not found then
      raise exception using errcode = 'P0002', message = 'OPTION_NOT_AVAILABLE';
    end if;
    if v_option.stock < v_quantity then
      raise exception using errcode = 'P0003', message = 'INSUFFICIENT_STOCK';
    end if;
    v_subtotal := v_subtotal + public.pado_quantity_unit_price(coalesce(v_option.price, v_option.base_price + v_option.price_delta), v_option.detail_json, v_option.option_name, v_quantity) * v_quantity;
  end loop;

  if v_subtotal <= 0 or v_subtotal > 2147483647 then
    raise exception using errcode = '22003', message = 'INVALID_ORDER_TOTAL';
  end if;

  insert into public.orders (
    order_no, user_id, status, recipient_name, recipient_phone, postcode, address,
    address_detail, memo, total_amount, security_version, idempotency_key,
    request_fingerprint, expires_at
  ) values (
    p_order_no, p_user_id, 'pending', p_recipient_name, p_recipient_phone, p_postcode, p_address,
    p_address_detail, p_memo, v_subtotal::integer, 2, p_idempotency_key,
    p_request_fingerprint, p_expires_at
  ) returning * into v_order;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item->>'quantity')::integer;
    select po.id, po.product_id, po.name option_name, po.price, po.price_delta,
           p.slug, p.name product_name, p.base_price, p.image_url, p.detail_json
      into v_option
      from public.product_options po join public.products p on p.id = po.product_id
     where po.id = (v_item->>'optionId')::uuid;
    insert into public.order_items (
      order_id, product_id, option_id, product_slug, product_name, option_name,
      unit_price, quantity, image_url
    ) values (
      v_order.id, v_option.product_id, v_option.id, v_option.slug, v_option.product_name,
      v_option.option_name, public.pado_quantity_unit_price(coalesce(v_option.price, v_option.base_price + v_option.price_delta), v_option.detail_json, v_option.option_name, v_quantity),
      v_quantity, v_option.image_url
    );
  end loop;

  insert into public.payments(order_id, toss_order_id, amount, status)
  values (v_order.id, p_order_no, v_order.total_amount, 'ready');
  return v_order;
exception
  when unique_violation then
    select * into v_existing
      from public.orders
     where user_id = p_user_id and idempotency_key = p_idempotency_key and security_version = 2;
    if found and v_existing.request_fingerprint = p_request_fingerprint then return v_existing; end if;
    raise exception using errcode = 'P0001', message = 'IDEMPOTENCY_CONFLICT';
end;
$function$

