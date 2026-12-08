-- =====================================================================
--  TIENDA · Pedidos QR con aprobación del administrador + auditoría de productos
-- =====================================================================
--  Cómo usarlo:
--    1. Supabase → SQL Editor → New query.
--    2. Pega TODO este archivo y pulsa "Run". Se puede ejecutar varias veces
--       (no borra tablas ni registros; solo agrega columnas, funciones y políticas).
--    3. Ejecútalo DESPUÉS de setup.sql.
--
--  Flujo:
--    · Toda compra (EFECTIVO o QR) se registra como solicitud 'pendiente' (sin recibo
--      y SIN descontar stock). El administrador aprueba (valida stock, lo descuenta
--      y genera el recibo, atómico) o rechaza (con motivo).
--    · Por QR el cliente además sube la foto del comprobante (bucket privado
--      `comprobantes`), requisito para poder aprobar. En efectivo no hace falta.
--    · Las solicitudes abandonadas vencen a las 24 h.
--    · Cada cambio en `products` (alta, precio, stock, baja lógica) queda en
--      `historial_productos` mediante un TRIGGER: no depende de la interfaz.
--    · `realizar_compra` (la compra directa sin aprobación) se elimina.
--
--  Estados de transactions.status:
--    pendiente  → solicitud (efectivo o QR) esperando la aprobación del administrador
--    completado → venta confirmada (tiene recibo). También tus ventas anteriores.
--    rechazado  → el administrador no la aceptó
--    cancelado  → la canceló el cliente, o venció sin ser atendida
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. ¿El usuario actual es administrador? (se valida en PostgreSQL, no en la app)
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;


-- ---------------------------------------------------------------------
-- 1. Columnas nuevas en transactions (no se pierde ningún dato)
-- ---------------------------------------------------------------------
-- El negocio no tiene NIT: no se manejan impuestos. Se elimina la columna `impuestos`
-- (la app nunca la leía y solo guardaba 0). `subtotal` queda igual al total de la compra.
alter table public.transactions drop column if exists impuestos;

alter table public.transactions add column if not exists numero_pedido    text;
alter table public.transactions add column if not exists confirmado_por   uuid;
alter table public.transactions add column if not exists confirmado_en    timestamptz;
alter table public.transactions add column if not exists motivo_rechazo   text;
alter table public.transactions add column if not exists comprobante_path text;
alter table public.transactions add column if not exists comprobante_en   timestamptz;

-- Una solicitud pendiente todavía no tiene recibo.
alter table public.transactions alter column receipt_id drop not null;

create sequence if not exists public.receipt_seq;
create sequence if not exists public.pedido_seq;

-- Reemplaza una restricción vieja sobre `status` por la lista completa de estados.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.transactions drop constraint %I', c.conname);
  end loop;

  alter table public.transactions
    add constraint transactions_status_valido
    check (status in ('pendiente', 'completado', 'rechazado', 'cancelado')) not valid;
end $$;

-- Un recibo no puede repetirse (si ya hubiera repetidos antiguos, solo se avisa).
do $$
begin
  create unique index if not exists transactions_receipt_unico
    on public.transactions (receipt_id) where receipt_id is not null;
exception when others then
  raise notice 'No se creó el índice único de recibos (hay recibos repetidos antiguos): %', sqlerrm;
end $$;

create index if not exists transactions_status_fecha_idx
  on public.transactions (status, created_at desc);


-- ---------------------------------------------------------------------
-- 2. Seguridad de transactions (RLS)
--    El cliente ve SOLO lo suyo; el admin ve todo. Nadie inserta, modifica ni
--    borra directamente: todo pasa por las funciones de abajo.
-- ---------------------------------------------------------------------
alter table public.transactions enable row level security;

drop policy if exists "transactions_select" on public.transactions;
create policy "transactions_select" on public.transactions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke insert, update, delete on public.transactions from anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. Auditoría de productos (tabla `historial_productos` que ya tenías)
-- ---------------------------------------------------------------------
alter table public.historial_productos add column if not exists motivo    text;
alter table public.historial_productos add column if not exists operacion text;

alter table public.historial_productos enable row level security;

drop policy if exists "historial_select_admin" on public.historial_productos;
create policy "historial_select_admin" on public.historial_productos
  for select to authenticated
  using (public.is_admin());

-- Los usuarios NO pueden escribir ni borrar el historial: solo lo escribe el trigger.
revoke insert, update, delete on public.historial_productos from anon, authenticated;

