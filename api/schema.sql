-- The database of online play. A room is one game between two phones, and `events` is all that happened in it.
create table rooms (
  code text primary key,
  created_at timestamptz not null default now(),
  moved_at timestamptz not null default now(),
  version text not null,
  veg smallint not null,
  -- SHA-256 of the token that each phone holds.
  seat0 text not null,
  seat1 text,
  -- Whose phone may add ticks now. -1 when somebody left.
  driver smallint not null,
  last_n int not null default 1,
  over boolean not null default false
);
create index rooms_moved_at on rooms (moved_at);

create table events (
  room text not null references rooms (code) on delete cascade,
  n int not null,
  seat smallint not null,
  data text not null,
  primary key (room, n)
);
