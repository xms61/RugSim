/**
 * The game stores every time in milliseconds; RugSim shows them as seconds with one decimal
 * (docs/GAME_DATA.md, "Attributes and their units").
 */
export function formatSeconds(milliseconds: number): string {
  if (!(milliseconds >= 0)) {
    throw new RangeError(`formatSeconds: expected milliseconds >= 0, got ${milliseconds}`);
  }
  const tenths = Math.round(milliseconds / 100);
  return `${(tenths / 10).toFixed(1)} s`;
}
