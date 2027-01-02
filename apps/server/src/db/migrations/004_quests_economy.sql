-- Quest do máy chủ sinh ra, tiền vàng, kho của người buôn và số liệu săn quái. Chỉ thêm, bản server cũ vẫn chạy được.

alter table characters add column gold bigint not null default 0 check (gold >= 0);

-- Mọi thay đổi số vàng đều có một dòng: tổng delta của một nhân vật luôn bằng characters.gold.
create table gold_ledger (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  character_id uuid not null references characters (id),
  delta        bigint not null check (delta <> 0),
  balance      bigint not null check (balance >= 0),
  reason       text not null,
  -- Mã quest hoặc mã thao tác mua bán.
  ref_id       uuid not null,
  -- Một thao tác không bao giờ trả tiền hai lần.
  unique (character_id, ref_id)
);
create function gold_ledger_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'gold_ledger is append-only';
end
$$;
create trigger gold_ledger_no_rewrite before update or delete on gold_ledger
  for each row execute function gold_ledger_append_only();

-- Mỗi lời mời là một dòng, kể cả khi bị bỏ qua: đây cũng là dữ liệu để máy chủ học về sau.
create table character_quests (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters (id),
  -- Người nhận kết quả và trả thưởng.
  giver_id     text not null,
  -- 'giver' = tới hỏi việc; còn lại là việc tự nảy ra (encounters.ts): folk, convoy, rescue, hunt, defeat, chest, trail.
  source       text not null default 'giver',
  status       text not null default 'offered'
               check (status in ('offered', 'declined', 'active', 'claimed', 'abandoned', 'expired')),
  objective    jsonb not null,
  title        text not null,
  body         text not null,
  reward       jsonb not null,
  x            double precision not null,
  z            double precision not null,
  region       text not null,
  -- Vì sao việc này được chọn và điểm của mọi lựa chọn lúc đó.
  because      jsonb not null,
  scores       jsonb not null,
  -- Thời hạn làm (giây), tính từ lúc nhận.
  seconds      integer not null check (seconds > 0),
  -- Cấp của nhân vật lúc được mời.
  level        integer not null,
  progress     integer not null default 0 check (progress >= 0),
  -- Số lần gục trong lúc làm.
  deaths       integer not null default 0 check (deaths >= 0),
  offered_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  expires_at   timestamptz,
  finished_at  timestamptz,
  -- Thao tác đã nhận thưởng, để lần gửi lại biết mình đã thành công.
  claim_op     uuid,
  check ((accepted_at is null) = (status in ('offered', 'declined'))),
  check ((expires_at is null) = (accepted_at is null)),
  check ((finished_at is null) = (status in ('offered', 'active'))),
  check ((claim_op is not null) = (status = 'claimed'))
);
create index character_quests_open_idx on character_quests (character_id, giver_id) where status in ('offered', 'active');
create index character_quests_finished_idx on character_quests (character_id, finished_at desc) where finished_at is not null;

-- Số quái bị diệt và số người bị quái giết, theo vùng và ngày (UTC).
create table hunt_stats (
  day        date not null,
  region     text not null,
  monster_id text not null,
  kills      integer not null default 0,
  deaths     integer not null default 0,
  primary key (day, region, monster_id)
);

-- Kho của người buôn tại lúc updated_at; sau đó tự trôi về mức thường ngày (economy.ts). Chưa có dòng = mức thường ngày.
create table market_stock (
  giver_id   text not null,
  item_id    text not null,
  amount     double precision not null check (amount >= 0),
  updated_at timestamptz not null default now(),
  primary key (giver_id, item_id)
);
