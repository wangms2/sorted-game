// Daily player stats. Room state is in-memory and Render's disk is wiped on every
// restart, so counts live in Cloudflare D1, reached over its REST API. Read by the
// shared admin page in the peanut-landing repo. Without credentials, nothing is
// recorded. Days are calendar days in STATS_TIMEZONE.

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
];

const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const today = () => dayFormat.format(new Date());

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

export function recordGameStart(room) {
    record(Object.values(room.players).filter((p) => p.connected), true).catch(logFailure);
}

export function recordMidGameJoin(player) {
    record([player], false).catch(logFailure);
}
