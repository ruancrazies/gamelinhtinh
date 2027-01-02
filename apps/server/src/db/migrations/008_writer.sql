-- Lời thoại và chuỗi quest do mô hình ngôn ngữ viết (writer.ts). Chỉ thêm, bản server cũ vẫn chạy được.

create table writer_state (
  id         integer primary key check (id = 1),
  paused     boolean not null default false,
  -- Tiến trình đang viết giữ chỗ tới lúc này; quá hạn thì tiến trình khác được làm.
  busy_until timestamptz,
  -- Gọi lỗi thì nghỉ tới lúc này.
  rest_until timestamptz,
  last_error text,
  -- Lần gần nhất nghĩ chuỗi quest mới.
  tales_at   timestamptz
);
insert into writer_state (id) values (1);

-- Mỗi lần gọi một dòng. Ghi giá cao nhất trước khi gọi, rồi sửa thành giá thật, nên chết giữa chừng vẫn không vượt trần.
create table writer_calls (
  id            bigint generated always as identity primary key,
  called_at     timestamptz not null default now(),
  purpose       text not null check (purpose in ('lines', 'tale')),
  model         text not null,
  input_tokens  integer,
  output_tokens integer,
  cost_usd      double precision not null check (cost_usd >= 0),
  outcome       text not null default 'open'
);
create index writer_calls_called_idx on writer_calls (called_at);

create table quest_lines (
  id         bigint generated always as identity primary key,
  -- Tình huống và đối tượng, xem lineKey trong wording.ts.
  key        text not null,
  body       text not null,
  model      text not null,
  -- worn = đã cũ, nhường chỗ cho câu mới; removed = người quản trị bỏ. Giữ lại để không nhận lại câu y hệt.
  status     text not null default 'live' check (status in ('live', 'worn', 'removed')),
  created_at timestamptz not null default now(),
  unique (key, body)
);
create index quest_lines_live_idx on quest_lines (key) where status = 'live';

-- Tình huống nào hay gặp thì được viết thêm trước.
create table quest_line_wishes (
  key      text primary key,
  -- Số lần đã nói kể từ lần viết gần nhất.
  uses     bigint not null default 0,
  tried_at timestamptz
);

create table tales (
  id          uuid primary key default gen_random_uuid(),
  status      text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'withdrawn')),
  -- TalePlan trong tales.ts.
  plan        jsonb not null,
  because     text not null,
  model       text not null,
  proposed_at timestamptz not null default now(),
  decided_at  timestamptz,
  check ((status = 'proposed') = (decided_at is null))
);
create index tales_status_idx on tales (status);

alter table character_quests add column tale_id uuid references tales (id), add column tale_step integer,
  add constraint character_quests_tale_check check ((tale_id is null) = (tale_step is null));
-- Mỗi bước chỉ làm một lần.
create unique index character_quests_tale_idx on character_quests (character_id, tale_id, tale_step) where tale_id is not null and status in ('active', 'claimed');
create index character_quests_tale_stats_idx on character_quests (tale_id) where tale_id is not null;
