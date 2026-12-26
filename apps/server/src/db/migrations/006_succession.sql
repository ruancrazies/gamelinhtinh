-- Người kế nhiệm: người chết không sống lại, người khác thay vai trò của họ dưới mã `<mã người đầu tiên>.<đời>`.

alter table npcs add column died_at timestamptz;
-- Lúc tiếp quản; null = có mặt từ đầu.
alter table npcs add column arrived_at timestamptz;
update npcs set died_at = updated_at where status = 'dead';
