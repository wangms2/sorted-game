import { randomUUID } from 'crypto';
import { winningTeam } from './teams.js';

// Daily player counts, a record of each game, and players' feedback. Room state is in-memory and Render's
// disk is wiped on every restart, so they live in Cloudflare D1, reached over its REST API. Read by the
// shared admin page in the peanut-landing repo. Without credentials, nothing is
// recorded. Days are calendar days in STATS_TIMEZONE.

const NAME_DAYS = 365; // nicknames are deleted after this many days, the rest is kept

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
// Overridden only by test-stats.js
const API_BASE = process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4';
const isEnabled = Boolean(ACCOUNT_ID && DATABASE_ID && API_TOKEN);
const timezone = process.env.STATS_TIMEZONE || 'America/New_York'; // must match the admin page

const SCHEMA = [
    { sql: 'CREATE TABLE IF NOT EXISTS daily_players (day TEXT NOT NULL, player_id TEXT NOT NULL, PRIMARY KEY (day, player_id)) WITHOUT ROWID' },
    { sql: 'CREATE TABLE IF NOT EXISTS daily_games (day TEXT PRIMARY KEY, games INTEGER NOT NULL)' },
    // mode: solo, teams or coop. rounds: turns per team in a team game. seconds and finished are
    // set when the game ends, so a game cut off by a restart has no seconds and stays unfinished.
    { sql: 'CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, day TEXT NOT NULL, started_at TEXT NOT NULL, players INTEGER NOT NULL, rounds INTEGER NOT NULL, mood TEXT NOT NULL, mode TEXT NOT NULL, timer INTEGER NOT NULL, seconds INTEGER, finished INTEGER NOT NULL DEFAULT 0, team_scores TEXT)' },
    { sql: 'CREATE INDEX IF NOT EXISTS games_by_start ON games (started_at)' },
    { sql: 'CREATE TABLE IF NOT EXISTS game_players (game_id TEXT NOT NULL, seat INTEGER NOT NULL, name TEXT, score INTEGER, team INTEGER, won INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (game_id, seat)) WITHOUT ROWID' },
    { sql: 'CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, day TEXT NOT NULL, sent_at TEXT NOT NULL, game_id TEXT, name TEXT, message TEXT NOT NULL)' },
];

const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const today = () => dayFormat.format(new Date());

const forgetNames = () => {
    const params = [new Date(Date.now() - NAME_DAYS * 86400000).toISOString()];
    return [
        { sql: 'UPDATE game_players SET name = NULL WHERE name IS NOT NULL AND game_id IN (SELECT id FROM games WHERE started_at < ?)', params },
        { sql: 'UPDATE feedback SET name = NULL WHERE name IS NOT NULL AND sent_at < ?', params },
    ];
};

// Runs [{ sql, params }] in one request.
async function send(batch) {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ batch }),
        signal: AbortSignal.timeout(5000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.success) {
        throw new Error(`D1 responded ${res.status}: ${body?.errors?.[0]?.message || 'no details'}`);
    }
}

// Create the tables once per process, retrying next time if it fails.
let schemaReady = null;
async function write(batch) {
    schemaReady ??= send(SCHEMA).catch((err) => {
        schemaReady = null;
        throw err;
    });
    await schemaReady;
    await send(batch);
}

async function record(players, isNewGame) {
    if (!isEnabled) return;
    const ids = players.map((p) => p.deviceId || p.sessionToken);
    const day = today();
    const batch = ids.map((id) => ({
        sql: 'INSERT OR IGNORE INTO daily_players (day, player_id) VALUES (?, ?)',
        params: [day, id],
    }));
    if (isNewGame) {
        batch.push({
            sql: 'INSERT INTO daily_games (day, games) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET games = games + 1',
            params: [day],
        });
    }
    await write(batch);
}

// Fire-and-forget: a stats outage must never affect a game.
const logFailure = (err) => console.error('Failed to record stats:', err.message);

