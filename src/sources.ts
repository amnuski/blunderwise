import { Chess } from 'chess.js'
import type { Game, Side } from './types'

export interface GameListing {
  pgn: string
  me: Side
  opponent: string
  opponentElo?: number
  myElo?: number
  outcome: 'win' | 'loss' | 'draw'
  speed: string
  playedAt: number
}

export interface Page { games: GameListing[]; more?: () => Promise<Page> }

/** An error whose message is written for the person using the site. */
export class UserError extends Error {}

async function get(url: string, site: string, accept?: string): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, accept ? { headers: { Accept: accept } } : undefined)
  } catch {
    throw new UserError(`Could not reach ${site}. Check your connection and try again.`)
  }
  return check(res, site)
}

function check(res: Response, site: string): Response {
  if (res.status === 404) throw new UserError(`${site} has no player or game by that name.`)
  if (res.status === 429) throw new UserError(`${site} is limiting requests. Wait a minute and try again.`)
  if (!res.ok) throw new UserError(`${site} answered with an error (${res.status}). Try again shortly.`)
  return res
}

/** Goes through the site's own server when it offers that, else straight to Chess.com. */
async function chessCom(url: string): Promise<any> {
  const viaServer = await fetch(url.replace('https://api.chess.com', 'api/chesscom')).catch(() => null)
  const res = viaServer?.headers.has('x-chesscom-proxy') ? check(viaServer, 'Chess.com') : await get(url, 'Chess.com')
  return res.json()
}

export async function chessComGames(name: string): Promise<Page> {
  if (/chess\.com\/.*game/i.test(name)) {
    throw new UserError("Chess.com doesn't let other sites open a game by its link. Enter your username and pick it from the list.")
  }
  const user = name.trim().replace(/^.*\/member\//, '').toLowerCase()
  const months: string[] = (await chessCom(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`)).archives

  const load = async (index: number): Promise<Page> => {
    if (index < 0) return { games: [] }
    const { games } = await chessCom(months[index])
    const list: GameListing[] = games
      .filter((g: any) => g.rules === 'chess' && g.pgn)
      .map((g: any): GameListing => {
        const me: Side = g.white.username.toLowerCase() === user ? 'w' : 'b'
        const [mine, theirs] = me === 'w' ? [g.white, g.black] : [g.black, g.white]
        return {
          pgn: g.pgn, me, opponent: theirs.username, opponentElo: theirs.rating,
          myElo: mine.rating, speed: g.time_class, playedAt: g.end_time * 1000,
          outcome: mine.result === 'win' ? 'win' : theirs.result === 'win' ? 'loss' : 'draw',
        }
      })
      .reverse()
    const more = index > 0 ? () => load(index - 1) : undefined
    // Skip months that only hold variants, so the list is never empty by accident.
    return list.length || !more ? { games: list, more } : more()
  }
  return load(months.length - 1)
}

const LICHESS_PAGE = 30

export async function lichessGames(name: string, until?: number): Promise<Page> {
  const user = name.trim().replace(/^.*\/@\//, '')
  const query = new URLSearchParams({ max: String(LICHESS_PAGE), pgnInJson: 'true', clocks: 'true' })
  if (until) query.set('until', String(until))
  const res = await get(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${query}`, 'Lichess', 'application/x-ndjson')
  const rows = (await res.text()).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const games = rows
    .filter((g) => g.variant === 'standard' && g.pgn && g.moves)
    .map((g): GameListing => {
      const me: Side = g.players.white.user?.name.toLowerCase() === user.toLowerCase() ? 'w' : 'b'
      const [mine, theirs] = me === 'w' ? [g.players.white, g.players.black] : [g.players.black, g.players.white]
      return {
        pgn: g.pgn, me, speed: g.speed, playedAt: g.createdAt,
        opponent: theirs.user?.name ?? (theirs.aiLevel ? `Computer level ${theirs.aiLevel}` : 'Anonymous'),
        opponentElo: theirs.rating, myElo: mine.rating,
        outcome: !g.winner ? 'draw' : (g.winner === 'white') === (me === 'w') ? 'win' : 'loss',
      }
    })
  const oldest = rows.at(-1)?.createdAt
  return { games, more: rows.length === LICHESS_PAGE ? () => lichessGames(user, oldest - 1) : undefined }
}

/** Returns the game id when the text is a link to a Lichess game. */
export const lichessGameId = (text: string) =>
  /lichess\.org\/(?:game\/export\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#]|$)/.exec(text.trim())?.[1]

export const lichessGame = async (id: string) =>
  (await get(`https://lichess.org/game/export/${id}?clocks=true`, 'Lichess', 'application/x-chess-pgn')).text()

/**
 * The game's own page, as its PGN gives it. A saved review of the game is recognised by it:
 * Chess.com's game list uses a second, different address for the same game.
 */
export const gameUrl = (pgn: string) =>
  (/^\[Link "(https:\/\/[^"]+)"/m.exec(pgn) ?? /^\[Site "(https:\/\/[^"]+)"/m.exec(pgn))?.[1]

export function parseGame(pgn: string, me?: Side): Game {
  const chess = new Chess()
  try {
    chess.loadPgn(pgn.trim())
  } catch {
    throw new UserError("That doesn't read as a chess game. Paste the full PGN, including the moves.")
  }
  const history = chess.history({ verbose: true })
  if (!history.length) throw new UserError('That PGN has no moves in it.')
  const h = chess.getHeaders()
  const known = (v?: string) => (v && !/^[?.\s-]*$/.test(v) ? v : undefined)
  const clocks = new Map(chess.getComments().map((c) => [c.fen, /%clk ([\d:]+)/.exec(c.comment ?? '')?.[1]]))
  const startFen = history[0].before
  const moves = history.map((m) => m.lan)
  return {
    id: hash(`${startFen}|${moves.join(' ')}|${h.White}|${h.Black}|${h.Date}`),
    startFen, moves, me,
    clocks: history.map((m) => clocks.get(m.after)?.replace(/^0:/, '')),
    meta: {
      white: known(h.White) ?? 'White', black: known(h.Black) ?? 'Black',
      whiteElo: known(h.WhiteElo), blackElo: known(h.BlackElo),
      result: h.Result && h.Result !== '*' ? h.Result.replaceAll('1/2', '½') : '',
      date: known(h.Date ?? undefined), timeControl: known(h.TimeControl),
      url: gameUrl(pgn),
    },
  }
}

export function hash(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761)
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}
