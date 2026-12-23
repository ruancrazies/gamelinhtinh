-- Giai đoạn 3: tài khoản, phiên đăng nhập, nhân vật, vật phẩm và nhật ký sự kiện chỉ ghi thêm.

create table accounts (
  id            uuid primary key default gen_random_uuid(),
  username      text not null check (char_length(username) between 3 and 32),
  password_hash text not null,
  created_at    timestamptz not null default now()
);
create unique index accounts_username_key on accounts (lower(username));

create table account_sessions (
  -- SHA-256 của token; token gốc không bao giờ được lưu.
  token_hash text primary key,
  account_id uuid not null references accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index account_sessions_account_idx on account_sessions (account_id);
create index account_sessions_expires_idx on account_sessions (expires_at);

create table characters (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references accounts (id),
  name         text not null check (char_length(name) between 2 and 24),
  level        integer not null default 1 check (level >= 1),
  exp          bigint not null default 0 check (exp >= 0),
  hp           double precision,
  mp           double precision,
  -- null cho đến lần lưu vị trí đầu tiên (nhân vật mới sinh ở điểm mặc định của shard)
  x            double precision,
  y            double precision,
  z            double precision,
  yaw          double precision not null default 0,
  loadout      jsonb not null default '[]'::jsonb,
  -- Quyền sở hữu: chỉ shard đang giữ đúng (owner_shard, epoch) mới được ghi.
  owner_shard  text,
  epoch        bigint not null default 0,
  -- Chuyển khu hai pha: khác null nghĩa là đang trên đường, chưa shard nào sở hữu.
  transfer_id  uuid,
  transfer_to  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((transfer_id is null) = (transfer_to is null)),
  check (transfer_id is null or owner_shard is null)
);
create unique index characters_name_key on characters (lower(name));
create index characters_account_idx on characters (account_id);
create index characters_owner_idx on characters (owner_shard) where owner_shard is not null;

-- Danh bạ shard: mỗi tiến trình tự ghi nhịp tim, shard im lặng quá lâu coi như đã chết.
create table shards (
  id           text primary key,
  territory    text not null,
  public_url   text not null,
  players      integer not null default 0,
  soft_cap     integer not null,
  hard_cap     integer not null,
  heartbeat_at timestamptz not null default now()
);

-- Mỗi dòng là một món (hoặc một chồng) có ID duy nhất và nằm ở ĐÚNG MỘT nơi.
create table items (
  id           uuid primary key default gen_random_uuid(),
  def_id       text not null,
  count        integer not null check (count > 0),
  loc          text not null check (loc in ('bag', 'stash', 'ground')),
  character_id uuid references characters (id),
  -- Các món rơi cùng lúc nằm chung một túi trên đất.
  sack_id      uuid,
  x            double precision,
  y            double precision,
  z            double precision,
  dropped_at   timestamptz,
  created_at   timestamptz not null default now(),
  check ((loc = 'ground') = (character_id is null)),
  check ((loc = 'ground') = (sack_id is not null)),
  check ((loc = 'ground') = (x is not null and y is not null and z is not null))
);
create index items_character_idx on items (character_id, loc) where character_id is not null;
create index items_sack_idx on items (sack_id) where sack_id is not null;

-- Khóa chống ghi lặp khi một thao tác được gửi lại sau lỗi mạng hoặc timeout.
create table applied_ops (
  op_id      uuid primary key,
  applied_at timestamptz not null default now()
);
create index applied_ops_applied_at_idx on applied_ops (applied_at);

-- Lịch sử thế giới: chỉ ghi thêm, giữ vĩnh viễn, phân vùng theo tháng.
create table event_log (
  id           bigint generated always as identity,
  occurred_at  timestamptz not null default now(),
  world_time   double precision,
  shard        text,
  kind         text not null,
  character_id uuid,
  subject_id   text,
  data         jsonb not null default '{}'::jsonb,
  primary key (id, occurred_at)
) partition by range (occurred_at);
create table event_log_default partition of event_log default;
create index event_log_kind_idx on event_log (kind, occurred_at desc);
create index event_log_character_idx on event_log (character_id, occurred_at desc) where character_id is not null;
create index event_log_subject_idx on event_log (subject_id, occurred_at desc) where subject_id is not null;

create function event_log_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'event_log is append-only';
end
$$;
create trigger event_log_no_rewrite before update or delete on event_log
  for each row execute function event_log_append_only();

-- Tạo phân vùng cho tháng chứa `at`. Bỏ qua khi phân vùng đã có hoặc tháng đó đã có dòng trong bảng mặc định.
create function ensure_event_log_partition(at timestamptz) returns text language plpgsql as $$
declare
  lo timestamptz := date_trunc('month', at at time zone 'utc') at time zone 'utc';
  hi timestamptz := (date_trunc('month', at at time zone 'utc') + interval '1 month') at time zone 'utc';
  part text := 'event_log_' || to_char(lo at time zone 'utc', 'YYYY_MM');
begin
  if to_regclass(part) is not null then
    return part;
  end if;
  if exists (select 1 from event_log_default where occurred_at >= lo and occurred_at < hi) then
    return 'event_log_default';
  end if;
  execute format('create table %I partition of event_log for values from (%L) to (%L)', part, lo, hi);
  return part;
end
$$;
