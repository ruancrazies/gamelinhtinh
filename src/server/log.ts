/** Structured logs: one JSON object per line on stdout, ready for `docker logs` and any log collector. */
type Level = 'info' | 'warn' | 'error';

let silent = process.env.LOG_SILENT === '1';

export function setLogSilent(value: boolean): void {
  silent = value;
}

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  if (silent) return;
  process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields })}\n`);
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
