-- Cortesía recipient snapshot: the name written at cortesía time.
-- The app stores the resolved recipient: a custom free-text name typed by
-- the bartender, or the chosen VIP customer's name when no text was typed.
-- Reports read this column directly, so a cortesía stays attributed even if
-- the VIP customer row is later deleted (sales.vip_customer_id is
-- ON DELETE SET NULL) — same snapshot philosophy as unit_price
-- and is_invitation. Nullable: a cortesía without recipient is valid and
-- shows as "Sin identificar" in reports.
alter table public.sales
  add column courtesy_name text
  check (courtesy_name is null or char_length(trim(courtesy_name)) between 1 and 80);
