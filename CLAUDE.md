# Smudge (working title)

A browser party card game for 2 to 6 friends, similar in kind to *Draw a Lie* on Steam
(https://store.steampowered.com/app/5613190/Draw_a_Lie/): play a card honestly, or paint over it and bluff.
It has its own name, suits, art and characters. Do not copy theirs.

**State: the rules, rooms, card art and picture format are written. There are no game screens yet, so it is not playable.**
`npm run dev` shows a temporary page with the card and character art.

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run build    # type check, then build to dist/
```

## Agreed with the owner

- One mode for now, The Art of Lying.
- 5 lives and 7 cards each. The first player to empty their hand wins. The last painter standing also wins.
- Each round shows a new target card, and everyone takes a turn playing one card face up.
- Painting time is set by the host, 30 seconds by default. Pretending to paint is allowed.
- After each card the others have a few seconds to doubt it. The first doubt counts.
- Caught faking: lose a life and take the card back. Wrong doubt: the accuser loses a life and draws a card. No lives left: out.
- Painting tools: a proper color palette, brush, eraser, copy, paste, and selecting with the mouse.
- Online multiplayer by random room ID. Main menu: create a match, join a match, set a nickname and a color.
- TypeScript. A 2D prototype for now; 3D may come later, so keep `src/game` and `src/net` free of any drawing.
- Hosting on Vercel, rooms on Supabase, code in a GitHub repository.

## Chosen by Claude, open to change

- The name Smudge, the four suits (suns, moons, leaves, cherries), values 1 to 9, and the six animals.
- Doubt time is 7 seconds and is also a host setting (3 to 20). Painting time can be 10 to 120 seconds.
- Each match uses only 12 kinds of card, and the target leans towards cards that about half the players hold.
  In simulated matches a player held a real match on 44% of turns. With all 36 kinds, almost everyone would have to bluff.
- The time running out plays a random card from the hand, unpainted.
- The eraser takes everything down to blank card, printed ink included. It also removes the faint flecks, which is a small clue.
- Real cards wobble slightly too, so an uneven line proves nothing.

## How it fits together

- `src/game/cards.ts`, `rules.ts`: the rules as plain functions on a `Match`. No screen, network or clock.
- `src/net/session.ts`: one player's seat. The host's browser runs the rules and sends the whole match after each change.
  Others send what they want to do and repeat it until it shows. If the host drops out, the next player takes over.
  Call `tick()` several times a second through `heartbeat()`, and redraw on `onChange`.
- `src/net/supabase.ts`: Supabase Realtime, Broadcast and Presence on public channels. No tables, policies or server functions.
- `src/net/tabs.ts`: the same thing between tabs of one browser, for playing locally without Supabase.
- `src/net/transport.ts`: the interface both follow. `chunker` is for a service with a small message limit; Supabase does not need it.
- `src/paint/glyphs.ts`, `render.ts`: card art and painting operations (`Op`). The same operations draw the same picture everywhere.
- `src/paint/pack.ts`: a painted card as short text, for `Play.picture`. `unpack` checks everything, because it comes from another player.
- `src/ui/animals.ts`, `colors.ts`: the characters, the 8 player colors and the 24-color painting palette.

## Tested

- 29 unit tests cover the rules, whole simulated matches, joining, lost messages, host handover, and the picture format.
- The card and character art was looked at once in Chrome. The moon looks lumpy and the leaf looks like a corn dog: both need redrawing in `SYMBOLS`.

## Not tested

- `src/net/supabase.ts` has never talked to a real Supabase project.
- `src/net/tabs.ts`, the painting operations (copy, paste, move, erase) in `render.ts`, and `heartbeat()` have not been run in a browser.
- Nothing has been deployed to Vercel.

## Left to build

1. Pick the transport in `src/main.ts`: Supabase when `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set, otherwise `tabTransport`.
2. Main menu: nickname, color, create a match, join by room ID. Lobby: room ID with a copy button, players, host settings, start.
3. The table: the other painters around it, the target card, the played card, your hand, lives, and a timer from `session.endsAt`.
4. The easel: brush, eraser, size, palette with a custom color, select, copy, paste, move, undo, start over.
   Store the work as `Op[]`, run strokes through `simplify(snap(points))`, and submit with `pack`. Submit by itself when time runs out.
   Call `session.setBusy(true)` while the brush moves, so the others can see that someone is painting.
   Do not let players copy the target card, which would make a perfect fake.
5. The doubt: Doubt and Let it pass buttons, then a reveal that wipes the paint off to show the original card.
6. The end screen, with the winner and the fakes nobody caught (`Player.sneaked`). Then rules help, phone layout and sound.
7. Play whole matches in several tabs, then with the real Supabase project, then deploy.

## Known limits

- The whole match goes to every player, so someone using the browser's developer tools can see other hands and which cards are fakes.
  Fixing that means running `rules.ts` on a server, such as a Supabase Edge Function, and sending each player only their own view.
- A match lives only while someone is in it. History or a leaderboard would need a database table.

## Putting it online

1. Supabase: create a free project. Copy its URL and publishable key into `.env.local` (see `.env.example`). Never use the secret key here.
   In Realtime settings, "Allow public access to channels" must stay on, which is the default.
2. GitHub: create a repository and push this folder. `.gitignore` already leaves out `.env.local`.
3. Vercel: import the repository. It should detect Vite by itself. Add the same two variables under Environment Variables, then deploy.
