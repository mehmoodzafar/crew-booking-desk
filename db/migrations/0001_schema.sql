-- One company, about thirty furnished flats, whole flats rented to one crew at a time.
create extension if not exists btree_gist;

create table users (
  id text primary key,
  name text not null,
  role text not null check (role in ('manager', 'desk', 'cleaning')),
  -- SHA-256 of the API access string. The string itself is never stored.
  access_hash text unique
);

create table flats (
  id text primary key,
  name text not null unique,
  area text not null,
  city text not null,
  lat double precision not null,
  lng double precision not null,
  beds integer not null check (beds between 1 and 12),
  parking integer not null check (parking >= 0),
  night_cents integer not null check (night_cents > 0),
  long_night_cents integer not null check (long_night_cents > 0 and long_night_cents <= night_cents),
  cleaning_cents integer not null check (cleaning_cents >= 0)
);

-- One row per real bed, so "one person per bed" is a key and not a promise.
create table beds (
  flat_id text not null references flats,
  bed integer not null check (bed > 0),
  primary key (flat_id, bed)
);

create table enquiries (
  id integer generated always as identity primary key,
  received_on date not null,
  body text not null check (length(body) between 1 and 4000),
  lang text not null check (lang in ('de', 'en')),
  reading jsonb not null,
  reader text not null,
  status text not null default 'open' check (status in ('open', 'booked')),
  created_at timestamptz not null default now()
);

create table offers (
  id integer generated always as identity primary key,
  enquiry_id integer not null references enquiries,
  status text not null default 'draft' check (status in ('draft', 'approved', 'superseded')),
  lang text not null check (lang in ('de', 'en')),
  request jsonb not null,
  plan jsonb not null,
  quote jsonb not null,
  letter text not null,
  created_by text not null references users,
  created_at timestamptz not null default now(),
  approved_by text references users,
  approved_at timestamptz,
  check ((status = 'approved') = (approved_by is not null and approved_at is not null))
);
create unique index one_approved_offer on offers (enquiry_id) where status = 'approved';

create table bookings (
  id integer generated always as identity primary key,
  flat_id text not null references flats,
  offer_id integer references offers,
  source text not null check (source in ('desk', 'portal')),
  label text not null,
  people integer not null check (people > 0),
  stay daterange not null check (not isempty(stay) and lower_inc(stay) and not upper_inc(stay) and not upper_inf(stay) and not lower_inf(stay)),
  created_at timestamptz not null default now(),
  -- The rule that matters most. No application code can get around it.
  constraint no_double_booking exclude using gist (flat_id with =, stay with &&)
);
create index bookings_offer on bookings (offer_id);

-- One person, one bed, one night. Invoices and city tax are sums of these rows.
create table bed_nights (
  booking_id integer not null references bookings on delete cascade,
  flat_id text not null,
  bed integer not null,
  night date not null,
  cost_centre text not null,
  net_cents integer not null check (net_cents >= 0),
  tax_rate_bp integer not null check (tax_rate_bp >= 0),
  tax_cents integer not null check (tax_cents >= 0),
  primary key (flat_id, bed, night),
  foreign key (flat_id, bed) references beds
);
create index bed_nights_booking on bed_nights (booking_id);

create table cleaning_shares (
  booking_id integer not null references bookings on delete cascade,
  cost_centre text not null,
  net_cents integer not null check (net_cents >= 0),
  primary key (booking_id, cost_centre)
);

create table cleaning_tasks (
  id integer generated always as identity primary key,
  booking_id integer not null unique references bookings on delete cascade,
  flat_id text not null references flats,
  due_on date not null,
  done_at timestamptz,
  done_by text references users
);

-- What a booking portal sent. A clash is kept and shown, never dropped and never forced in.
create table portal_events (
  flat_id text not null references flats,
  uid text not null,
  summary text not null,
  arrival date not null,
  departure date not null check (departure > arrival),
  booking_id integer references bookings on delete set null,
  clash_booking_id integer references bookings on delete set null,
  primary key (flat_id, uid)
);

create table audit_log (
  id integer generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null references users,
  action text not null,
  subject text not null,
  detail text not null default ''
);
