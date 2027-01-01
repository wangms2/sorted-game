# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Common Commands

### Development
- Install dependencies: `npm run install:all` (installs both server and client)
- Start server in development: `npm run dev` (runs `server/npm run dev` on port 3001)
- Start client in development: `cd client && npm run dev` (runs Vite on port 5173, proxies to server)
- Run both concurrently: start server in one terminal, client in another

### Production
- Build client: `npm run build` (builds to `client/dist/`)
- Start server: `npm start` (serves built client from `client/dist/` on `PORT` env var, default 3001)

### Testing
- Tests are located in `server/test-*.js`
- Run all test suites (server must be running):
  ```bash
  cd server && npm start &
  node test-phase1.js
  node test-comprehensive.js
  node test-phase3.js
  node test-phase4.js
  node test-phase5.js
  node test-phase6.js
  node test-phase7-autoreveal.js
  ```
- `node test-stats.js`, `node test-moods.js`, `node test-names.js`, `node test-bonus.js`, `node test-sudden-death.js`, `node test-teams.js`, `node test-rounds.js`, `node test-lock-in.js`, `node test-dropouts.js`, `node test-pause.js` and `node test-live-guesses.js` are self-contained and start their own servers. `node test-awards.js` needs no server.
- Over 299 tests covering room management, game flow, scoring, edge cases, and disconnection handling.

## Architecture Overview

### Project Structure
- `client/` – React 19 frontend (Vite, Tailwind CSS 4, dnd-kit)
  - `src/components/screens/` – 8 game screens (Landing, Lobby, Ranking, Guessing, HotSeatWaiting, Reveal, Scores, End)
  - `src/components/ui/` – Shared pieces (Card, Button, Timer, RankList, SortedTitle, Confetti, HostSidebar)
  - `src/hooks/` – `useSocket` (singleton connection with auto-reconnect), `useGameState` (derived state)
  - `src/context/` – `GameContext` (room state, ROOM_UPDATED handler)
- `server/` – Node.js backend (Express, Socket.io 4)
  - `index.js` – Express + Socket.io entry point
  - `roomManager.js` – Room lifecycle, reconnection logic
  - `gameEngine.js` – Game logic, scoring, timers
  - `deckManager.js` – Card dealing, round assignment
  - `stats.js` – Records daily unique players/games, and each game (`games`, `game_players`: settings, length, whether it finished, nicknames, scores), in Cloudflare D1 via its REST API. Nicknames are deleted after a year. Also saves feedback (`feedback`), sent from "How was your game?" on the final results (`FeedbackBox.jsx`). Shown on the shared admin page in the `peanut-landing` repo
- `shared/` – Shared between client and server
  - `deck.json` – 4,125 cards (165 decks × 25 cards). **Generated** — edit `scripts/deck-gen/` and run `npm run deck:build`.
  - `socketEvents.js` – Event constants (ESM)
- `PLAN.md` – Full technical plan with detailed game flow, data model, and implementation phases
- **ESM everywhere** – All `package.json` files have `"type": "module"`; use ES6 imports/exports.

### Game Flow
1. **Lobby** – Host picks the number of rounds (`server/rounds.js` suggests one by player count), 3+ players required to start.
2. **Per Round** – Server deals each player a unique deck with 5 cards and a single ranking prompt.
3. **Ranking Phase** – All players rank their own 5 cards on a subjective scale.
4. **Hot Seat Cycle** – For each player:
   - **Guessing Phase** – Other players see hot seat's cards + scale, guess ranking.
   - **Reveal Phase** – Hot seat reveals cards one at a time, scores awarded incrementally. The leaderboard shows the totals from before this reveal with a growing "+N" (`PointsGained.jsx`), added in about a second after the last card (`usePointsAdded`).
   - **Locking in** (`LockInButton.jsx`, `UnlockButton.jsx`, `unlock` in `gameEngine.js`): if no card was moved, the button asks "Keep this order?" first. "Change my order" takes a lock-in back until everyone has locked in. Not for anyone who can see their team's guess once locked in: teammates guessing together (`isGuessFinal`), and a Spotlight player on a second turn.
