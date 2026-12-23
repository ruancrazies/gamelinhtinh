/** Rounds to 3 decimals: a millimetre or a millisecond, plenty for anything shown or stored. */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
