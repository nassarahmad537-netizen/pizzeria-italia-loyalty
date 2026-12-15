-- =====================================================================
-- Pizzeria Italia Loyalty – Verwaltungs-Erweiterung (rein additiv, nur lesend)
-- Für das Management-Dashboard (admin.html): Aktivitätsprotokoll, Berichte,
-- Kampagnen-Statistik.
--
-- * Legt KEINE Tabellen, Spalten, Trigger, Policies oder Buckets an.
-- * Ändert/löscht KEINE bestehenden Objekte oder Daten.
-- * Zwei neue Funktionen, beide NUR LESEND und nur für Manager
--   (Prüfung über die bestehende public.crm_require_manager()).
-- * Voraussetzung: migration-crm.sql wurde bereits ausgeführt.
-- * Mehrfach ausführbar (idempotent), läuft in einer Transaktion.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) Aktivitätsprotokoll des Shops in einem Zeitraum
--    Quellen (nur lesend): stamp_transactions, stamp_events, reward_redemptions,
--    customer_notifications (kind = 'reward' = Belohnung erreicht).
--    Spaltentolerant über to_jsonb(), wie in migration-crm.sql.
-- ---------------------------------------------------------------------
create or replace function public.manager_activity(
  p_from timestamptz default null, p_to timestamptz default null, p_limit integer default 3000)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_shop text := public.crm_shop_id();
  v_from timestamptz := coalesce(p_from, now() - interval '90 days');
  v_to   timestamptz := coalesce(p_to, now());
  v_lim  int := least(greatest(coalesce(p_limit, 3000), 1), 10000);
  v_src  text;
  v_events jsonb;
begin
  perform public.crm_require_manager();
  -- gleiche Regel wie manager_list_customers: Rechnungen, falls vorhanden, sonst Kartenereignisse
  v_src := case when exists (select 1 from public.stamp_transactions) then 'invoice' else 'event' end;

  with cards as (
    select c.customer_id::text cust, to_jsonb(c)->>'id' card_id
      from public.loyalty_cards c where c.shop_id::text = v_shop
  ), src as (
    select 'invoice' s, to_jsonb(t) j from public.stamp_transactions t
    union all select 'event', to_jsonb(e) from public.stamp_events e
    union all select 'redemption', to_jsonb(r) from public.reward_redemptions r
    union all select 'reward_ready', to_jsonb(n) from public.customer_notifications n
     where n.kind = 'reward' and n.shop_id = v_shop
  ), link as (
    select k.cust, s.s, s.j,
           coalesce(s.j->>'redeemed_at', s.j->>'purchased_at', s.j->>'occurred_at', s.j->>'created_at')::timestamptz ts
      from src s join cards k
        on (s.j->>'card_id' = k.card_id or s.j->>'loyalty_card_id' = k.card_id or s.j->>'customer_id' = k.cust)
     where coalesce(s.j->>'shop_id', v_shop) = v_shop
  ), win as (
    select * from link where ts >= v_from and ts <= v_to order by ts desc limit v_lim
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'src', s,
           'at', ts,
           'customer_id', cust,
           'invoice', coalesce(j->>'invoice_number', j->>'invoice_no'),
           'amount', coalesce(j->>'invoice_amount', j->>'amount_eur', j->>'total'),
           'type', coalesce(j->>'event_type', j->>'type', j->>'action', j->>'purchase_type'),
           'delta', coalesce(j->>'delta', j->>'stamp_delta', j->>'stamps', j->>'change', j->>'stamps_added'),
           'staff', coalesce(j->>'staff_id', j->>'staff_user_id', j->>'created_by', j->>'performed_by',
                             j->>'actor_id', j->>'redeemed_by', j->>'added_by')
         ) order by ts desc), '[]'::jsonb)
    into v_events
    from win;

  return jsonb_build_object('stamp_source', v_src, 'from', v_from, 'to', v_to,
                            'limit', v_lim, 'events', v_events);
end $$;

-- ---------------------------------------------------------------------
-- 2) Statistik der In-App-Nachrichten an Kunden (Kampagnen-Erfolg)
--    Gruppiert nach Art und Titel: gesendet, gelesen, erster/letzter Versand.
-- ---------------------------------------------------------------------
create or replace function public.manager_notification_stats(
  p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.crm_require_manager();
  return coalesce((
    select jsonb_agg(jsonb_build_object('kind', kind, 'title', title, 'sent', sent, 'read', rd,
                                        'first_at', f, 'last_at', l) order by l desc)
      from (select kind, title, count(*) sent, count(read_at) rd, min(created_at) f, max(created_at) l
              from public.customer_notifications
             where shop_id = public.crm_shop_id()
               and created_at >= coalesce(p_from, '-infinity'::timestamptz)
               and created_at <= coalesce(p_to, 'infinity'::timestamptz)
             group by kind, title) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- 3) Rechte: nur angemeldete Nutzer dürfen aufrufen, die Funktion selbst
--    prüft die Managerrolle. anon/public erhalten nichts.
-- ---------------------------------------------------------------------
revoke all on function public.manager_activity(timestamptz, timestamptz, integer),
                       public.manager_notification_stats(timestamptz, timestamptz)
  from public, anon;
grant execute on function public.manager_activity(timestamptz, timestamptz, integer),
                          public.manager_notification_stats(timestamptz, timestamptz)
  to authenticated;

commit;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Rückgängig machen (ohne Auswirkung auf Daten):
--   drop function public.manager_activity(timestamptz, timestamptz, integer);
--   drop function public.manager_notification_stats(timestamptz, timestamptz);
-- ---------------------------------------------------------------------
