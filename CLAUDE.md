# Smudge (working title)

A browser party card game for 2 to 6 friends, similar in kind to *Draw a Lie* on Steam
(https://store.steampowered.com/app/5613190/Draw_a_Lie/): play a card honestly, or paint over it and bluff.
It has its own name, suits, art and characters. Do not copy theirs.

**State: playable from the menu to the end screen, online through Supabase or between tabs of one browser.**

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run build    # type check, then build to dist/
```

With `.env.local` filled in, rooms go through Supabase. Without it, they work between tabs of one browser.
To force tabs, start it with an empty `VITE_SUPABASE_URL` in the environment.

## Agreed with the owner

- One mode for now, The Art of Lying.
- 5 lives and 7 cards each. The first player to empty their hand wins. The last painter standing also wins.
- Each round shows a new target card, and everyone takes a turn playing one card face up.
  Turns go around the table without a break between rounds, so nobody plays twice in a row.
- Painting time is set by the host, 30 seconds by default. So is the minimum turn time, also 30: a card that is ready sooner is held back until then.
  While someone has their turn, nothing tells the others whether they paint.
- Caught faking: lose a life and take the card back. Calling a real card fake: lose a life and draw a card. No lives left: out.
- The suits are hearts, diamonds, clubs and spades, in red and black.
- Every card looks drawn by hand, the target too, so a painted card does not stand out. Nothing on screen may give a fake away:
  no paper texture for the eraser to remove, no bristle lines in the strokes, and no sign of whether or how long someone painted.
- About a third of the dealt cards have one or both symbols only half drawn. They count as the real card while they are left that way. The target is always complete.
- A card is real only if it matches and was played untouched. Any paint makes it a fake, also when it is the right card or only finishes a half-drawn one.
  Paint that was undone does not count. The easel warns whoever paints on the right card.
- The timer bar says "Draw time" (yellow) or "Guess time" (blue), and turns red for the last five seconds.
- The clock ticks during turns and while the others guess, twice as fast in the last five seconds. The speaker button at the top mutes it.
- A big label on the edge of the table says whose turn it is: green for your own, yellow for someone else's.
- Everyone except the painter votes Fake or Real. Whoever has not voted when the guess time is up loses a life (no card) and does not count in the vote.
  Votes show when all are in, so nobody can copy. A fake is caught only if more than half say fake; with a tie its owner gets away with it.
  Everyone who says fake to a real card loses a life and draws a card, also when the others outvote them. So one vote for fake is enough to show what the card was.
- What each player said (Fake or Real) stays under their panel until the next turn. The match log at the side lists every play with the choices.
  It must not give away a fake that nobody called.
- Whoever left can come back until the match ends, with their cards and lives: from the same browser by their id (`smudge:seat`), from anywhere else by their nickname. Coming back during a vote, they sit it out.
- The turn order is at the top left: who plays now, who is next, and everyone after that.
- Optional, off by default: the Dummy (`peek` in the code). One random player, the host included, can pick someone at any time and see their cards until that player's next card
  has been voted on, once per match. The card they have on the table counts, as it was before the paint. Everyone hears that it was used, but not by whom or on whom.
- Optional, off by default: Squiggly. One random player, never the one with the Dummy, can scribble on one card after it is played and before the others see it.
  It changes how the card looks, not what it is. Every card stays hidden for 10 seconds (`DRYING`) while Squiggly is in the match, used or not, so that nobody can tell.
- After each play a band across the top tells everyone what happened. When nobody calls a card fake, only its owner learns that it was one.
- A card can be handed in before the minimum time is up. The button counts down ("Play in 18 s") and the card waits.
- Players can draw their own avatar on the menu or in the lobby. Whoever does not is one of the six animals. A drawing still on the pad when the match starts is kept.
- Nobody plays on a phone. The phone layout exists but does not need upkeep.
- Painting tools: ten paint pots and no color mixer (tried and dropped), ready-made symbols of the four suits, brush, eraser, copy, paste, and selecting, moving and turning with the mouse.
- Online multiplayer by random room ID. Main menu: create a match, join a match, set a nickname and a color.
- TypeScript. A 2D prototype for now; 3D may come later, so keep `src/game` and `src/net` free of any drawing.
- Hosting on Vercel, rooms on Supabase, code in a GitHub repository.

## Chosen by Claude, open to change

- The name Smudge, values 1 to 9, and the six animals.
- Doubt time is 7 seconds and is also a host setting (3 to 20). Painting time can be 10 to 120 seconds.
- Each match uses only 12 kinds of card, and a first hand has no card twice. The target is picked from what the players hold: a coin for each of them says whether they should have a match,
  and whoever had none last time comes first. In simulated matches a player held a real match on about 65% of turns, and hardly ever went three turns without.
  The coins are independent on purpose. If the rule were "somebody always has it", a player without a match would know that the other one is honest.
- The time running out plays a random card from the hand, unpainted.
- The eraser takes everything down to blank card, printed ink included.

## How it fits together

- `src/game/cards.ts`, `rules.ts`: the rules as plain functions on a `Match`. No screen, network or clock.
- `src/net/session.ts`: one player's seat. The host's browser runs the rules and sends the whole match after each change.
  Others send what they want to do and repeat it until it shows. If the host drops out, the next player takes over.
  Call `tick()` several times a second through `heartbeat()`, and redraw on `onChange`.
- `src/net/supabase.ts`: Supabase Realtime, Broadcast and Presence on public channels. No tables, policies or server functions.
- `src/net/tabs.ts`: the same thing between tabs of one browser, for playing locally without Supabase.
- `src/net/transport.ts`: the interface both follow. `chunker` is for a service with a small message limit; Supabase does not need it.
- `src/paint/glyphs.ts`, `render.ts`: card art and painting operations (`Op`). `byHand` makes the printed cards unsteady; the card number picks one of 100 versions. The same operations draw the same picture everywhere.
- `src/paint/pack.ts`: a painted card as short text, for `Play.picture`. `unpack` checks everything, because it comes from another player.
- `src/main.ts`: the player's id, joining and leaving rooms, and which screen shows. Every change to the match calls `update()` on that screen.
- `src/ui/menu.ts`, `table.ts`, `easel.ts`, `over.ts`: the menu and lobby, the match, the painting tools, and the end screen. `log.ts` is the match log, `avatar.ts` the pad for drawing an avatar. `dom.ts` has the helpers.
- `src/ui/table3d.ts`, `scene.ts`: the 3D table, a test version at `/?3d` that the owner is comparing with the flat one. `table.ts` still does all the work;
  the scene reads its elements every frame and draws cards and players where they are, so a change to `table.ts` shows in both. The CSS is under `.three`.
  Three.js is loaded only with `?3d`. Without WebGL, or in a window under 760 px, the flat table shows. Both kinds can share a room.
- `sound.ts` makes the ticking. There are no sound files.
- Drawn faces are not part of the match. Each session keeps them in `faces`, shows its own when it opens a room, and asks for the ones it is missing.
  The easel passes each operation through `pack` and `unpack` first, so the painter sees exactly what the others will.
- `src/ui/animals.ts`, `colors.ts`: the characters, the 8 player colors and the 10 paint pots.

## Tested

- Raise `RULES` in `rules.ts` whenever the shape of `Match` or the rules change. Friends keep pages open for days, and a page with other rules once broke voting.
  A page with a lower number than the host's reloads itself, and so does an outdated host in the lobby.
- 57 unit tests cover the rules, whole simulated matches, joining, lost messages, host handover, the picture format and stroke corners.
- By script in Chrome: whole matches in tabs and through the real Supabase project, every painting tool, time running out,
  reloading as host, wrong room IDs, late arrivals, duplicated tabs, six players, and phone and small window sizes. The 3D table too, on one computer with a fast graphics card.

## Not tested

- Real people on different networks, a real phone or touch screen, and Firefox and Safari. The 3D table on a slow graphics chip.

## Left to build

1. Play a match with friends.
2. Sound.

## Known limits

- The whole match goes to every player, so someone using the browser's developer tools can see other hands and which cards are fakes.
  Fixing that means running `rules.ts` on a server, such as a Supabase Edge Function, and sending each player only their own view.
- A match lives only while someone is in it. History or a leaderboard would need a database table.

## Putting it online

Live at https://cardsgame-nine.vercel.app. Every push to `main` deploys it. This is how it was set up:

1. Supabase: create a free project. Copy its URL and publishable key into `.env.local` (see `.env.example`). Never use the secret key here.
   In Realtime settings, "Allow public access to channels" must stay on, which is the default.
2. GitHub: create a repository and push this folder. `.gitignore` already leaves out `.env.local`.
3. Vercel: import the repository. It should detect Vite by itself. Add the same two variables under Environment Variables, then deploy.
