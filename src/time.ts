import type { GradedMove } from './grade'
import type { Game } from './types'

export interface MoveTime {
  /** Seconds spent on the move. Clocks are kept in whole seconds, so this can be one off. */
  spent: number
  /** Seconds on the player's clock before and after the move. */
  before: number
  after: number
}

export interface TimeControl { base: number; increment: number }

/** Reads "600" and "180+2". Daily games, stages and free text say nothing useful about time per move. */
export function timeControl(text?: string): TimeControl | null {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(text ?? '')
  return m && Number(m[1]) ? { base: Number(m[1]), increment: Number(m[2] ?? 0) } : null
}

const seconds = (clock?: string) => clock?.split(':').reduce((total, part) => total * 60 + Number(part), 0)

/** Time spent on each move, or null when the game has no usable clocks. */
export function moveTimes(game: Pick<Game, 'clocks' | 'meta'>): (MoveTime | undefined)[] | null {
  const control = timeControl(game.meta.timeControl)
  if (!control) return null
  const sides = [0, 1].map(() => ({ clock: control.base as number | undefined, increment: control.increment }))
  const times = game.clocks.map((text, i): MoveTime | undefined => {
    const side = sides[i % 2]
    const before = side.clock
    const after = (side.clock = seconds(text))
    if (before === undefined || after === undefined) return undefined
    // Going berserk on Lichess halves the clock and gives up the added time.
    if (i < 2 && side.increment + before - after >= control.base / 2 && /lichess/.test(game.meta.url ?? '')) {
      side.increment = 0
      return { spent: 0, before: after, after }
    }
    // An opponent can give extra time, which would otherwise come out as less than nothing.
    return { spent: Math.max(0, before + side.increment - after), before, after }
  })
  // Both players need times, or the comparison means nothing.
  const has = (n: number) => times.some((t, i) => t && i % 2 === n)
  return has(0) && has(1) ? times : null
}

/** An eighth of the starting time, but at least 10 seconds and at most a minute. */
export const lowTime = ({ base }: TimeControl) => Math.min(60, Math.max(10, base / 8))

/** The longest a move can take and still be called rushed: a quarter of the usual pace. */
export const rushTime = ({ base, increment }: TimeControl) => Math.max(2, Math.floor((base / 40 + increment) / 4))

export type TimeFault = 'rushed' | 'low'

/** Whether the clock helps explain a mistake: hardly any time was left, or hardly any was used. */
export function timeFault(g: Pick<GradedMove, 'grade'>, t: MoveTime | undefined, control: TimeControl): TimeFault | undefined {
  if (!t || !['mistake', 'miss', 'blunder'].includes(g.grade)) return undefined
  if (t.before <= lowTime(control)) return 'low'
  // In bullet every move is quick, so calling one rushed would say nothing.
  if (control.base + 40 * control.increment < 180) return undefined
  return t.spent <= rushTime(control) && t.before >= control.base / 4 ? 'rushed' : undefined
}

/** For labels: "8 s", "1:12". */
export function shortTime(sec: number): string {
  const s = Math.round(sec)
  if (s < 60) return `${s} s`
  const two = (n: number) => String(n).padStart(2, '0')
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60]
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** For sentences, which are also read aloud. */
function inWords(sec: number): string {
  const [n, unit] = sec < 60 ? [sec, 'second'] : sec < 5400 ? [Math.floor(sec / 60), 'minute'] : [Math.floor(sec / 3600), 'hour']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/** One sentence to add to the explanation of a mistake. */
export const faultText = (fault: TimeFault, t: MoveTime): string => fault === 'low'
  ? `Time was short: ${inWords(t.before)} left.`
  : `It was played ${t.spent < 2 ? 'almost at once' : `in ${inWords(t.spent)}`}, with ${inWords(t.before)} left to think.`

/** What the clock says about one player's mistakes in a game. */
export function timeAdvice(errors: number, rushed: number, low: number): string {
  if (!errors) return ''
  const share = (n: number) => errors === 1 ? 'Your one mistake' : n === errors ? `All ${errors} of your mistakes` : `${n} of your ${errors} mistakes`
  const were = (n: number) => (n === 1 ? 'was' : 'were')
  if (rushed && rushed >= low) return `${share(rushed)} ${were(rushed)} played in a hurry, with plenty of time left. Take a few more seconds before a move like that.`
  if (low) return `${share(low)} ${were(low)} made when time was nearly out. Playing the easy moves a little faster leaves more time for the end.`
  return `Time wasn't the problem: ${errors === 1 ? "your one mistake wasn't" : `none of your ${errors} mistakes were`} rushed or made in time trouble.`
}
