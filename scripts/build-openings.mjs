// Rebuilds public/openings.json (position -> opening name) from the
// CC0-licensed lichess-org/chess-openings data set. Run: npm run openings
import { writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'

const base = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/'
const files = await Promise.all(
  ['a', 'b', 'c', 'd', 'e'].map(async (f) => {
    const res = await fetch(`${base}${f}.tsv`)
    if (!res.ok) throw new Error(`${f}.tsv: HTTP ${res.status}`)
    return res.text()
  }),
)
const key = (fen) => fen.split(' ').slice(0, 3).join(' ')
const named = {}
const book = {}
for (const line of files.flatMap((t) => t.trim().split('\n').slice(1))) {
  const [eco, name, pgn] = line.trim().split('\t')
  const game = new Chess()
  game.loadPgn(pgn)
  named[key(game.fen())] = `${eco} ${name}`
  // Positions on the way to a named line are theory too, just without a name.
  while (game.undo()) book[key(game.fen())] ??= ''
}
const all = { ...book, ...named }
writeFileSync(new URL('../public/openings.json', import.meta.url), JSON.stringify(all))
console.log(`${Object.keys(all).length} book positions`)