create index if not exists historial_productos_producto_fecha_idx
  on public.historial_productos (producto_id, fecha desc);

-- Trigger: registra alta, cambios de precio/stock/datos y baja lógica.
-- El motivo (opcional) llega por la variable de sesión `app.motivo`.
-- Si fallara el registro, NO se bloquea la operación principal.
create or replace function public.auditar_producto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario text;
  v_motivo  text := nullif(current_setting('app.motivo', true), '');
  v_op      text;
  r         record;
begin
  select name into v_usuario from public.profiles where id = auth.uid();
  v_usuario := coalesce(v_usuario, case when auth.uid() is null then 'Sistema' else 'Usuario' end);

  if tg_op = 'INSERT' then
    for r in
      select * from (values
        ('precio_compra', new.precio_compra::text),
        ('precio_venta',  new.precio_venta::text),
        ('stock',         new.stock::text)
      ) as t(campo, valor)
    loop
      insert into public.historial_productos
        (id, producto_id, producto_nombre, usuario_id, usuario_nombre, campo,
         valor_anterior, valor_nuevo, fecha, motivo, operacion)
      values
        (gen_random_uuid(), new.id, new.nombre, auth.uid(), v_usuario, r.campo,
         null, r.valor, now(), coalesce(v_motivo, 'Alta del producto'), 'ALTA');
    end loop;
    return new;
  end if;

  -- UPDATE: una fila por cada campo que cambió.
  for r in
    select * from (values
      ('precio_compra', old.precio_compra::text, new.precio_compra::text),
      ('precio_venta',  old.precio_venta::text,  new.precio_venta::text),
      ('stock',         old.stock::text,         new.stock::text),
      ('activo',        old.activo::text,        new.activo::text),
      ('nombre',        old.nombre,              new.nombre),
      ('categoria',     old.categoria,           new.categoria)
    ) as t(campo, anterior, nuevo)
    where anterior is distinct from nuevo
  loop
    v_op := case
      when r.campo = 'activo' and new.activo is false then 'BAJA'
      when r.campo = 'activo' then 'REACTIVACION'
      else 'MODIFICACION'
    end;

    insert into public.historial_productos
      (id, producto_id, producto_nombre, usuario_id, usuario_nombre, campo,
       valor_anterior, valor_nuevo, fecha, motivo, operacion)
    values
      (gen_random_uuid(), new.id, new.nombre, auth.uid(), v_usuario, r.campo,
       r.anterior, r.nuevo, now(), v_motivo, v_op);
  end loop;

  return new;
exception when others then
  raise warning 'auditar_producto: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_alta_producto      on public.products;
drop trigger if exists trg_auditar_producto   on public.products;
create trigger trg_auditar_producto
  after insert or update on public.products
  for each row execute function public.auditar_producto();

-- Productos que ya existían: su valor actual queda como punto de partida del historial
-- (con fecha de hoy, porque antes no se registraban los cambios).
do $$
begin
  insert into public.historial_productos
    (id, producto_id, producto_nombre, usuario_id, usuario_nombre, campo,
     valor_anterior, valor_nuevo, fecha, motivo, operacion)
  select gen_random_uuid(), p.id, p.nombre, null, 'Sistema', c.campo,
         null, c.valor, now(), 'Valor al iniciar el historial', 'INICIO'
    from public.products p
    cross join lateral (values
      ('precio_compra', p.precio_compra::text),
      ('precio_venta',  p.precio_venta::text),
      ('stock',         p.stock::text)
    ) as c(campo, valor)
   where not exists (select 1 from public.historial_productos h where h.producto_id = p.id);
exception when others then
  raise notice 'No se pudo cargar el punto de partida del historial: %', sqlerrm;
end $$;


-- ---------------------------------------------------------------------
-- 4. Vencimiento de solicitudes QR abandonadas (24 horas)
--    Se ejecuta sola al crear solicitudes y cuando el administrador abre la app.
--    No toca stock (las pendientes nunca lo descontaron).
-- ---------------------------------------------------------------------
create or replace function public.expirar_pedidos_pendientes(p_horas int default 24)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  update public.transactions
     set status         = 'cancelado',
         motivo_rechazo = 'Solicitud vencida: no fue atendida en ' || p_horas || ' horas'
   where status = 'pendiente'
     and created_at < (now() at time zone 'utc') - make_interval(hours => greatest(p_horas, 1));

  get diagnostics v_n = row_count;
  return v_n;
