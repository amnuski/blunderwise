import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { defineConfig, type Plugin } from 'vite'
import { chessComResponse } from './server/chesscom.js'

const PREFIX = '/api/chesscom'

/** Serves locally what api/chesscom.js serves online. */
function chessComProxy(): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith(`${PREFIX}/`)) return next()
    const response = await chessComResponse(req.method ?? 'GET', req.url.slice(PREFIX.length))
    res.statusCode = response.status
    response.headers.forEach((value, name) => res.setHeader(name, value))
    if (!response.body) return res.end()
    // A visitor leaving mid-download is not an error worth stopping for.
    await pipeline(Readable.fromWeb(response.body as any), res).catch(() => res.destroy())
  }
  return {
    name: 'chesscom-proxy',
    configureServer: (server) => { server.middlewares.use(handler) },
    configurePreviewServer: (server) => { server.middlewares.use(handler) },
  }
}

// Relative base so the built site works at any URL, including sub-paths.
export default defineConfig({ base: './', plugins: [chessComProxy()] })
