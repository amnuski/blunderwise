import { gradeGame, type Report } from './grade'
import type { SavedReview } from './types'

let loading: Promise<Record<string, string>> | undefined

/** Opening names by position. A failed download only costs the book labels. */
export const openings = () =>
  (loading ??= fetch('openings.json')
    .then((r) => { if (!r.ok) throw new Error(`openings.json: ${r.status}`); return r.json() })
    .catch((e) => { console.error(e); loading = undefined; return {} }))

export const bookReport = async (r: Pick<SavedReview, 'startFen' | 'moves' | 'evals'>): Promise<Report> =>
  gradeGame(r, r.evals, await openings())
