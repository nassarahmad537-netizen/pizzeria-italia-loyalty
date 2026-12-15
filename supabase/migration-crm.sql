-- =====================================================================
-- Pizzeria Italia Loyalty – CRM-Erweiterung (rein additiv)
-- Kundenprofile, Kundenverwaltung, Statistik, Angebote, In-App-Benachrichtigungen,
-- Geburtstage.
--
-- * Ändert/löscht KEINE bestehenden Tabellen, Spalten, Constraints, Policies
--   oder Funktionen (handle_new_loyalty_user, staff_add_loyalty_stamp,
--   staff_redeem_loyalty_reward, get_my_loyalty_dashboard, admin_manage_staff
--   bleiben unverändert).
-- * Liest bestehende Daten aus loyalty_cards, stamp_transactions, stamp_events,
--   reward_redemptions, profiles und auth.users nur lesend.
-- * Bestehende Tabellen werden spaltentolerant über to_jsonb() gelesen, damit
--   abweichende Spaltennamen keinen Fehler verursachen.
-- * Läuft in einer Transaktion: Bei einem Fehler wird nichts übernommen.
-- * Mehrfach ausführbar (idempotent).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) Shop von Pizzeria Italia festlegen
--    Automatisch: einziger Shop, sonst der Shop, dessen Daten "italia" enthalten.
--    Bei Bedarf hier die Shop-ID fest eintragen, z. B. v_override := '…uuid…';
-- ---------------------------------------------------------------------
do $$
declare
  v_override text := null;
  v text; n int;
begin
  if v_override is not null then
    v := v_override;
  else
    select count(*) into n from public.shops;
    if n = 1 then
      select to_jsonb(s)->>'id' into v from public.shops s;
    else
      select min(to_jsonb(s)->>'id'), count(*) into v, n
        from public.shops s where to_jsonb(s)::text ilike '%italia%';
      if n <> 1 then
        raise exception 'CRM: Shop von Pizzeria Italia nicht eindeutig (% Treffer). Bitte v_override in Abschnitt 0 setzen.', n;
      end if;
    end if;
  end if;
  execute format(
    'create or replace function public.crm_shop_id() returns text language sql immutable as %L',
    format('select %L::text', v));
end $$;

-- ---------------------------------------------------------------------
-- 1) Hilfsfunktionen (Rollenprüfung über die BESTEHENDE Dashboard-Funktion)
-- ---------------------------------------------------------------------
create or replace function public.crm_dash()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return '{}'::jsonb; end if;
  return coalesce(to_jsonb(public.get_my_loyalty_dashboard()), '{}'::jsonb);
exception when others then
  return '{}'::jsonb;
end $$;

create or replace function public.crm_is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((d->>'is_staff')::boolean, false) and coalesce((d->>'is_manager')::boolean, false)
  from (select public.crm_dash() d) x;
$$;

create or replace function public.crm_require_manager()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.crm_is_manager() then raise exception 'MANAGER_ACCESS_REQUIRED'; end if;
end $$;

-- Kunden-ID (loyalty_cards.customer_id) des angemeldeten Kunden in diesem Shop
create or replace function public.crm_my_customer()
returns text language plpgsql stable security definer set search_path = public as $$
declare v text; tok text;
begin
  if auth.uid() is null then return null; end if;
  select c.customer_id::text into v from public.loyalty_cards c
   where c.shop_id::text = public.crm_shop_id() and c.customer_id::text = auth.uid()::text limit 1;
  if v is null then
    tok := public.crm_dash()->'card'->>'qr_token';
    if tok is not null then
      select c.customer_id::text into v from public.loyalty_cards c
       where c.shop_id::text = public.crm_shop_id() and to_jsonb(c)->>'qr_token' = tok limit 1;
    end if;
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 2) Neue Tabellen (RLS an, keine Policies => Zugriff nur über Funktionen)
-- ---------------------------------------------------------------------
create table if not exists public.customer_preferences (
  customer_id          text primary key,
  user_id              uuid references auth.users(id) on delete cascade,
  avatar_path          text,
  birthday             date check (birthday is null or birthday > date '1900-01-01'),
  notify_stamps        boolean not null default true,
  notify_rewards       boolean not null default true,
  marketing_consent    boolean not null default false,
  marketing_consent_at timestamptz,
  updated_at           timestamptz not null default now()
);

