-- Máy chủ tự chỉnh quest theo kết quả thật (tuning.ts). Chỉ thêm, bản server cũ vẫn chạy được.

-- Bản chỉnh mới nhất mà shard biết lúc sinh ra lời mời: kết quả của lời mời cũ không được dùng để chỉnh tiếp.
alter table character_quests add column tuning_revision bigint not null default 0;
create index character_quests_offered_idx on character_quests (offered_at);

-- Khóa dòng này trước khi đổi bất cứ con số nào, nên các bản chỉnh luôn nối tiếp nhau.
create table tuning_state (
  id         integer primary key check (id = 1),
  -- Người quản trị tạm dừng việc tự học.
  paused     boolean not null default false,
  learned_at timestamptz
);
insert into tuning_state (id) values (1);

-- Giá trị đang dùng. Chưa có dòng = mức mặc định.
create table quest_tuning (
  key        text primary key,
  value      double precision not null,
  -- Khóa = máy chủ không tự đổi nữa.
  locked     boolean not null default false,
  -- Lần đổi giá trị gần nhất.
  revision   bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table quest_tuning_log (
  revision   bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  author     text not null check (author in ('server', 'admin')),
  action     text not null check (action in ('learn', 'reset', 'revert', 'lock', 'unlock', 'pause', 'resume')),
  key        text,
  before     double precision,
  after      double precision,
  because    text not null,
  evidence   jsonb,
  -- Chỉ những việc đổi giá trị mới có before và after.
  check ((after is not null) = (action in ('learn', 'reset', 'revert'))),
  check ((before is null) = (after is null)),
  check (after is null or key is not null)
);
create function quest_tuning_log_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'quest_tuning_log is append-only';
end
$$;
create trigger quest_tuning_log_no_rewrite before update or delete on quest_tuning_log
  for each row execute function quest_tuning_log_append_only();
