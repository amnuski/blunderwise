import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../api/chesscom.js'
import { chessComResponse } from './chesscom.js'

const upstream = (status, body) => {
  const mock = vi.fn(async () => new Response(body, { status }))
  vi.stubGlobal('fetch', mock)
  return mock
}
afterEach(() => vi.unstubAllGlobals())

describe('chess.com route', () => {
  it('passes on archive and month requests', async () => {
    const fetched = upstream(200, '{"archives":[]}')
    const res = await chessComResponse('GET', '/pub/player/some_one-1/games/archives')
    expect(res.status).toBe(200)
    expect(res.headers.get('x-chesscom-proxy')).toBe('1')
    expect(await res.json()).toEqual({ archives: [] })
    await chessComResponse('GET', '/pub/player/a/games/2026/12')
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      'https://api.chess.com/pub/player/some_one-1/games/archives',
      'https://api.chess.com/pub/player/a/games/2026/12',
    ])
  })
  it('refuses everything else without contacting Chess.com', async () => {
    const fetched = upstream(200, '{}')
    for (const path of ['/pub/player/a', '/', '/pub/player/../x/games/archives', '/pub/player/a/games/archives?x=1', '//evil.example/games/archives', '/pub/player/a%2Fb/games/archives']) {
      expect((await chessComResponse('GET', path)).status, path).toBe(404)
    }
    expect((await chessComResponse('POST', '/pub/player/a/games/archives')).status).toBe(405)
    expect(fetched).not.toHaveBeenCalled()
  })
  it('reports unknown players and failures, and never caches them', async () => {
    upstream(404, '{}')
    const missing = await chessComResponse('GET', '/pub/player/nobody/games/archives')
    expect([missing.status, missing.headers.get('cache-control')]).toEqual([404, 'no-store'])
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    expect((await chessComResponse('GET', '/pub/player/a/games/archives')).status).toBe(502)
  })
  it('reads the path the hosting rewrite provides', async () => {
    const fetched = upstream(200, '{}')
    await GET(new Request('https://x.test/api/chesscom?path=pub/player/a/games/2026/12'))
    await GET(new Request('https://x.test/api/chesscom?path=pub%2Fplayer%2Fa%2Fgames%2Farchives'))
    expect(fetched.mock.calls.map(([url]) => url.slice(21))).toEqual(['/pub/player/a/games/2026/12', '/pub/player/a/games/archives'])
  })
})
