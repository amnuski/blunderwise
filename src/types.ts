export type Side = 'w' | 'b'

/** One engine line. Scores are always from White's point of view. */
export interface Line {
  cp?: number
  /** Moves until mate; positive when White is mating. */
  mate?: number
  /** Moves in UCI notation, e.g. "e2e4". */
  pv: string[]
}

export interface Eval {
  depth: number
  lines: Line[]
  /** Set when the game is over in this position, so there is nothing to search. */
  over?: 'white' | 'black' | 'draw'
}

export interface GameMeta {
  white: string
  black: string
  whiteElo?: string
  blackElo?: string
  result: string
  date?: string
  timeControl?: string
  url?: string
}

export interface Game {
  id: string
  meta: GameMeta
  startFen: string
  /** Every move in UCI notation. */
  moves: string[]
  /** Clock after each move, as written in the PGN. */
  clocks: (string | undefined)[]
  /** Which side the user played, when known. */
  me?: Side
}

export interface SavedReview extends Game {
  depth: number
  /** evals[0] is the starting position, evals[n] the position after move n. */
  evals: Eval[]
  savedAt: number
}

export type Grade =
  | 'brilliant' | 'great' | 'tricky' | 'best' | 'excellent' | 'good' | 'book' | 'forced'
  | 'inaccuracy' | 'mistake' | 'miss' | 'blunder'
