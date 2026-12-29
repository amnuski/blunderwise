import { chessComResponse } from '../server/chesscom.js'

// vercel.json sends /api/chesscom/<path> here as ?path=<path>.
const handle = (request) =>
  chessComResponse(request.method, `/${new URL(request.url, 'http://localhost').searchParams.get('path') ?? ''}`)

export { handle as GET, handle as POST }
