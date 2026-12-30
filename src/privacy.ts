import { h } from './dom'
import type { View } from './main'

const CONTACT = 'https://github.com/amnuski/blunderwise/issues/new'

export function privacyView(): View {
  const list = (...items: string[]) => h('ul', { className: 'plain' }, ...items.map((text) => h('li', {}, text)))
  const el = h('article', { className: 'licences privacy' },
    h('h1', {}, 'Privacy'),
    h('p', {}, 'Blunderwise is run by amnuski. You can use all of it without an account, except syncing. There are no ads, and nothing about you is sold.'),
    h('h2', {}, 'Without an account'),
    list(
      'Your reviews, practice results and settings stay in this browser. Games are analysed on your own device.',
      'When you look up a player, the username goes to Chess.com or Lichess to get the games. For Chess.com it passes through our server, which doesn\'t keep it.',
      'A share link holds the whole review, including the players\' names. Anyone who has the link can read it. We don\'t receive it.',
      'The site is hosted by Vercel, which handles your IP address to deliver the pages. It also counts visits for us anonymously, without cookies.'),
    h('h2', {}, 'If you sign in to sync'),
    list(
      'Google tells us your name, email address and profile picture. We use them only for your account.',
      'Your reviews are stored online: the players\' names and ratings, the moves, clock times and engine scores, and when you saved them.',
      'This is stored with Google Firebase, the reviews in Mumbai, India. Google also keeps the IP addresses used to sign in for a few weeks, to prevent abuse.',
      'Other visitors can\'t see any of it. The person who runs the site can, but only looks when it is needed to fix a problem or to answer you.'),
    h('h2', {}, 'Deleting your data'),
    list(
      'Deleting a review removes its contents online and on your other signed-in devices. A note with its ID stays, so those devices know.',
      'Delete account, on the Sync page, removes your account and everything stored online with it. Your other devices stop syncing within an hour.',
      'Google can take up to 180 days to clear sign-in details from its backups.',
      'Reviews on your devices stay until you delete them there or clear this site\'s data in your browser.'),
    h('h2', {}, 'Questions'),
    h('p', {}, 'To ask what is stored about you, or to have it corrected, sent to you or deleted, ',
      h('a', { href: CONTACT, target: '_blank', rel: 'noopener' }, 'write to us on GitHub'),
      '. Everyone can read what you write there, so leave out your email address and other private details.'),
    h('p', { className: 'muted' }, 'Last changed on 30 December 2026.'),
    h('p', {}, h('a', { href: '#/' }, 'Back to the home page')))
  return { el, title: 'Privacy | Blunderwise' }
}
