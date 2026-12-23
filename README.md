# Sorted!

A real-time multiplayer party game where players rank things, guess each other's rankings, and argue about who's right.

**2–20 players** | **Browser-based** | **No sign-up required**

## How It Works

1. **Rank** — Each player gets a different deck (e.g. "Love Languages") with a single clear prompt and 5 cards to rank from most to least.
2. **Guess** — One player at a time is in the "Spotlight." Everyone else sees their cards and tries to guess how they ranked them.
3. **Reveal** — The Spotlight player reveals their ranking one card at a time, sparking debates and scoring points.
4. **Score** — Exact match = 2 pts, off-by-one = 1 pt. Spotlight player earns 1 pt for each card someone guessed exactly.
5. **Repeat** — Cycle through all players, then start a new round with fresh decks.

## Tech Stack

| Layer | Choice |
|-------|--------|
| Frontend | React 19, Vite 6, Tailwind CSS 4, dnd-kit |
| Backend | Node.js, Express, Socket.io 4 |
| State | In-memory (no database) |
| Drag & Drop | dnd-kit (touch + mouse) |

## Quick Start

### Development

```bash
# Install dependencies
cd server && npm install
cd ../client && npm install

# Start the server (port 3001)
cd ../server && npm run dev

# Start the client (port 5173, proxies to server)
cd ../client && npm run dev
```

Open `http://localhost:5173` in multiple tabs to test.

### Production

```bash
# From root
npm run install:all
npm run build
npm start
```

The server serves the built client and runs on `PORT` (default 3001).

## Player Counts

The server counts unique daily players and games started. A player is a browser that was in a game when it started, or joined one partway through. Each browser gets a random anonymous ID; names are not stored. The counts are shown on the shared admin page at [peanutbuilds.com/admin](https://peanutbuilds.com/admin), which lives in the `peanut-landing` repo.

Set these environment variables on the server:

| Variable | Purpose |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, `CLOUDFLARE_API_TOKEN` | The Cloudflare D1 database that stores the counts. The token needs the D1 Edit permission. Tables are created automatically. Without all three, nothing is counted. |
| `STATS_TIMEZONE` | Optional. Where a "day" starts and ends. Default `America/New_York`, which the admin page also uses. |

## Project Structure

```
├── client/           # React frontend (Vite)
│   └── src/
│       ├── components/screens/   # 8 game screens
│       ├── components/ui/        # Timer component
│       ├── hooks/                # useSocket, useGameState
│       └── context/              # GameContext (room state)
├── server/           # Node.js backend
│   ├── index.js      # Express + Socket.io entry point
│   ├── roomManager.js # Room lifecycle, reconnection
│   ├── gameEngine.js  # Game logic, scoring, timers
│   ├── deckManager.js # Card dealing
│   └── stats.js       # Daily player counts, written to Cloudflare D1
├── shared/
│   ├── deck.json      # 4,225 cards (169 decks x 25 cards), generated
│   └── socketEvents.js
├── PLAN.md           # Full technical plan
└── Procfile          # Deployment
```

## Game Features

- **Different content per player** — Each player gets a unique deck each round
- **169 decks** spanning deep (love languages, values), mid (habits, group roles, petty grudges) and light (foods, silly hypotheticals) themes
- **Mood setting** in the lobby: New Friends skips personal decks, Close Friends deals them first, Mix uses everything
- **Reconnection** — Session tokens allow rejoining after refresh or disconnect (60s grace period)
- **Auto-reveal** — If the Spotlight player disconnects, cards auto-reveal after 10 seconds
- **Mobile-friendly** — Touch drag-and-drop via dnd-kit sensors
- **No database** — Rooms are ephemeral, in-memory only

## Tests

```bash
# Start server first
cd server && npm start &

# Run all test suites
node test-phase1.js
node test-comprehensive.js
node test-phase3.js
node test-phase4.js
node test-phase5.js
node test-phase6.js
node test-phase7-autoreveal.js
```

227 tests covering room management, game flow, scoring, edge cases, and disconnection handling.
