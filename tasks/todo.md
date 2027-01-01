# Phase 7 — Polish & Edge Cases

## Plan

Phase 7 items from plan, with current status:

### Already Done
- [x] Disconnect 60s window (roomManager.handleDisconnect)
- [x] Skip removed/disconnected players in hot seat cycling (advanceHotSeat)
- [x] End game if <3 connected players (handleDisconnect timer)
- [x] Input validation: name 1-20 chars, ranking/guess arrays, phase-gating
- [x] Error toasts (App.jsx red overlay with auto-dismiss)
- [x] Touch sensors on dnd-kit (PointerSensor + TouchSensor in Ranking/Guessing)

### Remaining Work
- [x] 1. Auto-reveal for disconnected hot seat (10s timeout in reveal phase)
- [x] 2. Loading/connecting state on LandingScreen
- [x] 3. Deployment: serve built client from Express, PORT env var, Procfile
- [x] 4. Integration test: disconnected hot seat auto-reveal
- [x] 5. Run all tests, verify client build

### Scope Decisions
- **Mobile responsiveness**: dnd-kit already has PointerSensor + TouchSensor configured. Tailwind is mobile-first. viewport meta is in index.html by default via Vite. No extra work needed unless specific issues found.
- **WaitingForRanksScreen**: Already folded into RankingScreen (shows waiting UI after lock-in). No separate component needed.

## Review

All Phase 7 items complete. Summary:

1. **Auto-reveal**: Extracted `revealPosition()` helper from `revealNext()`. Added `autoRevealRemaining()`, `scheduleAutoReveal()` (10s timer), `cancelAutoReveal()` to gameEngine.js. Wired into: disconnect handler (hot seat disconnects in reveal), `checkAllGuessed`/`handleGuessingTimeout` (hot seat already disconnected when entering reveal), reconnect handler (cancels timer if hot seat reconnects).

2. **Loading state**: LandingScreen shows "Creating…"/"Joining…" on buttons after click, disables Back button. Resets on error via `useEffect` watching `error` from context.

3. **Deployment**: Root `package.json` with `install:all`/`build`/`start` scripts. `Procfile` for Heroku. Express serves `client/dist/` as static with SPA fallback.

4. **Tests**: 14 new tests covering: hot seat disconnect in reveal → auto-reveal after 10s, hot seat disconnect in guessing → auto-reveal after transition, reconnect cancels auto-reveal + manual reveal still works.

5. **Regression**: All 227 tests pass (8 + 61 + 41 + 35 + 37 + 31 + 14). Client builds cleanly (76 modules, 310KB JS).


# Admin page: daily players

- [x] Anonymous per-browser ID sent on create/join
- [x] Record players at game start and on mid-game join
- [x] Store in Cloudflare D1 (first version used Upstash Redis), memory fallback for dev
- [x] `/admin` page and `/api/admin/stats`, gated by `ADMIN_PASSWORD`
- [x] Tests (`server/test-admin-stats.js`), existing suites, browser check

## Review

Render's free tier wipes its disk on restart, so counts go to an external store. D1 was chosen over Upstash because Daily Battle already uses Cloudflare, so no extra account is needed. Recording is fire-and-forget: a database outage does not affect games.

Update: the three games now share one admin page (`peanut-landing` repo, `/admin`), so Sorted's own page, `/api/admin` and `ADMIN_PASSWORD` were removed. `server/stats.js` only records.


# Deck quality overhaul

- [x] Rewrite every prompt as a short question (60 characters max, enforced by the build)
- [x] Remove 35 repetitive or flat decks
- [x] Replace predictable cards in the 115 decks kept (613 cards)
- [x] Add 50 decks: hypotheticals, group roles, petty, relatable
- [x] Mood setting in the lobby (New Friends, Mix, Close Friends)
- [x] Tests (`server/test-moods.js`), existing suites, browser check
- [ ] Playtest with real groups and revise decks that fall flat

## Review

Cards are now plain strings and the build generates their ids. Whether people disagree on a deck can only be judged by playing it.

Update: Play Again now keeps `usedDeckIds`, so a room sees every deck before any repeats, then the oldest first.

# Heading font

- [x] Jua for the title, headings, questions, room codes and big scores (`--font-display`). Outfit stays for everything else
- [x] Jua has one weight, so `font-display` text uses `font-normal` to avoid blurry fake bold

