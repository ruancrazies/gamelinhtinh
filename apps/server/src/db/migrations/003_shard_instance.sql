-- Giai đoạn 6: phân biệt hai tiến trình cùng tên shard. Tiến trình khởi động sau giữ dòng này, tiến trình cũ tự dừng.
alter table shards add column instance uuid not null default gen_random_uuid();
create index shards_territory_idx on shards (territory);
