import type { Grade } from './types'

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2]
/** Pause between the end of one reading and the next move, in milliseconds. */
export const BREATH = 550

const BRIEF: Grade[] = ['book', 'forced']
const ROUTINE: Grade[] = ['best', 'excellent', 'good']

/** How long a move stays up when nothing is read aloud: long enough to read what matters. */
export function silentDelay(grade: Grade, text: string, speed: number): number {
  const reading = BRIEF.includes(grade) ? 1500
    : ROUTINE.includes(grade) ? Math.min(4500, Math.max(1800, 700 + text.length * 40)) : Math.min(8000, Math.max(3000, 1200 + text.length * 50))
  return reading / speed
}

/** Keeps a phone's screen on while a game plays; returns a function that lets it sleep again. */
export function keepAwake(): () => void {
  let released = false
  let lock: { release(): Promise<void> } | undefined
  navigator.wakeLock?.request('screen').then((l) => {
    if (released) void l.release()
    else lock = l
  }).catch(() => { /* not allowed on low battery; playing still works */ })
  return () => {
    released = true
    void lock?.release()
  }
}