5. **Between rounds** (`scores` phase, `ScoresScreen.jsx`) – Leaderboard with places moved this round, until the host starts the next round. Not after the last round. Team games show each team's total and what it gained.
6. **Game End** – After all rounds, final scoreboard. Only the host can Play Again, which takes everyone to the lobby.

Phases: `"lobby"` | `"ranking"` | `"guessing"` | `"reveal"` | `"scores"` | `"sudden_death"` | `"game_end"`

### State Management
- **Room Object** – Server‑side in‑memory state (no database). Contains players, phase, round tracking, hot seat state, timers.
- **Per‑socket filtering** – `filterRoomForPlayer(room, socketId)` strips private data (other players' rankings, guesses, assignments, session tokens).
- **Reconnection** – Session tokens stored client‑side in localStorage; 60‑second grace period for rejoining.
- **Names** are unique within a room and 12 characters at most (`MAX_NAME` in `shared/socketEvents.js`). A dropped player rejoining with the same name on the same device gets their seat back.
- **Disconnection handling** – After 10 seconds away (`AWAY_MS`), ranking and guessing go on without a player, and a revealer's cards are revealed for them. 2-player games wait for the other player. With fewer than 2 people connected, ranking and guessing wait for someone to return (`hasTooFew`). The game ends if fewer than 2 people are left. Removed players are told and sent to the title screen.
- **Next after a reveal** (`NextButton.jsx`, `continueIfReady` in `gameEngine.js`): once more than half of the connected players have tapped, the rest get 15 seconds and then the game moves on. The host can also continue without them. 2-player games wait for both.
- **Pausing** (`server/pause.js`, `PauseScreen.jsx`): host only, from the crown menu (`room.pausedAt`, sent as `isPaused`). Timers stop and continue with at least 5 seconds left, the cards are covered, and nothing moves the game on: such events go through `onUnlessPaused` in `server/index.js`, and the checks in `gameEngine.js` and `suddenDeath.js` do nothing. Seats are held. It ends by itself after an hour.
- **Unfinished orders** (`draftRanking`, `draftGuess`) are sent back to their owner only, so a refresh or a remounted screen doesn't lose them.
- **Socket handlers** go through `on` in `server/index.js`, which logs errors instead of letting one crash every room. Timers go through `safely` for the same reason.

### Socket Events
Defined in `shared/socketEvents.js`. Key events:
- **Client → Server**: `CREATE_ROOM`, `JOIN_ROOM`, `RECONNECT`, `START_GAME`, `SUBMIT_RANKING`, `SUBMIT_GUESS`, `UNLOCK`, `PAUSE_GAME`, `RESUME_GAME`, `REVEAL_NEXT`, `ADVANCE_ROUND`, `PLAY_AGAIN`
- **Server → Client**: `ROOM_UPDATED` (filtered room), `TIMER_SYNC`, `ERROR`

### Deck Structure
- **Decks**: `id`, `label`, `prompt`, `tier` (`deep`/`mid`/`light`), `personal`, `cards` (25 per deck)
- **Mood** (host lobby setting, default Mix): New Friends skips `personal` decks, Close Friends deals them first, Mix uses all. See `dealRound` in `server/deckManager.js`.
- `label` is a short deck name; `prompt` is a short, direct question (60 characters max, never "Rank these by...") that says what goes at the top. Players never see the label.
- Guessers see `named` ("Where would {name} most want to live?", filled in by `NamedPrompt.jsx`) and each card's `guessText` ("their" instead of "your", made by `scripts/deck-gen/voice.mjs`). The player ranking sees `prompt` and `text`. Awards use `fact`, the same question as a statement, made by `scripts/deck-gen/statement.mjs`, and `list` (`lists.mjs`), which names the whole ranking.
- **Bonus round** (`server/bonusRound.js`, `server/friendQuestions.js`): with 5+ players in Mix or Close Friends, each round ends with everyone ranking the same five players. The answer is the group's average order, scored like a guess (+2/+1) with no spotlight points. It reuses the `ranking` and `reveal` phases (`room.bonus`, `hotSeat.isBonus`); the host reveals 5th to 1st. It only counts toward the Group Mind award.
- **Sudden Death** (`server/suddenDeath.js`, `SuddenDeathScreen.jsx`): a tie for 1st when a 3+ player game ends goes to the `sudden_death` phase. The tied players guess a new ranking by someone who isn't tied, and everyone else backs a side (never scored). If everyone is tied, the group's average order is the answer. Ties again go to more exact spots, then the first to lock in. Each player's part is on `player.duel`; the winner is `tiebreakWinnerId`.
- **Team games** (`server/teams.js`, `TeamRevealScreen.jsx`): the host's choice with 4–10 players, always on with 11+. Two teams (`player.team`). Each round, everyone ranks, then each turn puts one player per team in the Spotlight (`player.inSpotlight`), both teams guess **their own** player at the same time, and the two orders are revealed one after the other, each player choosing which card to show next (5th to 1st in a tie-breaker). Both players have the same question and cards (`player.hand`, dealt in pairs across the teams each round, or drawn for the turn). A team's guess is `groupOrder` of its members' guesses and earns the usual +2/+1. `TeamAverage.jsx` shows how the guesses average out, once you've locked in, from teammates who have too (`lockedPreview`). No spotlight points and no bonus round. A round lasts until everyone has had a turn (`turnsThisRound`). In uneven teams, someone on the smaller one goes twice in a round, and that player ranks new cards while their team guesses. A tie is one more turn with the same question for both teams (`hotSeat.isDuel`). Own guesses only count toward awards and the MVP. During guessing, each client's `hotSeat` is its own team's player.
- Each player receives a unique deck per round; a room sees every deck its mood allows before any repeats, including across Play Again.
- **Do not hand-edit `shared/deck.json`.** It is assembled from `scripts/deck-gen/deck-specs.mjs` (labels/prompts/tiers) and `scripts/deck-gen/decks-*.mjs` (cards) via `npm run deck:build`, which also validates the style guide in `scripts/deck-gen/AUTHORING.md`.

### Scoring
- **Guesser**: +2 exact match, +1 off‑by‑one (max 10 points per round)
- **Hot seat**: +1 for each exact match by each guesser (max 5 × number of guessers per round)

### Awards Night
- `client/src/utils/awards.js` picks up to 6 end-of-game awards from `room.gameHistory`: 3 rare moments, then regular ones, favoring players without an award yet. Not shown with 2 players.
- `ShareButton.jsx` shares an image of the results, drawn by `client/src/utils/shareImage.js`: winner, top 3 and 3 awards. Awards that quote a `personal` deck (`isPersonal`) stay off it.

## Important Notes from Project Guidelines

### Plan Mode & Verification
- Enter plan mode for any non‑trivial task (3+ steps or architectural decisions).
- After a correction from the user, update `tasks/lessons.md` with the pattern and write rules to prevent the same mistake.
- Never mark a task complete without proving it works. Run tests, check logs, demonstrate correctness.
- For non‑trivial changes, pause and ask “is there a more elegant way?” but avoid over‑engineering simple fixes.

### Subagent Strategy
- Use subagents liberally to keep the main context window clean.
- Offload research, exploration, and parallel analysis to subagents.
- One task per subagent for focused execution.

### Autonomous Bug Fixing
- When given a bug report, just fix it. Don’t ask for hand‑holding.
- Point at logs, errors, failing tests—then resolve them.
- Zero context switching required from the user.

### General Principles
- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **No Laziness**: Find root causes. No temporary fixes. Senior developer standards.
- **Plan First**: Write plan to `tasks/todo.md` with checkable items and verify before starting implementation.
- **Track Progress**: Mark items complete as you go.
- **Explain Changes**: High‑level summary at each step.
- **Document Results**: Add review section to `tasks/todo.md`.
- **Capture Lessons**: Update `tasks/lessons.md` after corrections.

## Additional Context
- The game is designed for 2–20 players (teams from 4, always teams from 11), browser‑based, no sign‑up required.
- All state is ephemeral (in‑memory). Rooms are not persisted. The only persisted data is stats (`server/stats.js`).
- Mobile‑friendly touch drag‑and‑drop via dnd‑kit sensors.
- The client proxies API requests to the server via Vite config.