create table if not exists public.promotions (
  id          uuid primary key default gen_random_uuid(),
  shop_id     text not null default public.crm_shop_id(),
  title       text not null check (char_length(title) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  image_path  text,
  starts_on   date,
  ends_on     date,
  active      boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table if not exists public.customer_notifications (
  id          bigint generated always as identity primary key,
  customer_id text not null,
  shop_id     text not null default public.crm_shop_id(),
  kind        text not null check (kind in ('stamp','reward','offer','account')),
  title       text not null,
  body        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists customer_notifications_customer_idx on public.customer_notifications (customer_id, created_at desc);

alter table public.customer_preferences   enable row level security;
alter table public.promotions             enable row level security;
alter table public.customer_notifications enable row level security;
revoke all on public.customer_preferences, public.promotions, public.customer_notifications from anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) Verlauf eines Kunden (Rechnungen/Stempel/Einlösungen) – nur lesend
-- ---------------------------------------------------------------------
create or replace function public.crm_history(p_customer text)
returns jsonb language sql stable security definer set search_path = public as $$
  with card as (
    select to_jsonb(c)->>'id' card_id from public.loyalty_cards c
     where c.shop_id::text = public.crm_shop_id() and c.customer_id::text = p_customer
  ), src as (
    select 'invoice' s, to_jsonb(t) j from public.stamp_transactions t
    union all select 'event', to_jsonb(e) from public.stamp_events e
    union all select 'redemption', to_jsonb(r) from public.reward_redemptions r
  ), m as (
    select s, j from src, card
     where (j->>'card_id' = card.card_id or j->>'loyalty_card_id' = card.card_id or j->>'customer_id' = p_customer)
       and coalesce(j->>'shop_id', public.crm_shop_id()) = public.crm_shop_id()
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'src', s,
      'at', coalesce(j->>'redeemed_at', j->>'purchased_at', j->>'occurred_at', j->>'created_at'),
      'invoice', coalesce(j->>'invoice_number', j->>'invoice_no'),
      'amount', coalesce(j->>'invoice_amount', j->>'amount_eur', j->>'total'),
      'type', coalesce(j->>'event_type', j->>'type', j->>'kind', j->>'action', j->>'purchase_type'),
      'delta', coalesce(j->>'delta', j->>'stamp_delta', j->>'stamps', j->>'change', j->>'stamps_added')
    ) order by coalesce(j->>'redeemed_at', j->>'purchased_at', j->>'occurred_at', j->>'created_at') desc nulls last), '[]'::jsonb)
  from m;
$$;

-- Kurzprofil (für Manager und Kunde)
create or replace function public.crm_customer_summary(p_customer text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'customer_id', c.customer_id::text,
    'name', coalesce(nullif(pj->>'full_name',''), nullif(pj->>'name',''), u.raw_user_meta_data->>'full_name', ''),
    'email', coalesce(u.email, pj->>'email'),
    'registered_at', coalesce(u.created_at::text, pj->>'created_at', to_jsonb(c)->>'created_at'),
    'stamp_count', least(6, greatest(0, coalesce((to_jsonb(c)->>'stamp_count')::numeric, 0)))::int,
    'avatar_path', p.avatar_path,
    'birthday', p.birthday,
    'notify_stamps', coalesce(p.notify_stamps, true),
    'notify_rewards', coalesce(p.notify_rewards, true),
    'marketing_consent', coalesce(p.marketing_consent, false),
    'marketing_consent_at', p.marketing_consent_at
  )
  from public.loyalty_cards c
  left join auth.users u on u.id::text = c.customer_id::text
  left join lateral (select to_jsonb(x) pj from public.profiles x
                      where to_jsonb(x)->>'id' = c.customer_id::text or to_jsonb(x)->>'user_id' = c.customer_id::text
                      limit 1) pr on true
  left join public.customer_preferences p on p.customer_id = c.customer_id::text
  where c.shop_id::text = public.crm_shop_id() and c.customer_id::text = p_customer
  limit 1;
$$;

-- ---------------------------------------------------------------------
-- 4) Kunden-Funktionen (nur eigene Daten)
-- ---------------------------------------------------------------------
create or replace function public.get_my_profile()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v text := public.crm_my_customer();
begin
  if v is null then return null; end if;
  return public.crm_customer_summary(v) || jsonb_build_object('user_id', auth.uid());
end $$;

