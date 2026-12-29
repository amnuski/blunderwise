import type { Move, Color } from 'chess.js'

export type Sound = 'move' | 'opponent' | 'capture' | 'castle' | 'check' | 'promote' | 'end'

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

export function schedule(ctx: BaseAudioContext, sound: Sound, at = ctx.currentTime) {
  switch (sound) {
    case 'move': return tap(ctx, at, 0.4, 420)
    case 'opponent': return tap(ctx, at, 0.4, 340)
    case 'capture': // the pieces click together, then the new one lands
      tap(ctx, at, 0.35, 760, 1.6)
      return tap(ctx, at + 0.03, 0.45, 390, 1.3)
    case 'castle':
      tap(ctx, at, 0.4, 420)
      return tap(ctx, at + 0.11, 0.4, 360)
    case 'check':
      tap(ctx, at, 0.4, 420)
      return tap(ctx, at + 0.06, 0.35, 900, 1.4)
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

export async function playMove(move: Move, me: Color) {
  try {
    const ctx = (context ??= new AudioContext())
    if (ctx.state === 'suspended') void ctx.resume()
    const sound = soundOf(move, me)
    const url = custom.get(sound)
    if (!url) return schedule(ctx, sound)
    if (!decoded.has(sound)) {
      decoded.set(sound, fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)))
    }
    const source = ctx.createBufferSource()
    source.buffer = await decoded.get(sound)!
    source.connect(ctx.destination)
    source.start()
  } catch (e) {
    console.error(e) // no audio device or an unreadable file: the review still works
  }
}
