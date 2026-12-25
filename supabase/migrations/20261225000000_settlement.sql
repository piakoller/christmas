-- Abrechnung nach Weihnachten: wer hat wie viel ausgegeben, was ist erstattet,
-- wie viel Budget wurde pro Person verbraucht.
-- Ab dem 25.12. ist die Überraschung vorbei: dann sehen alle alle Käufe der Saison.
-- Vorher nur Pia (Admin) und die Eltern.
-- Im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.

create or replace function private.can_see_settlement(p_season int) returns boolean
language sql stable security definer set search_path = public as $$
    select public.me() is not null and (
        current_date >= make_date(p_season, 12, 25)
        or public.is_admin()
        or exists (select 1 from public.group_members where group_name = 'Eltern' and member = public.me())
    )
$$;

create or replace function public.settlement(p_season int)
returns table (item_id uuid, item_kind text, recipient text, item_name text, claimed_by text,
               purchased boolean, actual_price numeric, reimbursed boolean)
language plpgsql stable security definer set search_path = public, private as $$
begin
    if not private.can_see_settlement(p_season) then
        raise exception 'Die Abrechnung gibt es erst nach Weihnachten';
    end if;
    return query
        select p.item_id, p.item_kind, p.recipient, p.item_name, p.claimed_by, p.purchased, p.actual_price, p.reimbursed
        from public.purchases p where p.season = p_season
        order by p.claimed_by, p.claimed_at;
end $$;
grant execute on function public.settlement(int) to authenticated;

-- "Erstattet" abhaken: der Käufer selbst, die Eltern (sie zahlen aus) oder Pia
create or replace function public.settlement_set_reimbursed(p_item uuid, p_value boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_buyer text;
begin
    select claimed_by into v_buyer from public.purchases where item_id = p_item and purchased;
    if v_buyer is null then raise exception 'Kauf nicht gefunden'; end if;
    if v_buyer <> public.me() and not public.is_admin()
       and not exists (select 1 from public.group_members where group_name = 'Eltern' and member = public.me()) then
        raise exception 'Nicht erlaubt';
    end if;
    update public.purchases set reimbursed = p_value where item_id = p_item;
end $$;
grant execute on function public.settlement_set_reimbursed(uuid, boolean) to authenticated;
