/** Prometheus text exposition of a running shard (`apps/server/src/metrics.ts`). */
import type { GameServer } from './gameServer.ts';

export function renderMetrics(server: GameServer): string {
  const m = server.getMetrics();
  const mem = process.memoryUsage();
  const shard = JSON.stringify(server.config.shardId);
  const rows: Array<[name: string, type: 'gauge' | 'counter', help: string, value: number]> = [
    ['game_tick_p50_ms', 'gauge', 'Tick duration p50 over the last minute', m.tickP50Ms],
    ['game_tick_p99_ms', 'gauge', 'Tick duration p99 over the last minute', m.tickP99Ms],
    ['game_tick_max_ms', 'gauge', 'Longest tick over the last minute', m.tickMaxMs],
    ['game_ticks_total', 'counter', 'Simulation ticks since start', m.tickCount],
    ['game_players', 'gauge', 'Connected players', m.activePlayers],
    ['game_players_max', 'gauge', 'Hard player limit', server.config.maxPlayers],
    ['game_monsters', 'gauge', 'Living monsters', m.activeMonsters],
    ['game_sacks', 'gauge', 'Item sacks lying on the ground', server.inventory.sackCount],
    ['game_world_events', 'gauge', 'World events played in detail here', server.worldEvents?.liveCount ?? 0],
    ['game_transfers_total', 'counter', 'Characters handed to other shards', server.travel.departures],
    ['game_sent_bytes_total', 'counter', 'Bytes sent to clients', m.totalBytesSent],
    ['game_db_queue_depth', 'gauge', 'Database writes waiting or running', server.queue.depth],
    ['game_db_write_ms', 'gauge', 'Duration of the last database write', server.queue.lastLatencyMs],
    ['game_db_failures_total', 'counter', 'Database writes given up on', server.queue.failures],
    ['process_resident_memory_bytes', 'gauge', 'Resident memory', mem.rss],
    ['process_heap_used_bytes', 'gauge', 'Used JavaScript heap', mem.heapUsed],
    ['process_uptime_seconds', 'gauge', 'Seconds since start', process.uptime()],
  ];
  return rows.map(([name, type, help, value]) => `# HELP ${name} ${help}\n# TYPE ${name} ${type}\n${name}{shard=${shard}} ${value}\n`).join('');
}