// Ids of everyone who won: the best score, the Sudden Death winner, or the winning team
function winners(room, players) {
    if (room.mode === 'coop') return [];
    if (room.teamGame) return players.filter((p) => p.team === winningTeam(room.teamGame));
    const tiebreak = players.filter((p) => p.wonTiebreak);
    const best = Math.max(...players.map((p) => p.score));
    return tiebreak.length ? tiebreak : players.filter((p) => p.score === best);
}

// Saves everything known about the game so far, so the end still counts if saving the start failed
async function saveGame(room, isOver) {
    if (!isEnabled) return;
    const { id, startedAt, pausedMs } = room.statsGame;
    const players = Object.values(room.players).filter((p) => !p.pendingMidGameChoice && (p.statsGameId === id || p.connected));
    for (const player of players) {
        if (player.statsGameId !== id) Object.assign(player, { statsGameId: id, statsSeat: room.statsGame.seats++ });
    }
    const { teamGame } = room;
    const isFinished = isOver && !room.endedEarly;
    const won = isFinished ? winners(room, players) : [];
    const seconds = isOver ? Math.round(((room.endedAt || Date.now()) - startedAt - pausedMs) / 1000) : null;
    const batch = [{
        sql: `INSERT INTO games (id, day, started_at, players, rounds, mood, mode, timer, seconds, finished, team_scores) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET players = excluded.players, seconds = excluded.seconds, finished = excluded.finished, team_scores = excluded.team_scores`,
        params: [
            id, dayFormat.format(startedAt), new Date(startedAt).toISOString(), room.statsGame.seats, room.totalRounds, room.settings.mood,
            teamGame ? 'teams' : room.mode === 'coop' ? 'coop' : 'solo', room.settings.guessingTimerSeconds,
            seconds, Number(isFinished), teamGame && isOver ? JSON.stringify(teamGame.scores) : null,
        ],
    }, ...players.map((p) => ({
        sql: `INSERT INTO game_players (game_id, seat, name, score, team, won) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (game_id, seat) DO UPDATE SET name = excluded.name, score = excluded.score, won = excluded.won`,
        params: [id, p.statsSeat, p.name, isOver ? p.score : null, teamGame ? p.team : null, Number(won.includes(p))],
    })), ...forgetNames()];
    await write(batch);
}

// Called with every room update: saves the game once, when it ends
export function recordIfOver(room) {
    if (!isEnabled || room.phase !== 'game_end' || !room.statsGame || room.statsGame.isOver) return;
    room.statsGame.isOver = true;
    try {
        // The room can change before the start is saved, so work this out from a copy
        const ended = structuredClone({ ...room, statsGame: { ...room.statsGame, saving: null }, _previewTimer: null });
        room.statsGame.saving.then(() => saveGame(ended, true)).catch(logFailure);
    } catch (err) {
        logFailure(err);
    }
}

// Also forget names when the server starts, and daily, in case nobody plays for a while
if (isEnabled) {
    const forget = () => write(forgetNames()).catch(logFailure);
    forget();
    setInterval(forget, 86400000).unref();
}

export function recordGameStart(room) {
    room.endedEarly = false;
    room.endedAt = null;
    room.statsGame = { id: randomUUID(), startedAt: Date.now(), pausedMs: 0, seats: 0, isOver: false };
    room.statsGame.saving = saveGame(room, false).catch(logFailure);
    record(Object.values(room.players).filter((p) => p.connected), true).catch(logFailure);
}

export function recordMidGameJoin(player) {
    record([player], false).catch(logFailure);
}

// Resolves to whether it was saved
export async function saveFeedback(room, name, message) {
    if (!isEnabled) return false;
    try {
        await write([{
            sql: 'INSERT INTO feedback (id, day, sent_at, game_id, name, message) VALUES (?, ?, ?, ?, ?, ?)',
            params: [randomUUID(), today(), new Date().toISOString(), room.statsGame?.id ?? null, name, message],
        }]);
        return true;
    } catch (err) {
        logFailure(err);
        return false;
    }
}
