import { accuracyOf } from './grade'
import { mergeReviews, reviews, type Merged } from './store'
import type { Eval, Line, SavedReview } from './types'

/** Every saved review as the text of a file. */
export const exportReviews = () => JSON.stringify({ app: 'blunderwise', version: 1, reviews: reviews() })

export interface Imported extends Merged {
  /** Entries in the file that were damaged and left out. */
  damaged: number
}

/** Adds the reviews in a file to the saved ones. Returns null when it isn't a Blunderwise file. */
export function importReviews(text: string): Imported | null {
  let data: any
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (data?.app !== 'blunderwise' || !Array.isArray(data.reviews)) return null
  const good = (data.reviews as unknown[]).map(clean).filter((r) => r !== null)
  return { ...mergeReviews(good), damaged: data.reviews.length - good.length }
}

const text = (v: unknown) => (typeof v === 'string' ? v : undefined)
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const isMove = (v: unknown): v is string => typeof v === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(v)

/**
 * A file can be cut short or edited by hand, and one bad review would stop the whole list from
 * showing. So only the fields we know are copied, and the game has to play through.
 */
export function clean(raw: any): SavedReview | null {
  try {
    const { id, startFen, moves, meta } = raw
    const depth = number(raw.depth), savedAt = number(raw.savedAt)
    if (!/^\w+$/.test(text(id) ?? '') || !text(startFen) || !depth || !savedAt) return null
    if (!moves.length || !moves.every(isMove) || raw.evals.length !== moves.length + 1) return null
    const url = text(meta.url)
    const review: SavedReview = {
      id, startFen, moves, depth, savedAt,
      me: raw.me === 'w' || raw.me === 'b' ? raw.me : undefined,
      clocks: moves.map((_: string, i: number) => text(raw.clocks?.[i])),
      evals: raw.evals.map(cleanEval),
      meta: {
        white: text(meta.white) || 'White', black: text(meta.black) || 'Black',
        whiteElo: text(meta.whiteElo), blackElo: text(meta.blackElo),
        result: text(meta.result) ?? '', date: text(meta.date), timeControl: text(meta.timeControl),
        url: url && /^https:\/\//.test(url) ? url : undefined,
      },
    }
    accuracyOf(review, review.evals) // throws on a move that can't be played
    return review
  } catch {
    return null
  }
}

function cleanEval(raw: any): Eval {
  const over = ['white', 'black', 'draw'].includes(raw.over) ? raw.over as Eval['over'] : undefined
  const lines = raw.lines.map((line: any): Line => {
    const cp = number(line.cp), mate = number(line.mate)
    if ((cp ?? mate) === undefined || !line.pv.every(isMove)) throw new Error('damaged line')
    return { cp, mate, pv: line.pv }
  })
  if (!over && !lines[0]?.pv.length) throw new Error('damaged position')
  return { depth: number(raw.depth) ?? 0, lines, over }
}
