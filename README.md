# Blunderwise

Unlimited chess game reviews. Stockfish 19 runs in your browser, so there is no
account, no daily limit and no analysis server.

    npm install     # first time only
    npm run dev     # opens the site

Other commands: `npm test`, `npm run build` (output in `dist/`), `npm run preview`
(serves the build), `npm run openings` (refreshes the opening names).

## How a review works

1. **Import** (`src/sources.ts`): games come from Chess.com, Lichess or a pasted PGN. Games you
   have already reviewed get a tick and your accuracy.
2. **Analyse** (`src/engine.ts`): up to six engines (one per real core) share the positions, two best lines each. Browsers keep the engine file for a month,
   so give a new engine version a new file name.
3. **Grade** (`src/grade.ts`): scores become win chances, and the chance a move gives
   away sets its grade. Sacrifices are detected in `src/material.ts`.
4. **Explain** (`src/explain.ts`, `src/ideas.ts`, `src/why.ts`): says in a sentence what the move on the board
   does (forks, pins, threats, trades, development) or what is wrong with it. It names no other move.
5. **Show** (`src/review.ts`): board, taken pieces and the lead in points, chart, move list, and trying your own moves.
6. **Hear** (`src/sound.ts`, `src/voice.ts`): move sounds are generated in the browser (put files in `src/sounds` to use your own), and the
   browser's own speech reads each review, using a female English voice when there is one.
7. **Practise** (`src/practice.ts`): replays the position before each mistake, missed chance or
   blunder. Any move that would be graded Good or better counts as solved. `#/practice` (`src/trainer.ts`,
   `src/trainview.ts`) does the same with positions from all saved games, and brings each one back after
   1 to 60 days, depending on how it went. When they come back is kept on the device and isn't synced.
   `#/openings` (`src/repertoire.ts`, `src/openingview.ts`) trains the first ten moves: it builds a tree of
   the user's own games and answers with the replies they met. A line ends at the first move they get wrong
   in their games, once they have found something better.
8. **Time** (`src/time.ts`, `src/timechart.ts`): works out the time spent on each move from the clocks in the
   PGN, and marks mistakes that were rushed or made with little time left. Daily games are left out.
9. **Progress** (`src/progress.ts`, `src/progressview.ts`): accuracy, game rating, mistakes, openings and time use
   over all saved reviews. Games where you made fewer than 10 moves are left out.
10. **Play** (`src/autoplay.ts`): steps through the game, waiting for each reading to finish. Space
   plays and pauses.

Reviews are saved in the browser (`src/store.ts`), usually with room for a few hundred games.
None is ever deleted automatically: when space runs out, the site asks what to do.
Export and import (`src/backup.ts`) move them between devices as a file. Importing only adds: a game
in both places keeps its deeper review, and everything in the file is checked first.

A share link (`src/share.ts`, `src/quickmoves.ts`) holds the whole review, usually in 700 to 1,900 letters, so nothing
is stored on a server. The part after `#` never leaves the browser. Links already sent must keep
working: never change the format, add a new version beside it.

The result card (`src/card.ts`, `src/cardview.ts`) is a 1080 x 1350 picture of a game, drawn on the device with a canvas, in dark or light colours.

| Win chance lost | Grade |
| --- | --- |
| Engine's first choice | Best |
| under 2% | Excellent |
| 2–5% | Good |
| 5–10% | Inaccuracy |
| 10–20% | Mistake |
| 20% or more | Blunder |

Brilliant is a sound sacrifice, Great is the only good move, and Miss is failing to punish
the opponent's error. Tricky is a Good move or an Inaccuracy that makes a threat or offers a
piece, when only one reply answers it well and that reply isn't simply taking something. Accuracy uses Lichess's published formula.
Chess.com's own formulas are private, so expect similar numbers, not identical ones.

**Game rating** (`src/rating.ts`) estimates how strongly someone played in one game. It is
halfway between the player's own rating and the rating at which their accuracy is typical,
measured on 26,000 player-games from the Lichess open database. Treat it as a rough guide:
accuracy varies a lot from game to game, and Lichess ratings often run higher than Chess.com's.

## Putting it online

The project is ready for Vercel: import the repository there and deploy, no settings needed.
Every push to GitHub then updates the site.

The site is static files plus one small function. Chess.com turns away requests made by web
pages, so `server/chesscom.js` fetches game lists for the page. `api/chesscom.js` runs it on
Vercel and `vite.config.ts` runs it locally. On a host without functions everything else still
works, including Lichess and pasted games.

Visits are counted by Vercel Web Analytics once you press Enable under Analytics in the Vercel
dashboard. It uses no cookies and is not loaded by `npm run dev`.

## Syncing

`src/sync.ts` keeps signed-in devices the same, `src/cloud.ts` talks to Firebase (Google sign-in and
Firestore), and `#/sync` is the page for it. Firebase is downloaded only by people who use it. Each
review is stored as in a share link. A deleted review leaves a note online, so other devices delete it
too. `firestore.rules` lets people reach only their own reviews. After changing it, paste it into the
Firebase console: pushing doesn't update it there. `#/privacy` says what is stored, so keep it true.

## Licence

Copyright © 2026 amnuski. Stockfish, Chessground and the other parts listed on the site's Licences
page belong to their own makers.

GPL-3.0-or-later, because Stockfish and the Chessground board are GPL. If you publish
the site, publish its source too. Opening names: lichess-org/chess-openings (CC0).
