-- The audit list can only grow.
create function refuse_audit_change() returns trigger language plpgsql as $$
begin
  raise exception 'audit entries cannot be changed' using errcode = 'CBD01';
end $$;
create trigger audit_append_only before update or delete on audit_log
  for each row execute function refuse_audit_change();
create trigger audit_no_truncate before truncate on audit_log
  for each statement execute function refuse_audit_change();

-- An approved offer is what the customer was promised. It stays as it is.
create function keep_approved_offer() returns trigger language plpgsql as $$
begin
  if old.status = 'approved' then
    raise exception 'an approved offer cannot be changed' using errcode = 'CBD02';
  end if;
  return new;
end $$;
create trigger offers_keep_approved before update or delete on offers
  for each row execute function keep_approved_offer();

-- A bed for one night must lie inside the stay of its own booking and in the same flat.
create function bed_night_inside_stay() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.flat_id = new.flat_id and b.stay @> new.night) then
    raise exception 'bed night outside its booking' using errcode = 'CBD03';
  end if;
  return new;
end $$;
create trigger bed_nights_inside_stay before insert or update on bed_nights
  for each row execute function bed_night_inside_stay();

-- Everything one monthly invoice needs, before VAT. Cleaning belongs to the month of the last night.
create view invoice_rows as
with nights as (
  select b.offer_id, to_char(n.night, 'YYYY-MM') as month, n.cost_centre,
         count(*)::int as bed_nights, sum(n.net_cents)::int as lodging_cents, 0 as cleaning_cents, sum(n.tax_cents)::int as tax_cents
  from bed_nights n join bookings b on b.id = n.booking_id
  group by 1, 2, 3
), cleaning as (
  select b.offer_id, to_char(upper(b.stay) - 1, 'YYYY-MM') as month, c.cost_centre,
         0 as bed_nights, 0 as lodging_cents, sum(c.net_cents)::int as cleaning_cents, 0 as tax_cents
  from cleaning_shares c join bookings b on b.id = c.booking_id
  group by 1, 2, 3
)
select offer_id, month, cost_centre, sum(bed_nights)::int as bed_nights, sum(lodging_cents)::int as lodging_cents,
       sum(cleaning_cents)::int as cleaning_cents, sum(tax_cents)::int as tax_cents
from (select * from nights union all select * from cleaning) as parts
group by offer_id, month, cost_centre;