# Look and feel

- [x] Softer apricot orange (jade was tried and was too bright), with muted name tag colors. Colors are the `--color-*` values in `client/src/index.css`; icons and `manifest.json` match
- [x] Chunky cards and buttons, round number badges, darker small text
- [x] Title letters start scrambled and hop into order
- [x] Bounce on an exact guess, confetti at the end
- [x] Ties share a medal, crown no longer covers the timer or cards, no empty gap for the Spotlight player
- [x] Each new screen starts at the top
- [x] Removed repeated text: deck name above the prompt, "Lobby", "Competitive", "Final Standings", extra waiting line, second name-tag row on the reveal

# Prompts by name

- [x] Second version of all 165 prompts with a `{name}` slot, checked by the build
- [x] Guesser version of cards that say "you" or "your"
- [x] Name shown in the player's badge color; "Maya's ranking" line removed
- [x] "Copy invite link" confirms the copy, or shows the link if copying fails
- [x] One shorter How to Play for any number of players; scoring help on the reveal screen shortened to match

# Card dragging and score card

- [x] Cards keep their shape while dragged, and don't jump on release (shared `RankList.jsx`)
- [x] Connection score is one line; "How scoring works" is a "?" in the score card

# Less scrolling

- [x] Tighter spacing on short screens (`short:` variant), pages sized to the visible height
- [x] Lobby players as name chips
- [x] Rounds "#" button becomes the number field

# Awards, friend ranking and game stats (one PR each)

