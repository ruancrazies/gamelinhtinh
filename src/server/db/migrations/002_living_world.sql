-- Giai đoạn 5: thế giới sống. NPC quan trọng, phe, sự kiện thế giới, báo cáo từ shard và hậu quả lên nhân vật.

create table factions (
  id       text primary key,
  -- Chỉ dùng cho băng cướp: 1 = quân số ban đầu.
  strength double precision not null default 1 check (strength > 0)
);

create table world_events (
  id          uuid primary key,
  kind        text not null check (kind in ('convoy', 'rescue')),
  status      text not null default 'active' check (status in ('active', 'resolved')),
  state       jsonb not null,
  -- Shard đang diễn sự kiện chi tiết; null = các luật thô đang giữ. Đổi chủ luôn tăng version.
  owner_shard text,
  version     bigint not null default 0,
  lease_until timestamptz,
  outcome     text,
  started_at  timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status = 'resolved') = (outcome is not null)),
  check ((status = 'resolved') = (resolved_at is not null)),
  check ((owner_shard is null) = (lease_until is null)),
  check (status = 'active' or owner_shard is null)
);
create index world_events_active_idx on world_events (started_at) where status = 'active';

create table npcs (
  id           text primary key,
  name         text not null,
  faction_id   text not null references factions (id),
  status       text not null default 'alive' check (status in ('alive', 'wounded', 'captive', 'dead')),
  -- Giờ thế giới (giây) lúc hồi phục, chỉ khi bị thương.
  recovers_at  double precision,
  last_trip_at double precision not null default 0,
  -- Sự kiện đang tham gia; chủ sở hữu và version của NPC chính là của sự kiện đó.
  event_id     uuid references world_events (id),
  updated_at   timestamptz not null default now(),
  check ((status = 'wounded') = (recovers_at is not null))
);
create index npcs_event_idx on npcs (event_id) where event_id is not null;
create index npcs_faction_idx on npcs (faction_id);

-- Mỗi báo cáo kết cục được xử lý đúng một lần, dù shard gửi lại bao nhiêu lần.
create table event_reports (
  report_id   uuid primary key,
  event_id    uuid not null references world_events (id),
  shard       text not null,
  accepted    boolean not null,
  -- Phần thưởng đã tính, để trả lại y hệt khi báo cáo được gửi lặp.
  result      jsonb not null,
  received_at timestamptz not null default now()
);
create index event_reports_event_idx on event_reports (event_id);

create table character_reputation (
  character_id uuid not null references characters (id),
  faction_id   text not null references factions (id),
  score        integer not null default 0,
  primary key (character_id, faction_id)
);

create table character_flags (
  character_id uuid not null references characters (id),
  flag         text not null,
  data         jsonb not null default '{}'::jsonb,
  set_at       timestamptz not null default now(),
  primary key (character_id, flag)
);

-- Một dòng duy nhất: vừa giữ nhịp của người dẫn truyện, vừa là khóa để chỉ một tiến trình chạy mỗi lượt.
create table world_state (
  id            integer primary key check (id = 1),
  next_event_at double precision not null default 0,
  turn          bigint not null default 0
);
insert into world_state (id) values (1);