end;
$$;


-- ---------------------------------------------------------------------
-- 5. crear_pedido  (cliente)
--    · Calcula todo con los precios REALES de la base de datos.
--    · Efectivo y QR → dejan la solicitud 'pendiente'. NO descuentan stock ni generan recibo:
--      eso ocurre cuando el administrador aprueba (confirmar_pedido).
--    p_items = [{ "producto_id": "...", "cantidad": 2 }, ...]
-- ---------------------------------------------------------------------
create or replace function public.crear_pedido(p_items jsonb, p_metodo text default 'Efectivo')
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_nombre  text;
  v_item    jsonb;
  v_prod    public.products%rowtype;
  v_cant    int;
  v_items   jsonb := '[]'::jsonb;
  v_total   numeric := 0;
  v_lineas  int := 0;
  -- Ningún pago se confirma solo: tanto efectivo como QR quedan 'pendiente' hasta que el administrador
  -- los apruebe (confirmar_pedido). Se deja la variable en false para no tocar el resto de la función.
  v_inmediato boolean := false;
  v_pedido  text;
  v_recibo  text;
  v_tx      public.transactions;
begin
  if v_user is null then
    raise exception 'Debes iniciar sesión para comprar';
  end if;

  if p_metodo not in ('Efectivo', 'QR') then
    raise exception 'Método de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El carrito está vacío';
  end if;

  perform public.expirar_pedidos_pendientes();

  if not v_inmediato and (select count(*) from public.transactions
                           where user_id = v_user and status = 'pendiente') >= 5 then
    raise exception 'Tienes demasiadas solicitudes en espera. Espera a que el administrador las atienda.';
  end if;

  select name into v_nombre from public.profiles where id = v_user;

  v_pedido := 'PED-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('public.pedido_seq')::text, 4, '0');

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_cant := (v_item ->> 'cantidad')::int;
    if v_cant is null or v_cant <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    -- En efectivo se bloquea la fila porque se va a descontar en esta misma operación.
    if v_inmediato then
      select * into v_prod from public.products
       where id::text = (v_item ->> 'producto_id') and activo is not false
       for update;
    else
      select * into v_prod from public.products
       where id::text = (v_item ->> 'producto_id') and activo is not false;
    end if;

    if not found then
      raise exception 'Uno de los productos ya no está disponible';
    end if;

    if v_prod.stock < v_cant then
      raise exception 'Stock insuficiente de % (disponible: %)', v_prod.nombre, v_prod.stock;
    end if;

    v_total  := v_total + v_cant * v_prod.precio_venta;
    v_lineas := v_lineas + 1;

    -- Copia del producto con el precio de este momento: el recibo no cambia si el precio cambia después.
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'cantidad', v_cant,
      'precioUnitario', v_prod.precio_venta,
      'producto', jsonb_build_object(
        'id', v_prod.id,
        'nombre', v_prod.nombre,
        'categoria', v_prod.categoria,
        'descripcion', v_prod.descripcion,
        'codigoProducto', v_prod.codigo_producto,
        'marca', v_prod.marca,
        'unidadMedida', v_prod.unidad_medida,
        'imagenUrl', v_prod.imagen_url,
        'precioCompra', v_prod.precio_compra,
        'precioVenta', v_prod.precio_venta
      )
    ));

    if v_inmediato then
      perform set_config('app.motivo', 'Venta ' || v_pedido, true);
      update public.products set stock = stock - v_cant where id = v_prod.id;
    end if;
  end loop;

  if v_inmediato then
    v_recibo := 'REC-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('public.receipt_seq')::text, 4, '0');
  end if;

  insert into public.transactions
    (user_id, usuario_nombre, items, total, metodo_pago, subtotal, total_items,
     status, receipt_id, numero_pedido, confirmado_por, confirmado_en)
  values
    (v_user, coalesce(v_nombre, 'Cliente'), v_items, v_total, p_metodo, v_total, v_lineas,
     case when v_inmediato then 'completado' else 'pendiente' end,
     v_recibo, v_pedido,
     case when v_inmediato then v_user end,
     case when v_inmediato then now() end)
  returning * into v_tx;

  perform set_config('app.motivo', '', true);
  return v_tx;
end;
$$;


