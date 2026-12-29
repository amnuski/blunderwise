/**
 * Chess.com's public API turns away requests made by web pages but answers
 * ordinary API clients, so the server fetches game lists on the page's behalf.
 * Only the read-only game archive addresses are passed on.
 */
const ALLOWED = /^\/pub\/player\/[\w-]+\/games\/(?:archives|\d{4}\/\d{2})$/

/**
 * @param {string} method
 * @param {string} path  e.g. "/pub/player/hikaru/games/archives"
 * @returns {Promise<Response>}
 */
export async function chessComResponse(method, path) {
  const headers = { 'x-chesscom-proxy': '1', 'cache-control': 'no-store' }
  if (method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, allow: 'GET' } })
  if (!ALLOWED.test(path)) return new Response(null, { status: 404, headers })
  try {
    const upstream = await fetch(`https://api.chess.com${path}`, {
      headers: { 'User-Agent': 'chess-review', Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!upstream.ok) {
      await upstream.body?.cancel()
      return new Response(null, { status: upstream.status, headers })
    }
    // Streamed rather than buffered: a busy player's month can pass the host's size limit.
    return new Response(upstream.body, {
      headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=10' },
    })
  } catch {
    return new Response(null, { status: 502, headers })
  }
}
