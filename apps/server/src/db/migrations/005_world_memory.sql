-- Trí nhớ thế giới: trại cướp là một loại sự kiện, quest gắn với sự kiện có thể thất bại. Chỉ nới điều kiện, không đổi dữ liệu cũ.

alter table world_events drop constraint world_events_kind_check;
alter table world_events add constraint world_events_kind_check check (kind in ('convoy', 'rescue', 'camp'));
-- Tìm các sự kiện vừa kết thúc để tính đường nào hay bị cướp.
create index world_events_resolved_idx on world_events (resolved_at) where status = 'resolved';

-- 'failed' = sự kiện kết thúc xấu hoặc người nhận không góp sức; không tính là thất hứa.
alter table character_quests drop constraint character_quests_status_check;
alter table character_quests add constraint character_quests_status_check
  check (status in ('offered', 'declined', 'active', 'claimed', 'abandoned', 'expired', 'failed'));
create index character_quests_event_idx on character_quests ((objective ->> 'eventId')) where status = 'active' and objective ->> 'kind' = 'event';
