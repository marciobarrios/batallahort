-- The database of online play. A room is a table for two to four phones, and `events` is all that happened there.
create table rooms (
  code text primary key,
  created_at timestamptz not null default now(),
  moved_at timestamptz not null default now(),
  version text not null,
  -- Four places each. `seats` has the SHA-256 of the token that each phone holds, and null where nobody sits.
  seats text[] not null,
  vegs smallint[] not null,
  -- Whose phone may add ticks now. -1 until the first game starts.
  driver smallint not null default -1,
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
