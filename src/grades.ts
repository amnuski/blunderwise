import type { Grade } from './types'

interface Look { label: string; many: string; color: string; ink: string; glyph: string }

const text = (t: string) =>
  `<text x="50" y="${t.length > 1 ? 69 : 71}" text-anchor="middle" font-size="${t.length > 1 ? 54 : 62}" font-weight="900" font-family="'Red Hat Display Variable',sans-serif" fill="currentColor">${t}</text>`
const stroke = (d: string) =>
  `<path d="${d}" fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`

const NAVY = '#14213D'
const WHITE = '#FFFFFF'

export const GRADES: Record<Grade, Look> = {
  brilliant: { label: 'Brilliant', many: 'Brilliant', color: '#0E8C88', ink: WHITE, glyph: text('!!') },
  great: { label: 'Great move', many: 'Great', color: '#3F74C9', ink: WHITE, glyph: text('!') },
  tricky: { label: 'Tricky move', many: 'Tricky', color: '#8657B8', ink: WHITE, glyph: text('!?') },
  book: {
    label: 'Book move', many: 'Book', color: '#8F6B47', ink: WHITE,
    glyph: '<path fill="currentColor" d="M47 34c-7-6-17-7-26-6v40c9-1 19 0 26 6zM53 34c7-6 17-7 26-6v40c-9-1-19 0-26 6z"/>',
  },
  best: {
    label: 'Best move', many: 'Best', color: '#4B8A32', ink: WHITE,
    glyph: '<path fill="currentColor" d="M50 20l9.2 19.4 21.3 2.8-15.6 14.8 3.9 21.1L50 67.8 31.2 78.1l3.9-21.1-15.6-14.8 21.3-2.8z"/>',
  },
  excellent: { label: 'Excellent', many: 'Excellent', color: '#4B8A32', ink: WHITE, glyph: stroke('M20 53l14 14 26-32M52 65l3 2 26-32') },
  good: { label: 'Good', many: 'Good', color: '#6F8F62', ink: WHITE, glyph: stroke('M28 52l16 16 29-35') },
  forced: { label: 'Forced', many: 'Forced', color: '#6B7690', ink: WHITE, glyph: stroke('M26 50h46M54 32l18 18-18 18') },
  inaccuracy: { label: 'Inaccuracy', many: 'Inaccuracy', color: '#F2B541', ink: NAVY, glyph: text('?!') },
  mistake: { label: 'Mistake', many: 'Mistake', color: '#E5842F', ink: NAVY, glyph: text('?') },
  miss: { label: 'Miss', many: 'Miss', color: '#D9648A', ink: NAVY, glyph: stroke('M32 32l36 36M68 32L32 68') },
  blunder: { label: 'Blunder', many: 'Blunder', color: '#C5322C', ink: WHITE, glyph: text('??') },
}

export const GRADE_ORDER = Object.keys(GRADES) as Grade[]
/** Grades worth stopping at when stepping through a review. */
export const KEY_GRADES: Grade[] = ['brilliant', 'great', 'tricky', 'mistake', 'miss', 'blunder']

/** A mating move has its own icon. It is not a grade, so counts and accuracy ignore it. */
export type Icon = Grade | 'checkmate'
const ICONS: Record<Icon, Look> = {
  ...GRADES,
  checkmate: {
    label: 'Checkmate', many: 'Checkmate', color: NAVY, ink: '#F2A541',
    // A crown, inside an amber ring that keeps it visible on dark backgrounds.
    glyph: `<circle cx="50" cy="50" r="45.5" fill="none" stroke="currentColor" stroke-width="7"/><path fill="currentColor" d="M22 34l15 13 13-23 13 23 15-13-6 33H28zM28 71h44v8H28z"/>`,
  },
}
export const iconLabel = (i: Icon) => ICONS[i].label
/** A brilliant mate keeps its rarer icon. */
export const iconOf = (grade: Grade, san: string): Icon => san.endsWith('#') && grade !== 'brilliant' ? 'checkmate' : grade

const face = (i: Icon) => {
  const { color, ink, glyph } = ICONS[i]
  return `<circle cx="50" cy="50" r="50" fill="${color}"/><g color="${ink}">${glyph}</g>`
}

export const gradeIcon = (i: Icon) =>
  `<svg class="grade-icon" viewBox="0 0 100 100" aria-hidden="true">${face(i)}</svg>`

/** A badge as a picture of its own. Those can't use the site's fonts, so letters may look a little different. */
export const badgeSvg = (i: Icon, size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${face(i)}</svg>`

/** Badge pinned to the top-right corner of a board square (100 x 100 units). */
export const boardBadge = (i: Icon, corner: 'left' | 'right') =>
  `<g transform="translate(${corner === 'right' ? 72 : -14} -14) scale(.42)"><circle cx="50" cy="54" r="52" fill="#14213D" opacity=".35"/>${face(i)}</g>`
