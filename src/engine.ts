import { Chess } from 'chess.js'
import type { Eval, Game, Line } from './types'

const ENGINE_URL = 'engine/stockfish-19-lite-single.js'

/**
 * How far to look. The odd position explodes and takes forty times longer than the rest without
 * changing its verdict, so there is also a limit on work, at least double what most positions need.
 * It counts positions searched, not seconds, so a slow phone reaches the same grades as a fast PC.
 */
export const goCommand = (depth: number) => `go depth ${depth} nodes ${Math.round(1e6 * 1.5 ** (depth - 15))}`

/** One engine per real core, about half of what browsers report. More only compete with each other. */
export const engineCount = (threads: number, positions: number) =>
  Math.min(6, positions, Math.max(1, Math.floor(threads / 2)))

/** One Stockfish instance in a web worker, speaking UCI. */
export class Engine {
  private worker = new Worker(new URL(ENGINE_URL, document.baseURI))
  private onLine: (line: string) => void = () => {}
  private fail: (e: Error) => void = () => {}
  private busy: Promise<unknown>
  private latest = 0

  constructor() {
    this.worker.onmessage = (e) => this.onLine(String(e.data))
    this.worker.onerror = () => this.fail(new Error('The chess engine could not start in this browser.'))
    this.busy = this.request(['uci', 'setoption name MultiPV value 2', 'isready'], (l) => l === 'readyok')
    this.busy.catch(() => {})
  }

  private request(commands: string[], done: (line: string) => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      this.fail = reject
      this.onLine = (line) => { if (done(line)) resolve() }
      commands.forEach((c) => this.worker.postMessage(c))
    })
  }

  /**
   * Runs after any search already in progress has finished or been stopped.
   * If a newer request arrives while this one waits, it is skipped and comes back empty.
   */
  analyse(startFen: string, moves: string[], depth: number, onUpdate?: (e: Eval) => void): Promise<Eval> {
    const id = ++this.latest
    const run = async (): Promise<Eval> => {
      if (id !== this.latest) return { depth: 0, lines: [] }
      const chess = new Chess(startFen)
      for (const m of moves) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] })
      const over = gameOver(chess)
      if (over) return { depth: 0, lines: [], over }

      const sign = chess.turn() === 'w' ? 1 : -1
      const lines: Line[] = []
      let reached = 0
      const position = `position fen ${startFen}${moves.length ? ` moves ${moves.join(' ')}` : ''}`
      // A clean slate per position makes reviews repeatable: same game, same grades.
      await this.request(['ucinewgame', position, goCommand(depth)], (text) => {
        const info = parseInfo(text, sign)
        if (info) {
          lines[info.rank] = info.line
          reached = info.depth
          if (info.rank === 0) onUpdate?.({ depth: reached, lines: lines.filter(Boolean) })
        }
        return text.startsWith('bestmove')
      })
      return { depth: reached, lines: lines.filter(Boolean) }
    }
    const next = this.busy.then(run)
    this.busy = next.catch(() => {})
    return next
  }

  stop() { this.worker.postMessage('stop') }
  quit() { this.worker.terminate() }
}

export function parseInfo(text: string, sign: number): { rank: number; depth: number; line: Line } | null {
  const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (.+)$/.exec(text)
  if (!m) return null
  const value = Number(m[4]) * sign || 0
  return {
    rank: Number(m[2]) - 1,
    depth: Number(m[1]),
    line: { [m[3]]: value, pv: m[5].trim().split(' ').slice(0, 10) },
  }
}

export function gameOver(chess: Chess): Eval['over'] {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? 'black' : 'white'
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return 'draw'
  return undefined
}

/** Evaluates every position of a game, spread over several engines at once. */
export async function analyseGame(
  game: Game,
  depth: number,
  signal: AbortSignal,
  onProgress: (evals: (Eval | undefined)[], done: number) => void,
): Promise<Eval[]> {
  const total = game.moves.length + 1
  const evals: (Eval | undefined)[] = new Array(total).fill(undefined)
  const count = engineCount(navigator.hardwareConcurrency || 2, total)
  const engines = Array.from({ length: count }, () => new Engine())
  const quit = () => engines.forEach((e) => e.quit())
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  let next = 0
  let done = 0
  const work = async (engine: Engine) => {
    while (next < total) {
      const i = next++
      evals[i] = await engine.analyse(game.startFen, game.moves.slice(0, i), depth)
      onProgress(evals, ++done)
    }
  }
  try {
    await Promise.race([Promise.all(engines.map(work)), aborted])
    return evals as Eval[]
  } finally {
    quit()
  }
}
