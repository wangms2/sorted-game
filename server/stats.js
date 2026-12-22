// Daily player stats. Room state is in-memory and Render's disk is wiped on every
// restart, so counts live in Upstash Redis (REST API). Without credentials we fall
// back to memory, which is only useful for local development.
//
// Keys, per calendar day in STATS_TIMEZONE:
//   sorted:players:YYYY-MM-DD  set of anonymous player IDs
//   sorted:games:YYYY-MM-DD    number of games started

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, '');
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
export const isPersistent = Boolean(REDIS_URL && REDIS_TOKEN);
export const timezone = process.env.STATS_TIMEZONE || 'UTC';

const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const today = () => dayFormat.format(new Date());
const playersKey = (day) => `sorted:players:${day}`;
const gamesKey = (day) => `sorted:games:${day}`;

const memory = new Map(); // day -> { players: Set, games: number }

async function redis(commands) {
    const res = await fetch(`${REDIS_URL}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands),
        signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Redis responded ${res.status}`);
    const results = await res.json();
    const failed = results.find((r) => r.error);
    if (failed) throw new Error(failed.error);
    return results.map((r) => r.result);
}

async function record(players, games) {
    const ids = players.map((p) => p.deviceId || p.sessionToken);
    const day = today();
    if (!isPersistent) {
        const entry = memory.get(day) || { players: new Set(), games: 0 };
        ids.forEach((id) => entry.players.add(id));
        entry.games += games;
        memory.set(day, entry);
        return;
    }
    const commands = [['SADD', playersKey(day), ...ids]];
    if (games) commands.push(['INCRBY', gamesKey(day), games]);
    await redis(commands);
}

// Fire-and-forget: a stats outage must never affect a game.
const logFailure = (err) => console.error('Failed to record stats:', err.message);

export function recordGameStart(room) {
    record(Object.values(room.players).filter((p) => p.connected), 1).catch(logFailure);
}

export function recordMidGameJoin(player) {
    record([player], 0).catch(logFailure);
}

// Oldest first, ending today.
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
    const results = await redis([
        ...days.map((d) => ['SCARD', playersKey(d)]),
        ['MGET', ...days.map(gamesKey)],
    ]);
    const games = results[numDays];
    return days.map((date, i) => ({ date, players: results[i], games: Number(games[i]) || 0 }));
}
