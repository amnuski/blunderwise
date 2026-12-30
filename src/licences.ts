import { h } from './dom'
import type { View } from './main'

/** The GPL asks that people who use the site can find its source. */
const SOURCE = 'https://github.com/amnuski/blunderwise'

export const COPYRIGHT = '© 2026 amnuski'

interface Credit { name: string; use: string; licence: string; text?: string; source: string }

const CREDITS: Credit[] = [
  {
    name: 'Stockfish 19', use: 'The chess engine, in the Stockfish.js version for browsers',
    licence: 'GPL 3.0', text: 'engine/LICENSE.txt', source: 'https://github.com/nmrugg/stockfish.js/tree/v19.0.2',
  },
  {
    name: 'Chessground', use: 'The chessboard and pieces, by Lichess',
    licence: 'GPL 3.0 or later', text: 'engine/LICENSE.txt', source: 'https://github.com/lichess-org/chessground',
  },
  {
    name: 'chess.js', use: 'The rules of chess, by Jeff Hlywa',
    licence: 'BSD 2-Clause', text: 'licences/chess.js.txt', source: 'https://github.com/jhlywa/chess.js',
  },
  {
    name: 'Red Hat fonts', use: 'The lettering',
    licence: 'SIL Open Font License 1.1', text: 'licences/red-hat-fonts.txt', source: 'https://github.com/RedHatOfficial/RedHatFont',
  },
  {
    name: 'Lichess chess openings', use: 'The names of openings',
    licence: 'CC0, public domain', source: 'https://github.com/lichess-org/chess-openings',
  },
  {
    name: 'Firebase', use: 'Sign-in and syncing, by Google. Loaded only if you use them',
    licence: 'Apache 2.0', text: 'licences/firebase.txt', source: 'https://github.com/firebase/firebase-js-sdk',
  },
  {
    name: 'Vercel Web Analytics', use: 'Counts visits anonymously, without cookies',
    licence: 'MIT', text: 'licences/vercel-analytics.txt', source: 'https://github.com/vercel/analytics',
  },
]

const link = (href: string, text: string, label?: string) =>
  h('a', { href, target: '_blank', rel: 'noopener', 'aria-label': label }, text)

export function licencesView(): View {
  const el = h('article', { className: 'licences' },
    h('h1', {}, 'Licences'),
    h('p', {}, `Blunderwise is ${COPYRIGHT}. It is free software under the `, link('engine/LICENSE.txt', 'GNU General Public License'),
      ', version 3 or later. It comes with no warranty. You can get its ', link(SOURCE, 'source code on GitHub'), '.'),
    h('h2', {}, 'Made with'),
    h('p', { className: 'muted' }, 'These parts belong to their own makers.'),
    h('ul', {}, ...CREDITS.map((c) => h('li', {},
      h('div', {}, h('b', {}, c.name), h('span', { className: 'muted' }, c.use)),
      h('div', {},
        c.text ? link(c.text, c.licence, `${c.name} licence: ${c.licence}`) : h('span', {}, c.licence),
        link(c.source, 'Source', `${c.name} source code`))))),
    h('p', { className: 'muted' }, 'Blunderwise is not affiliated with Chess.com or Lichess.'),
    h('p', {}, h('a', { href: '#/' }, 'Back to the home page')))
  return { el, title: 'Licences | Blunderwise' }
}