-- ---------------------------------------------------------------------
-- 6. adjuntar_comprobante  (cliente, solo su solicitud QR pendiente)
--    La imagen ya está subida al bucket privado `comprobantes` bajo <su-id>/...
--    Adjuntarla NO confirma el pago: solo la deja visible para el administrador.
-- ---------------------------------------------------------------------
create or replace function public.adjuntar_comprobante(p_id uuid, p_path text)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if p_path is null or split_part(p_path, '/', 1) <> auth.uid()::text then
    raise exception 'Ruta de comprobante inválida';
  end if;

  update public.transactions
     set comprobante_path = p_path,
         comprobante_en   = now()
   where id = p_id
     and user_id = auth.uid()
     and status = 'pendiente'
     and metodo_pago = 'QR'
  returning * into v_tx;

  if not found then
    raise exception 'No se pudo adjuntar: la solicitud ya fue atendida, venció o no es tuya';
  end if;

  return v_tx;
end;
$$;


-- ---------------------------------------------------------------------
-- 7. confirmar_pedido  (solo administrador) = APROBAR transferencia
--    Todo o nada. Idempotente: si ya estaba confirmado, devuelve el mismo
--    registro sin volver a descontar stock.
-- ---------------------------------------------------------------------
create or replace function public.confirmar_pedido(p_id uuid)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx    public.transactions;
  v_item  jsonb;
  v_prod  public.products%rowtype;
  v_cant  int;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede aprobar solicitudes';
  end if;

  -- Bloquea la solicitud: dos pulsaciones simultáneas no pueden aprobar dos veces.
  select * into v_tx from public.transactions where id = p_id for update;

  if not found then
    raise exception 'La solicitud no existe';
  end if;

  if v_tx.status = 'completado' then
    return v_tx;  -- reintento: ya estaba aprobada, no se repite nada
  end if;

  if v_tx.status is distinct from 'pendiente' then
    raise exception 'Esta solicitud ya fue procesada (estado: %)', v_tx.status;
  end if;

  if v_tx.metodo_pago = 'QR' and v_tx.comprobante_path is null then
    raise exception 'No se puede aprobar: el cliente aún no adjuntó el comprobante de transferencia';
  end if;

  perform set_config('app.motivo', 'Venta ' || coalesce(v_tx.numero_pedido, v_tx.id::text), true);

  for v_item in select * from jsonb_array_elements(v_tx.items) loop
    v_cant := (v_item ->> 'cantidad')::int;

    select * into v_prod
    from public.products
    where id::text = (v_item -> 'producto' ->> 'id')
    for update;

    if not found then
      raise exception 'Un producto de la solicitud ya no existe';
    end if;

    if v_prod.stock < v_cant then
      raise exception 'Stock insuficiente de %: hay %, la solicitud pide %',
        v_prod.nombre, v_prod.stock, v_cant;
    end if;

    update public.products set stock = stock - v_cant where id = v_prod.id;
  end loop;

  update public.transactions
     set status          = 'completado',
         receipt_id      = 'REC-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('public.receipt_seq')::text, 4, '0'),
         confirmado_por  = auth.uid(),
         confirmado_en   = now()
   where id = p_id
  returning * into v_tx;

  perform set_config('app.motivo', '', true);
  return v_tx;
end;
$$;


-- ---------------------------------------------------------------------
-- 8. rechazar_pedido  (solo administrador). No toca el stock.
-- ---------------------------------------------------------------------
create or replace function public.rechazar_pedido(p_id uuid, p_motivo text default null)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede rechazar solicitudes';
  end if;

  select * into v_tx from public.transactions where id = p_id for update;

  if not found then
    raise exception 'La solicitud no existe';
  end if;

  if v_tx.status = 'rechazado' then
    return v_tx;  -- reintento
  end if;

  if v_tx.status is distinct from 'pendiente' then
    raise exception 'Esta solicitud ya fue procesada (estado: %)', v_tx.status;
  end if;

  update public.transactions
     set status          = 'rechazado',
         motivo_rechazo  = nullif(trim(coalesce(p_motivo, '')), ''),
         confirmado_por  = auth.uid(),
         confirmado_en   = now()
   where id = p_id
  returning * into v_tx;

  return v_tx;
end;
$$;


-- ---------------------------------------------------------------------
-- 9. cancelar_pedido  (el cliente cancela SU solicitud mientras siga pendiente)
-- ---------------------------------------------------------------------
create or replace function public.cancelar_pedido(p_id uuid)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.transactions;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  update public.transactions
     set status = 'cancelado'
   where id = p_id
     and user_id = auth.uid()
     and status = 'pendiente'
  returning * into v_tx;

  if not found then
    raise exception 'No se pudo cancelar: la solicitud ya fue atendida o no es tuya';
  end if;

  return v_tx;
