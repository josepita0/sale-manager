-- 11) Pending comanda lines of open accounts (panel "por cobrar") ---------
-- Open accounts never hold sales rows: registering (registerAccount)
-- inserts the real sales and closes the account in the same action, so
-- the pending amount only lived in the bartender's local comanda.
-- account_items mirrors those pending lines so any device (the Panel)
-- can see what is owed before payment. The comanda rewrites an
-- account's rows on every change and they are wiped when the account
-- is registered or the shift closes.

create table public.account_items (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(10, 2) not null default 0 check (unit_price >= 0),
  price_override numeric(10, 2),
  is_invitation boolean not null default false,
  vip_customer_id uuid references public.vip_customers (id) on delete set null,
  courtesy_name text check (courtesy_name is null or char_length(courtesy_name) <= 80),
  created_at timestamptz not null default now()
);

create index account_items_account_id_idx on public.account_items (account_id);
create index account_items_shift_id_idx on public.account_items (shift_id);

alter table public.account_items enable row level security;

create policy "account_items: shift bartender or encargado reads"
  on public.account_items for select to authenticated
  using (
    public.is_encargado()
    or exists (
      select 1 from public.shifts s
      where s.id = account_items.shift_id and s.bartender_id = auth.uid()
    )
  );

-- No update policy on purpose: the mirror is delete + insert, never edit.

create policy "account_items: own open shift and open account inserts"
  on public.account_items for insert to authenticated
  with check (
    exists (
      select 1 from public.shifts s
      join public.accounts a on a.id = account_items.account_id
      where s.id = account_items.shift_id
        and a.shift_id = account_items.shift_id
        and s.bartender_id = auth.uid()
        and s.status = 'open'
        and a.status = 'open'
    )
  );

create policy "account_items: own open shift deletes"
  on public.account_items for delete to authenticated
  using (
    exists (
      select 1 from public.shifts s
      where s.id = account_items.shift_id
        and s.bartender_id = auth.uid()
        and s.status = 'open'
    )
  );
