-- Abrechnung: Geschenke an die Eltern (Gruppe "Eltern") gehören nicht in die Abrechnung –
-- sie sind ein Geschenk der Kinder, werden nicht von den Eltern erstattet, und Dieter und Gudrun
-- sollen ihren Preis nicht sehen.
-- Im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.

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
        from public.purchases p
        where p.season = p_season and p.recipient <> 'Eltern'
        order by p.claimed_by, p.claimed_at;
end $$;
grant execute on function public.settlement(int) to authenticated;
