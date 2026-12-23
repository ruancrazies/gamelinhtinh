/** Day and night from the world clock (tạm: length and hours are not fixed in the GDD). */
export const DAY_SECONDS = 48 * 60;

/** Hour of day, 0..24, at a world time in seconds. */
export function hourAt(worldTimeSeconds: number): number {
  const day = worldTimeSeconds / DAY_SECONDS;
  return (day - Math.floor(day)) * 24;
}

export function isNightAt(worldTimeSeconds: number): boolean {
  const h = hourAt(worldTimeSeconds);
  return h < 5 || h >= 20;
}