- [x] Awards Night: up to 6 awards on small colored cards, with Mind Reader, So Close, Comeback Kid and Plot Twist added
- [x] End-screen leaderboard in two columns with 6+ players
- [x] Countdowns match across devices even when a phone's clock is off
- [x] Live bubbles: fix dropped moves, show who moved, readable wrong guesses, clear locked state, explain the numbers
- [x] "more from peanut builds" in lowercase on the title screen
- [x] Perfect guess celebration for the guesser and the person they guessed, no emoji
- [x] Share button on the game over screen: an image with the winner, top 3 and 3 awards. Leaves out `personal` questions
- [x] Timer slider can be dragged, with a bigger touch area. Text on screen can't be highlighted
- [x] Tapping the room code copies the invite link
- [x] 10 players on a phone: Start Game stays on screen, and the Spotlight screen fits
- [x] Team mode for 4+ players, always on from 11, rooms up to 20. Each team guesses its own player; everyone gets at least one turn
- [x] Removing the Spotlight player during their reveal no longer crashes the server, and the game moves on
- [x] Stumped Everyone and Open Book cover the whole ranking
- [x] No two players with the same name in a room
- [x] Bonus round at the end of each round: everyone ranks the same five friends, scored against the group's average order. 6+ players, Mix and Close Friends only
- [x] Sudden Death: a tie for 1st is settled by guessing someone who isn't tied, with everyone else backing a side
- [x] A player whose connection drops mid-game rejoins by themselves (their screen used to freeze until a reload)
- [x] Group Mind award for the bonus rounds
- [x] Save each game: date, players, rounds, mood, length, finished, nicknames, scores. Nicknames deleted after a year (first 30 days, changed by request)
- [x] Show game stats on the admin page (`peanut-landing` PR #5)

# Same question for both Spotlight players, and the friends round from 5 players

- [x] Team games: pairs across the teams rank the same cards, then share the Spotlight
- [x] No partner, a second turn or a replacement: they rank the other player's cards during the turn
- [x] Friends round starts at 5 players (solo games only)
- [x] Tests, and full games in the browser

# Leaderboard between rounds

- [x] After each round except the last: "Round 1 Complete", the leaderboard, and places moved from round 2 on
- [x] One tap by the host starts the next round. The timer starts then
- [x] A second tap on the last reveal can't skip it
- [x] Tests, and browser games with 2, 3 and 10 players

# Accidental lock-ins

- [x] Lock In asks "Keep this order?" if no card was moved. Double taps don't count as a yes
- [x] "Change my order" after locking in, until everyone has
- [x] Same for guesses and Sudden Death
- [x] No error message when a lock-in lands just after the game moved on
- [x] Tests, and a browser check of double taps, undo and reload

# Comprehensive test, 2-20 players

- [x] Full games at every size, solo and teams, all moods, with scores checked independently
- [x] Full games with real browsers, and games with random drop-outs, removals, late joins and stray taps
- [x] Ranking and guessing no longer wait for someone who dropped out
- [x] 2 players: the game waits for the other player and says they're offline, and the second reveal can't get stuck
- [x] Removed players are told, and sent to the title screen
- [x] Someone who dropped out of the lobby can't block a 2-player game
- [x] A malformed message or an error while handling one can't take the server down
- [x] An early end stops the timer. Other people dropping out no longer restarts the reveal countdown
- [x] Lobby settings carry over when the host leaves
- [x] Removing a player and End Game ask first
- [x] Bigger touch areas in the lobby, and full names on the reveal when there's room
- [x] `test-dropouts.js`

# One score box on the reveal

- [x] Totals in one box at the bottom, with "+X" once all five cards are up. Same for teams and 2 players

# How a team's guess is made

- [x] After locking in: the spot each locked-in teammate gave every card, and the average
- [x] An animation before each team's first reveal was built, then removed: the live view already explains it
- [x] No "Change my order" on a guess made with teammates, so nobody can steer the average after seeing it

# Team game bugs

- [x] "Guess Locked In!" shows the question and who it's about
- [x] An unfinished order survives a refresh, and the Spotlight player reconnecting
- [x] Removing the second Sudden Death player after the first reveal: a winner instead of a crash
- [x] A double tap reveals one card
- [x] The game waits if everyone loses their connection
- [x] The team average is resent when someone returns, drops out or is removed
- [x] A tap on Next survives a reconnect
- [x] People still choosing how to join aren't counted as teammates
- [x] A leftover timer can't change whose turn it is after Play Again
- [x] Errors in timers are logged
- [x] Tests, 150 full games and 76 with random drop-outs at 2-20 players, and team Sudden Death in browsers

# Name limit

- [x] 12 characters instead of 20, so names fit in the lobby, leaderboard and questions
- [x] Room for all 12: the reveal leaderboard up to 7 players, and the team lobby, where the host's name is orange instead of tagged

# Rounds in team games

- [x] A round is everyone on the team going once, with new cards and the team scores between rounds
- [x] In uneven teams, the person going twice changes each round
- [x] Suggested rounds by player count. Teams: 3 for 4, 2 for 5-8, 1 for 9+. Solo: 3 for 2-3, 2 for 4-6, 1 for 7+
- [x] Tests, 114 full games and 24 with random drop-outs, and the lobby and round results in browsers

# Cards that mean the same thing

- [x] Read all 165 decks and replaced 85 cards that repeated another one ("Silence" and "Nobody talking to you")
- [x] Style guide says to check for this

# One person can't hold up the game

- [x] A 15-second countdown once more than half have tapped Next: solo, bonus round, teams and Sudden Death
- [x] The host can continue without the others in solo too
- [x] Your own cards start in a random order instead of the deck's
- [x] Team games: the revealer picks which card to show next, as in solo. Bonus round and tie-breakers stay 5th to 1st
- [x] Ghost roommate deck replaced with stores, and 51 unclear cards reworded across the other decks
- [x] Sudden Death reveal: score bars that fill toward 10, with who picked each player underneath if anyone did

# Feedback

- [x] "How was your game?" on the final results opens a box to write in. It stays open if someone taps Play Again
- [x] Saved in D1 with the nickname and game, and shown on the admin page (peanut-landing)

# Points build up during the reveal

- [x] "+N" beside each total grows with every card, then is added to the total about a second after the last one
- [x] Solo, bonus round, 2 players and teams. Sudden Death already moved with each card

# Pause the game (host only)

- [x] Server: pause and resume timers, ignore moves while paused, hold seats, end after an hour
- [x] The first person back becomes host if everyone dropped out
- [x] Pause screen covering the cards, "Pause Game" in the host menu
- [x] `server/test-pause.js`, all other suites, and real browser games (solo, 2 players, teams)

## Review

The game screen stays loaded under the pause screen, so card orders survive. Render's free plan can still stop the server if everyone's phone is asleep for about 15 minutes.

# Only the host leaves the final results

- [x] Server refuses Play Again from anyone but the host
- [x] Others see who can start the next game; early taps are ignored
- [x] Checks in `test-dropouts.js`, all suites, and browser games (solo, 2 players, teams)

## Review

Nothing was on a timer: any player's tap on Play Again moved everyone, and a double tap on "See Final Results" could land on it.
