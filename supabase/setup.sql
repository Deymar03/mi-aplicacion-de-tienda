-- =====================================================================
--  TIENDA DE BARRIO · Configuración de seguridad y lógica en Supabase
-- =====================================================================
--  Cómo usarlo:
--    1. Abre tu proyecto en https://supabase.com → SQL Editor → New query.
--    2. Pega TODO este archivo y pulsa "Run". Se puede ejecutar varias veces.
--    3. Convierte a tu usuario en administrador (al final del archivo).
--
--  Qué hace:
--    · Row Level Security (RLS): cada usuario solo ve lo que le corresponde.
--    · Trigger que crea el perfil al registrarse SIEMPRE con rol 'user'
--      (nadie puede auto-asignarse el rol admin desde la app).
--    · Función `realizar_compra`: compra atómica (valida stock, descuenta
--      inventario y crea el recibo en una sola transacción).
--    · Bucket de Storage `product-images` para las fotos de productos.
--    · Realtime activado para `products` y `transactions`.
--
--  Supuestos sobre tus tablas actuales (ya existentes):
--    profiles(id, name, carnet, role)
--    products(id, nombre, categoria, descripcion, codigo_producto, marca,
--             unidad_medida, imagen_url, precio_compra, precio_venta,
--             stock, activo, created_at)
--    transactions(id, user_id, usuario_nombre, items, total, metodo_pago,
--                 subtotal, total_items, status, receipt_id, created_at)
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Función auxiliar: ¿el usuario actual es administrador?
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
-- 2. Perfil automático al registrarse (rol siempre 'user')
-- ---------------------------------------------------------------------
-- IMPORTANTE: si ya tenías un trigger sobre auth.users que crea el perfil,
-- revísalo con la consulta de abajo y elimínalo si copia el rol desde
-- los metadatos (eso permitiría que alguien se registre como admin):
--
--   select tgname from pg_trigger
--   where tgrelid = 'auth.users'::regclass and not tgisinternal;
--
--   drop trigger "nombre_del_trigger_viejo" on auth.users;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, carnet, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'carnet', ''),
    'user'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ---------------------------------------------------------------------
-- 3. Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.products     enable row level security;
alter table public.transactions enable row level security;

-- profiles: cada uno ve su perfil; el admin ve todos (para los reportes).
-- No hay políticas de insert/update/delete: nadie puede cambiar roles desde la app.
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- products: todos los usuarios con sesión leen; solo el admin modifica.
drop policy if exists "products_select" on public.products;
create policy "products_select" on public.products
  for select to authenticated
  using (true);

drop policy if exists "products_insert_admin" on public.products;
create policy "products_insert_admin" on public.products
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "products_update_admin" on public.products;
create policy "products_update_admin" on public.products
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "products_delete_admin" on public.products;
create policy "products_delete_admin" on public.products
  for delete to authenticated
  using (public.is_admin());

-- transactions: el cliente ve sus compras; el admin ve todas.
-- No hay política de insert: las compras se crean SOLO con realizar_compra().
drop policy if exists "transactions_select" on public.transactions;
create policy "transactions_select" on public.transactions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());


-- ---------------------------------------------------------------------
-- 4. Restricciones de integridad en productos
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_stock_no_negativo') then
    alter table public.products
      add constraint products_stock_no_negativo check (stock >= 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'products_precios_validos') then
    alter table public.products
      add constraint products_precios_validos
      check (precio_compra >= 0 and precio_venta >= 0) not valid;
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 5. Compras y pedidos
-- ---------------------------------------------------------------------
-- La compra (efectivo inmediato, QR con aprobación del administrador, comprobantes y
-- auditoría de productos) vive en supabase/pedidos.sql. EJECÚTALO después de este archivo.
-- (La antigua función `realizar_compra` ya no existe: permitía comprar sin aprobación.)


-- ---------------------------------------------------------------------
-- 6. Storage: bucket público para las fotos de productos
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

drop policy if exists "product_images_read" on storage.objects;
create policy "product_images_read" on storage.objects
  for select using (bucket_id = 'product-images');

drop policy if exists "product_images_insert_admin" on storage.objects;
create policy "product_images_insert_admin" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "product_images_update_admin" on storage.objects;
create policy "product_images_update_admin" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "product_images_delete_admin" on storage.objects;
create policy "product_images_delete_admin" on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-images' and public.is_admin());


-- ---------------------------------------------------------------------
-- 7. Realtime para products y transactions
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['products', 'transactions'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- ---------------------------------------------------------------------
-- 8. Crear tu administrador (ejecuta esto aparte, con TU correo)
-- ---------------------------------------------------------------------
-- update public.profiles
--    set role = 'admin'
--  where id = (select id from auth.users where email = 'tu-correo@ejemplo.com');