create or replace function public.update_my_profile(
  p_birthday date, p_notify_stamps boolean, p_notify_rewards boolean, p_marketing_consent boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := public.crm_my_customer();
begin
  if v is null then raise exception 'CARD_NOT_FOUND'; end if;
  if p_birthday is not null and (p_birthday > current_date or p_birthday < date '1900-01-02') then
    raise exception 'INVALID_BIRTHDAY';
  end if;
  insert into public.customer_preferences as cp
    (customer_id, user_id, birthday, notify_stamps, notify_rewards, marketing_consent, marketing_consent_at)
  values (v, auth.uid(), p_birthday, coalesce(p_notify_stamps, true), coalesce(p_notify_rewards, true),
          coalesce(p_marketing_consent, false), case when coalesce(p_marketing_consent, false) then now() end)
  on conflict (customer_id) do update set
    birthday = excluded.birthday,
    notify_stamps = excluded.notify_stamps,
    notify_rewards = excluded.notify_rewards,
    marketing_consent_at = case when cp.marketing_consent is distinct from excluded.marketing_consent
                                then now() else cp.marketing_consent_at end,
    marketing_consent = excluded.marketing_consent,
    updated_at = now();
  return public.get_my_profile();
end $$;

create or replace function public.set_my_avatar(p_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := public.crm_my_customer();
begin
  if v is null then raise exception 'CARD_NOT_FOUND'; end if;
  if p_path is not null and (p_path not like auth.uid()::text || '/%' or p_path like '%..%') then
    raise exception 'INVALID_AVATAR_PATH';
  end if;
  insert into public.customer_preferences as cp (customer_id, user_id, avatar_path)
  values (v, auth.uid(), p_path)
  on conflict (customer_id) do update set avatar_path = excluded.avatar_path, updated_at = now();
  return public.get_my_profile();
end $$;

create or replace function public.get_my_history()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v text := public.crm_my_customer();
begin
  if v is null then return '[]'::jsonb; end if;
  return public.crm_history(v);
end $$;

create or replace function public.get_my_notifications()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v text := public.crm_my_customer();
begin
  if v is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(n) - 'customer_id' - 'shop_id' order by n.created_at desc)
                   from (select * from public.customer_notifications
                          where customer_id = v and shop_id = public.crm_shop_id()
                          order by created_at desc limit 30) n), '[]'::jsonb);
end $$;

create or replace function public.mark_my_notifications_read()
returns void language plpgsql security definer set search_path = public as $$
declare v text := public.crm_my_customer();
begin
  if v is null then return; end if;
  update public.customer_notifications set read_at = now()
   where customer_id = v and shop_id = public.crm_shop_id() and read_at is null;
end $$;

create or replace function public.get_active_promotions()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'description', description,
           'image_path', image_path, 'starts_on', starts_on, 'ends_on', ends_on) order by starts_on desc nulls last, created_at desc), '[]'::jsonb)
  from public.promotions
  where auth.uid() is not null and shop_id = public.crm_shop_id() and active
    and (starts_on is null or starts_on <= current_date)
    and (ends_on is null or ends_on >= current_date);
$$;

-- ---------------------------------------------------------------------
-- 5) Manager-Funktionen (Rollenprüfung serverseitig)
-- ---------------------------------------------------------------------
create or replace function public.manager_list_customers()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_shop text := public.crm_shop_id(); v_src text; v_result jsonb;
begin
  perform public.crm_require_manager();
  -- Stempelquelle: stamp_transactions, falls dort Einträge existieren, sonst stamp_events
  v_src := case when exists (select 1 from public.stamp_transactions) then 'invoice' else 'event' end;

  with cards as (
    select c.customer_id::text cust, to_jsonb(c) cj from public.loyalty_cards c where c.shop_id::text = v_shop
  ), src as (
    select 'invoice' s, to_jsonb(t) j from public.stamp_transactions t
    union all select 'event', to_jsonb(e) from public.stamp_events e
    union all select 'redemption', to_jsonb(rr) from public.reward_redemptions rr
  ), link as (
    select k.cust, s.s,
           coalesce(s.j->>'redeemed_at', s.j->>'purchased_at', s.j->>'occurred_at', s.j->>'created_at')::timestamptz as ts,
           coalesce(s.j->>'event_type', s.j->>'type', s.j->>'kind', s.j->>'action', '') typ,
           coalesce(s.j->>'delta', s.j->>'stamp_delta', s.j->>'stamps', s.j->>'change', s.j->>'stamps_added', '1') dlt
    from src s join cards k
      on (s.j->>'card_id' = k.cj->>'id' or s.j->>'loyalty_card_id' = k.cj->>'id' or s.j->>'customer_id' = k.cust)
    where coalesce(s.j->>'shop_id', v_shop) = v_shop
  ), agg as (
    select cust,
      count(*) filter (where s = v_src and dlt not like '-%' and typ !~* 'redeem|reset|reward') visits,
      count(*) filter (where s = v_src and dlt not like '-%' and typ !~* 'redeem|reset|reward'
                         and ts >= now() - interval '90 days') visits_90d,
      max(ts) filter (where s = v_src and dlt not like '-%' and typ !~* 'redeem|reset|reward') last_visit,
      count(*) filter (where s = 'redemption') redeemed
    from link group by cust
  )
  select coalesce(jsonb_agg(public.crm_customer_summary(k.cust) || jsonb_build_object(
           'visits', coalesce(a.visits, 0), 'visits_90d', coalesce(a.visits_90d, 0),
           'last_visit', a.last_visit, 'redeemed', coalesce(a.redeemed, 0))), '[]'::jsonb)
    into v_result
  from cards k left join agg a on a.cust = k.cust;
  return v_result;
