import type { Move, Color } from 'chess.js'
import type { Grade } from './types'

export type Sound = 'move' | 'opponent' | 'capture' | 'castle' | 'check' | 'promote' | 'end'
/** Grades that get their own sound after the move. */
export type Cue = 'brilliant' | 'great' | 'tricky' | 'blunder'

export const cueOf = (grade?: Grade): Cue | undefined =>
  grade === 'brilliant' || grade === 'great' || grade === 'tricky' || grade === 'blunder' ? grade : undefined
/** When a cue starts, and when it has faded enough to talk over, in seconds after the move. */
const CUE_START = 0.12
export const CUE_END: Record<Cue, number> = { brilliant: 1, great: 0.75, tricky: 0.75, blunder: 0.8 }

/** `me` is the side at the bottom of the board; the other side's moves sound a little lower. */
export function soundOf(move: Move, me: Color): Sound {
  if (move.san.endsWith('#')) return 'end'
  if (move.san.endsWith('+')) return 'check'
  if (move.promotion) return 'promote'
  if (move.san.startsWith('O-O')) return 'castle'
  if (move.captured) return 'capture'
  return move.color === me ? 'move' : 'opponent'
}

/**
 * A wooden piece tapping a wooden board. Struck wood rings at a few unrelated
 * pitches that die away within a few hundredths of a second, the high ones first.
 */
function tap(ctx: BaseAudioContext, at: number, level: number, pitch: number, bright = 1) {
  const partials: [ratio: number, level: number, seconds: number][] = [
    [1, 1, 0.07], [2.57, 0.55 * bright, 0.035], [4.9, 0.3 * bright, 0.018], [8.2, 0.16 * bright, 0.009],
  ]
  for (const [ratio, share, seconds] of partials) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = pitch * ratio
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level * share, at + 0.001)
    gain.gain.exponentialRampToValueAtTime(0.0005, at + seconds)
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + seconds + 0.01)
  }
}

/** One note that starts at once and rings out; `to` makes it slide. */
function note(ctx: BaseAudioContext, at: number, level: number, pitch: number, seconds: number, type: OscillatorType = 'sine', to = pitch) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(pitch, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + seconds)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(level, at + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0005, at + seconds)
  osc.connect(gain).connect(ctx.destination)
  osc.start(at)
  osc.stop(at + seconds + 0.01)
}

export function schedule(ctx: BaseAudioContext, sound: Sound | Cue, at = ctx.currentTime) {
  switch (sound) {
    case 'brilliant': // a quick run up a major chord, with a sparkle on top
      ;[1047, 1319, 1568, 2093].forEach((p, i) => {
        note(ctx, at + i * 0.075, 0.14, p, 0.5)
        note(ctx, at + i * 0.075, 0.035, p * 2.01, 0.3)
      })
      return note(ctx, at + 0.34, 0.05, 3136, 0.55)
    case 'great': // two clear bells, a fourth apart
      ;[784, 1047].forEach((p, i) => {
        note(ctx, at + i * 0.12, 0.17, p, 0.45)
        note(ctx, at + i * 0.12, 0.05, p * 2.76, 0.18)
      })
      return
    case 'tricky': // two sly plucks that clash, then a slide up like a question
      ;[587, 831].forEach((p, i) => {
        note(ctx, at + i * 0.1, 0.2, p, 0.16, 'triangle')
        note(ctx, at + i * 0.1, 0.05, p * 2, 0.08)
      })
      note(ctx, at + 0.23, 0.17, 659, 0.34, 'triangle', 988)
      return note(ctx, at + 0.23, 0.04, 1318, 0.26, 'sine', 1976)
    case 'blunder': // two sinking notes, the second lower and longer
      note(ctx, at, 0.17, 294, 0.24, 'triangle', 262)
      note(ctx, at, 0.05, 588, 0.2, 'triangle', 524)
      note(ctx, at + 0.2, 0.2, 220, 0.5, 'triangle', 139)
      return note(ctx, at + 0.2, 0.06, 440, 0.4, 'triangle', 278)
    case 'move': return tap(ctx, at, 0.9, 200)
    case 'opponent': return tap(ctx, at, 0.9, 200)
    case 'capture': // the pieces click together, then the new one lands
      tap(ctx, at, 0.35, 760, 1.6)
      return tap(ctx, at + 0.03, 0.45, 390, 1.3)
    case 'castle':
      tap(ctx, at, 0.9, 200)
      return tap(ctx, at + 0.11, 0.4, 360)
    case 'check':
      tap(ctx, at, 0.9, 420)
      return tap(ctx, at + 0.06, 0.35, 300, 1.0)
    case 'promote':
      return [420, 560, 750].forEach((p, i) => tap(ctx, at + i * 0.07, 0.35, p))
    case 'end':
      return [420, 420, 320].forEach((p, i) => tap(ctx, at + i * 0.13, 0.42, p, 1.2))
  }
}

// Files in src/sounds named after a sound, e.g. capture.mp3, replace the built-in one.
const files = import.meta.glob<string>('./sounds/*.{mp3,wav,ogg,webm,m4a}', { eager: true, query: '?url', import: 'default' })
const custom = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^.*\/|\.\w+$/g, ''), url]))
const decoded = new Map<string, Promise<AudioBuffer>>()

let context: AudioContext | undefined

async function play(ctx: AudioContext, sound: Sound | Cue, delay: number) {
  const at = ctx.currentTime + delay
  const url = custom.get(sound)
  if (!url) return schedule(ctx, sound, at)
  if (!decoded.has(sound)) {
    decoded.set(sound, fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)))
  }
  const source = ctx.createBufferSource()
  source.buffer = await decoded.get(sound)!
  source.connect(ctx.destination)
  source.start(at)
}

/** A cue without a move, once a practice answer has been judged. */
export async function playCue(cue: Cue) {
  try {
    await play((context ??= new AudioContext()), cue, 0)
  } catch (e) {
    console.error(e)
  }
}

export async function playMove(move: Move, me: Color, grade?: Grade) {
  try {
    const ctx = (context ??= new AudioContext())
    if (ctx.state === 'suspended') void ctx.resume()
    const cue = cueOf(grade)
    await Promise.all([play(ctx, soundOf(move, me), 0), cue && play(ctx, cue, CUE_START)])
  } catch (e) {
    console.error(e) // no audio device or an unreadable file: the review still works
  }
}