end;
$$;


-- ---------------------------------------------------------------------
-- 10. actualizar_stock_precio  (solo administrador)
--     Suma (o resta, con número negativo) unidades y/o cambia precios.
--     El registro en historial_productos lo hace el trigger de la sección 3.
-- ---------------------------------------------------------------------
create or replace function public.actualizar_stock_precio(
  p_producto       uuid,
  p_agregar        int     default 0,
  p_precio_compra  numeric default null,
  p_precio_venta   numeric default null,
  p_motivo         text    default null
)
returns public.products
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod    public.products%rowtype;
  v_agregar int := coalesce(p_agregar, 0);
  v_stock   int;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede cambiar stock o precios';
  end if;

  select * into v_prod from public.products where id = p_producto for update;
  if not found then
    raise exception 'El producto no existe';
  end if;

  if p_precio_compra is not null and p_precio_compra < 0 then
    raise exception 'El precio de compra no puede ser negativo';
  end if;
  if p_precio_venta is not null and p_precio_venta <= 0 then
    raise exception 'El precio de venta debe ser mayor a 0';
  end if;

  v_stock := v_prod.stock + v_agregar;
  if v_stock < 0 then
    raise exception 'El stock no puede quedar negativo (actual: %)', v_prod.stock;
  end if;

  if v_agregar = 0
     and (p_precio_compra is null or p_precio_compra is not distinct from v_prod.precio_compra)
     and (p_precio_venta  is null or p_precio_venta  is not distinct from v_prod.precio_venta) then
    raise exception 'No hay cambios para guardar';
  end if;

  perform set_config('app.motivo', coalesce(nullif(trim(coalesce(p_motivo, '')), ''), 'Ajuste manual'), true);

  update public.products
     set stock         = v_stock,
         precio_compra = coalesce(p_precio_compra, precio_compra),
         precio_venta  = coalesce(p_precio_venta,  precio_venta)
   where id = p_producto
  returning * into v_prod;

  perform set_config('app.motivo', '', true);
  return v_prod;
end;
$$;


-- ---------------------------------------------------------------------
-- 11. Comprobantes: bucket PRIVADO `comprobantes`
--     · El cliente solo puede subir dentro de su propia carpeta (<su-id>/...).
--     · Puede ver solo los suyos; el administrador ve todos.
--     · Nadie puede modificar ni borrar un comprobante ya subido (auditoría).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do update set public = false;

drop policy if exists "comprobantes_insert_propio" on storage.objects;
create policy "comprobantes_insert_propio" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'comprobantes'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "comprobantes_select" on storage.objects;
create policy "comprobantes_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'comprobantes'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );


-- ---------------------------------------------------------------------
-- 12. Permisos de las funciones: solo usuarios con sesión
-- ---------------------------------------------------------------------
revoke all on function public.crear_pedido(jsonb, text)                                   from public, anon;
revoke all on function public.adjuntar_comprobante(uuid, text)                            from public, anon;
revoke all on function public.confirmar_pedido(uuid)                                      from public, anon;
revoke all on function public.rechazar_pedido(uuid, text)                                 from public, anon;
revoke all on function public.cancelar_pedido(uuid)                                       from public, anon;
revoke all on function public.actualizar_stock_precio(uuid, int, numeric, numeric, text)  from public, anon;
revoke all on function public.expirar_pedidos_pendientes(int)                             from public, anon;

grant execute on function public.crear_pedido(jsonb, text)                                  to authenticated;
grant execute on function public.adjuntar_comprobante(uuid, text)                           to authenticated;
grant execute on function public.confirmar_pedido(uuid)                                     to authenticated;
grant execute on function public.rechazar_pedido(uuid, text)                                to authenticated;
grant execute on function public.cancelar_pedido(uuid)                                      to authenticated;
grant execute on function public.actualizar_stock_precio(uuid, int, numeric, numeric, text) to authenticated;
grant execute on function public.expirar_pedidos_pendientes(int)                            to authenticated;

-- La compra directa del setup.sql original permitía saltarse la aprobación: se elimina.
drop function if exists public.realizar_compra(jsonb, text);


-- ---------------------------------------------------------------------
-- 13. Realtime: el admin ve las solicitudes nuevas y el cliente ve cuando las atienden
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'transactions'
  ) then
    alter publication supabase_realtime add table public.transactions;
  end if;
end $$;
