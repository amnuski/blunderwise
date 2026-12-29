/**
 * Median game accuracy at each rating, from 26,000 player-games in the Lichess
 * open database (November 2026; blitz, rapid and classical), scored with the same
 * accuracy formula as grade.ts. The first two and last two rows extend the curve
 * past the ratings where there were enough games to measure.
 */
const TYPICAL: [accuracy: number, rating: number][] = [
  [20, 100], [45, 350], [53, 500], [59, 700], [64.5, 900], [68.5, 1100], [72, 1300], [74.5, 1500],
  [76.5, 1700], [78.5, 1900], [80.5, 2100], [82.5, 2300], [84.5, 2500], [87, 2700], [92, 3000], [100, 3200],
]
/** Average rating in the same data, used when a game doesn't list ratings. */
const AVERAGE = 1550
/** Fewer moves than this say too little about how someone played. */
export const MIN_MOVES = 10

/**
 * Estimated playing strength in one game, to the nearest 10, so close performances rarely tie.
 * One game's accuracy swings widely at every level, so the estimate sits halfway
 * between the level that accuracy is typical of and the player's own rating.
 */
export function gameRating(accuracy: number | null, moves: number, elo?: string): number | null {
  if (accuracy === null || moves < MIN_MOVES) return null
  const i = Math.max(1, TYPICAL.findIndex(([a]) => accuracy <= a))
  const [[a0, r0], [a1, r1]] = [TYPICAL[i - 1], TYPICAL[i]]
  const level = r0 + (Math.max(0, accuracy - a0) / (a1 - a0)) * (r1 - r0)
  return Math.round((level + (Number(elo) || AVERAGE)) / 2 / 10) * 10
}