end $$;

create or replace function public.manager_get_customer(p_customer_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb;
begin
  perform public.crm_require_manager();
  s := public.crm_customer_summary(p_customer_id);
  if s is null then raise exception 'CARD_NOT_FOUND'; end if;
  return s || jsonb_build_object('history', public.crm_history(p_customer_id));
end $$;

create or replace function public.manager_list_promotions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.crm_require_manager();
  return coalesce((select jsonb_agg(to_jsonb(p) - 'shop_id' - 'created_by' order by p.created_at desc)
                   from public.promotions p where p.shop_id = public.crm_shop_id()), '[]'::jsonb);
end $$;

create or replace function public.manager_save_promotion(
  p_id uuid, p_title text, p_description text, p_image_path text,
  p_starts_on date, p_ends_on date, p_active boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  perform public.crm_require_manager();
  if coalesce(trim(p_title), '') = '' then raise exception 'TITLE_REQUIRED'; end if;
  if p_image_path is not null and p_image_path like '%..%' then raise exception 'INVALID_IMAGE_PATH'; end if;
  if p_id is null then
    insert into public.promotions (title, description, image_path, starts_on, ends_on, active)
    values (trim(p_title), nullif(trim(p_description), ''), p_image_path, p_starts_on, p_ends_on, coalesce(p_active, false))
    returning id into v;
  else
    update public.promotions set title = trim(p_title), description = nullif(trim(p_description), ''),
           image_path = p_image_path, starts_on = p_starts_on, ends_on = p_ends_on,
           active = coalesce(p_active, false), updated_at = now()
     where id = p_id and shop_id = public.crm_shop_id()
    returning id into v;
    if v is null then raise exception 'PROMOTION_NOT_FOUND'; end if;
  end if;
  return v;
end $$;

create or replace function public.manager_delete_promotion(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.crm_require_manager();
  delete from public.promotions where id = p_id and shop_id = public.crm_shop_id();
end $$;

create or replace function public.manager_delete_expired_promotions()
returns integer language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.crm_require_manager();
  delete from public.promotions where shop_id = public.crm_shop_id() and ends_on < current_date;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 6) In-App-Benachrichtigungen (Trigger blockieren NIE Stempel/Einlösung)
-- ---------------------------------------------------------------------
create or replace function public.crm_card_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare o numeric; n numeric; p public.customer_preferences;
begin
  begin
    if new.shop_id::text <> public.crm_shop_id() then return new; end if;
    o := coalesce((to_jsonb(old)->>'stamp_count')::numeric, 0);
    n := coalesce((to_jsonb(new)->>'stamp_count')::numeric, 0);
    if n = o then return new; end if;
    select * into p from public.customer_preferences where customer_id = new.customer_id::text;
    if n > o and coalesce(p.notify_stamps, true) then
      insert into public.customer_notifications (customer_id, kind, title, body)
      values (new.customer_id::text, 'stamp', 'Neuer Stempel', format('Du hast jetzt %s von 6 Stempeln.', least(n, 6)));
    end if;
    if n >= 6 and o < 6 and coalesce(p.notify_rewards, true) then
      insert into public.customer_notifications (customer_id, kind, title, body)
      values (new.customer_id::text, 'reward', 'Belohnung verfügbar!', 'Deine Pizza nach Wahl + Softdrink ist bereit. Zeige beim nächsten Besuch deinen QR-Code.');
    end if;
    if n < o and o >= 6 then
      insert into public.customer_notifications (customer_id, kind, title, body)
      values (new.customer_id::text, 'account', 'Belohnung eingelöst', 'Guten Appetit! Deine Karte startet wieder bei 0 von 6.');
    end if;
  exception when others then
    null; -- Benachrichtigung ist optional; der Stempelvorgang läuft immer weiter
  end;
  return new;
end $$;

drop trigger if exists crm_card_notify on public.loyalty_cards; -- nur der eigene, neue Trigger
create trigger crm_card_notify after update on public.loyalty_cards
  for each row execute function public.crm_card_notify();

create or replace function public.crm_promo_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.active and (tg_op = 'INSERT' or not old.active)
       and (new.starts_on is null or new.starts_on <= current_date + 30)
       and (new.ends_on is null or new.ends_on >= current_date) then
      -- Werbung nur an Kunden mit ausdrücklicher Einwilligung
      insert into public.customer_notifications (customer_id, shop_id, kind, title, body)
      select p.customer_id, new.shop_id, 'offer', 'Neues Angebot: ' || new.title, left(coalesce(new.description, ''), 200)
        from public.customer_preferences p
        join public.loyalty_cards c on c.customer_id::text = p.customer_id and c.shop_id::text = new.shop_id
       where p.marketing_consent;
    end if;
  exception when others then null;
  end;
  return new;
end $$;

drop trigger if exists crm_promo_notify on public.promotions;
create trigger crm_promo_notify after insert or update on public.promotions
  for each row execute function public.crm_promo_notify();

-- ---------------------------------------------------------------------
-- 7) Rechte: anon darf nichts, intern bleibt intern
-- ---------------------------------------------------------------------
revoke all on function
  public.crm_shop_id(), public.crm_dash(), public.crm_is_manager(), public.crm_require_manager(),
  public.crm_my_customer(), public.crm_history(text), public.crm_customer_summary(text),
  public.crm_card_notify(), public.crm_promo_notify(),
  public.get_my_profile(), public.update_my_profile(date, boolean, boolean, boolean), public.set_my_avatar(text),
  public.get_my_history(), public.get_my_notifications(), public.mark_my_notifications_read(), public.get_active_promotions(),
  public.manager_list_customers(), public.manager_get_customer(text), public.manager_list_promotions(),
  public.manager_save_promotion(uuid, text, text, text, date, date, boolean), public.manager_delete_promotion(uuid),
  public.manager_delete_expired_promotions()
from public, anon;

revoke all on function
  public.crm_dash(), public.crm_require_manager(), public.crm_my_customer(), public.crm_history(text),
  public.crm_customer_summary(text), public.crm_card_notify(), public.crm_promo_notify()
from authenticated;

grant execute on function
  public.crm_shop_id(), public.crm_is_manager(),
  public.get_my_profile(), public.update_my_profile(date, boolean, boolean, boolean), public.set_my_avatar(text),
  public.get_my_history(), public.get_my_notifications(), public.mark_my_notifications_read(), public.get_active_promotions(),
  public.manager_list_customers(), public.manager_get_customer(text), public.manager_list_promotions(),
  public.manager_save_promotion(uuid, text, text, text, date, date, boolean), public.manager_delete_promotion(uuid),
  public.manager_delete_expired_promotions()
to authenticated;

-- ---------------------------------------------------------------------
-- 8) Storage: private Kundenfotos, öffentliche Angebotsbilder (kostenlos)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-avatars', 'customer-avatars', false, 2097152, array['image/jpeg','image/png','image/webp']),
       ('promotion-images', 'promotion-images', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_avatars_select') then
    create policy crm_avatars_select on storage.objects for select to authenticated
      using (bucket_id = 'customer-avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.crm_is_manager()));
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_avatars_insert') then
    create policy crm_avatars_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'customer-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_avatars_update') then
    create policy crm_avatars_update on storage.objects for update to authenticated
      using (bucket_id = 'customer-avatars' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'customer-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_avatars_delete') then
    create policy crm_avatars_delete on storage.objects for delete to authenticated
      using (bucket_id = 'customer-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_promo_write') then
    create policy crm_promo_write on storage.objects for insert to authenticated
      with check (bucket_id = 'promotion-images' and public.crm_is_manager());
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_promo_update') then
    create policy crm_promo_update on storage.objects for update to authenticated
      using (bucket_id = 'promotion-images' and public.crm_is_manager())
      with check (bucket_id = 'promotion-images' and public.crm_is_manager());
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='crm_promo_delete') then
    create policy crm_promo_delete on storage.objects for delete to authenticated
      using (bucket_id = 'promotion-images' and public.crm_is_manager());
  end if;
end $$;

commit;

-- ---------------------------------------------------------------------
-- Prüfung nach der Ausführung (nur lesend):
--   select public.crm_shop_id();                       -- Shop-ID von Pizzeria Italia
--   select count(*) from public.loyalty_cards;         -- unverändert wie vorher
--   select id, public, file_size_limit from storage.buckets
--    where id in ('customer-avatars','promotion-images');
-- ---------------------------------------------------------------------
