// Daily player stats. Room state is in-memory and Render's disk is wiped on every
// restart, so counts live in Cloudflare D1, reached over its REST API. Without
// credentials we fall back to memory, which is only useful for local development.
// Days are calendar days in STATS_TIMEZONE.

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
// Overridden only by test-admin-stats.js
const API_BASE = process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4';
export const isPersistent = Boolean(ACCOUNT_ID && DATABASE_ID && API_TOKEN);
export const timezone = process.env.STATS_TIMEZONE || 'UTC';

const SCHEMA = [
    { sql: 'CREATE TABLE IF NOT EXISTS daily_players (day TEXT NOT NULL, player_id TEXT NOT NULL, PRIMARY KEY (day, player_id)) WITHOUT ROWID' },
    { sql: 'CREATE TABLE IF NOT EXISTS daily_games (day TEXT PRIMARY KEY, games INTEGER NOT NULL)' },
];

const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const today = () => dayFormat.format(new Date());

const memory = new Map(); // day -> { players: Set, games: number }

// Runs [{ sql, params }] in one request; returns the rows of each statement.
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
    return body.result.map((r) => r.results);
}

// Create the tables once per process, retrying next time if it fails.
let schemaReady = null;
async function query(batch) {
    schemaReady ??= send(SCHEMA).catch((err) => {
        schemaReady = null;
        throw err;
    });
    await schemaReady;
    return send(batch);
}

async function record(players, isNewGame) {
    const ids = players.map((p) => p.deviceId || p.sessionToken);
    const day = today();
    if (!isPersistent) {
        const entry = memory.get(day) || { players: new Set(), games: 0 };
        ids.forEach((id) => entry.players.add(id));
        if (isNewGame) entry.games++;
        memory.set(day, entry);
        return;
    }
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
    await query(batch);
}

// Fire-and-forget: a stats outage must never affect a game.
const logFailure = (err) => console.error('Failed to record stats:', err.message);

export function recordGameStart(room) {
    record(Object.values(room.players).filter((p) => p.connected), true).catch(logFailure);
}

export function recordMidGameJoin(player) {
    record([player], false).catch(logFailure);
}

// Oldest first, ending today. Days without games are included as zeros.
export async function getDailyStats(numDays) {
    const end = Date.parse(today()); // UTC midnight, so stepping by 24h is DST-safe
    const days = Array.from({ length: numDays }, (_, i) =>
        new Date(end - (numDays - 1 - i) * 86400000).toISOString().slice(0, 10)
    );
    if (!isPersistent) {
        return days.map((date) => {
            const entry = memory.get(date);
            return { date, players: entry?.players.size || 0, games: entry?.games || 0 };
        });
    }
    const [playerRows, gameRows] = await query([
        { sql: 'SELECT day, COUNT(*) AS players FROM daily_players WHERE day >= ? GROUP BY day', params: [days[0]] },
        { sql: 'SELECT day, games FROM daily_games WHERE day >= ?', params: [days[0]] },
    ]);
    const players = new Map(playerRows.map((r) => [r.day, r.players]));
    const games = new Map(gameRows.map((r) => [r.day, r.games]));
    return days.map((date) => ({ date, players: players.get(date) || 0, games: games.get(date) || 0 }));
}
