const PIECE: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' }
const SAN = /\b(?:(O-O-O|O-O)|([KQRBN])?([a-h]?[1-8]?)(x)?([a-h][1-8])(?:=([QRBN]))?)([+#])?/g

/** Turns notation into words: "Nxb5+" becomes "knight takes B5 check". */
export function spoken(text: string): string {
  return text.replace(SAN, (_, castle, piece, from, takes, to, promotion, end) => {
    let words: string
    if (castle) words = castle === 'O-O' ? 'castles kingside' : 'castles queenside'
    else {
      words = [
        piece ? PIECE[piece] : '', from.toUpperCase(),
        takes ? 'takes' : from ? 'to' : '', to.toUpperCase(),
        promotion ? `promoting to a ${PIECE[promotion]}` : '',
      ].filter(Boolean).join(' ')
    }
    return words + (end === '+' ? ' check' : end === '#' ? ' checkmate' : '')
  })
}

/**
 * Browsers don't say whether a voice is male or female, so go by name.
 * Most natural-sounding first.
 */
const FEMALE = [
  /\b(aria|jenny|ava|emma|michelle)\b.*natural/i, /\b(sonia|libby|natasha|clara|neerja)\b.*natural/i,
  /google us english/i, /google uk english female/i, /samantha|allison|\bava\b/i,
  /zira|hazel|susan|heera|catherine|linda/i, /karen|moira|tessa|fiona|victoria|serena|kate/i, /female/i,
]
const rank = (v: SpeechSynthesisVoice) => {
  const i = FEMALE.findIndex((r) => r.test(v.name))
  return i < 0 ? FEMALE.length : i
}

export const supported = 'speechSynthesis' in globalThis

/** English voices, female ones first. */
export const voices = (): SpeechSynthesisVoice[] => supported
  ? speechSynthesis.getVoices().filter((v) => /^en\b/i.test(v.lang)).sort((a, b) => rank(a) - rank(b))
  : []

export const isFemale = (v: SpeechSynthesisVoice) => rank(v) < FEMALE.length

let timer: ReturnType<typeof setTimeout> | undefined

export function hush() {
  clearTimeout(timer)
  if (supported) speechSynthesis.cancel()
}

/** Speaks after a short pause, so stepping quickly through moves stays quiet. */
export function say(text: string, voiceName?: string, pause = 0.35) {
  hush()
  if (!supported) return
  timer = setTimeout(() => {
    const u = new SpeechSynthesisUtterance(spoken(text))
    const all = voices()
    u.voice = all.find((v) => v.name === voiceName) ?? all[0] ?? null
    u.lang = u.voice?.lang ?? 'en-US'
    u.pitch = 1.05
    speechSynthesis.speak(u)
  }, pause * 1000)
}
