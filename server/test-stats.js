// Self-contained: starts its own server(s) and a fake D1 endpoint (needs Node 22.13+
// for node:sqlite; the server itself does not).
// Run: node test-stats.js
import { spawn } from 'child_process';
import { createServer } from 'http';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';

const cwd = path.dirname(fileURLToPath(import.meta.url));
let passed = 0;
let failed = 0;
function check(label, ok) {
    if (ok) passed++; else failed++;
    console.log(`${ok ? '  PASS' : '  FAIL'} ${label}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fake of D1's REST /query endpoint, running the real SQL in SQLite
const db = new DatabaseSync(':memory:');
let d1Down = false;
let requests = 0;
const fakeD1 = createServer(async (req, res) => {
    requests++;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const reply = (status, body) => res.writeHead(status).end(JSON.stringify(body));
    if (req.url !== '/accounts/acct/d1/database/dbid/query' || req.headers.authorization !== 'Bearer tok') {
        return reply(403, { success: false, errors: [{ message: 'Authentication error' }] });
    }
    if (d1Down) return reply(500, { success: false, errors: [{ message: 'down' }] });
    try {
        const result = JSON.parse(raw).batch.map(({ sql, params = [] }) => ({
            success: true, results: db.prepare(sql).all(...params),
        }));
        reply(200, { success: true, errors: [], result });
    } catch (err) {
        reply(400, { success: false, errors: [{ message: err.message }] });
    }
});

async function startServer(port, env) {
    const base = { ...process.env };
    for (const k of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_D1_DATABASE_ID', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_BASE', 'STATS_TIMEZONE']) delete base[k];
    const child = spawn('node', ['index.js'], { cwd, env: { ...base, PORT: port, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    for (let i = 0; i < 50; i++) {
        try { await fetch(`http://localhost:${port}/health`); return child; } catch { await sleep(100); }
    }
    throw new Error('Server did not start');
}

// What the shared admin page would read
const totals = () => ({
    players: db.prepare('SELECT COUNT(*) AS n FROM daily_players').get().n,
    games: db.prepare('SELECT COALESCE(SUM(games), 0) AS n FROM daily_games').get().n,
});
const counted = (players, games) => totals().players === players && totals().games === games;

function player(port) {
    const socket = io(`http://localhost:${port}`, { forceNew: true });
    socket.on('room_updated', ({ room }) => { socket.room = room; });
    return socket;
}
async function until(fn) {
    for (let i = 0; i < 50; i++) { if (fn()) return; await sleep(50); }
    throw new Error('Timed out waiting for room state');
}

async function playGame(port, deviceIds) {
    const sockets = deviceIds.map(() => player(port));
    sockets[0].emit('create_room', { playerName: 'P0', deviceId: deviceIds[0] });
    await until(() => sockets[0].room);
    const roomCode = sockets[0].room.code;
    for (let i = 1; i < sockets.length; i++) {
        sockets[i].emit('join_room', { roomCode, playerName: `P${i}`, deviceId: deviceIds[i] });
        await until(() => sockets[i].room);
    }
    const requestsInLobby = requests;
    sockets[0].emit('start_game', { totalRounds: 1, timerSeconds: 0 });
    await until(() => sockets.every((s) => s.room.phase === 'ranking'));
    await sleep(100);
    return { sockets, roomCode, requestsInLobby };
}

const D1_ENV = {
    CLOUDFLARE_API_BASE: 'http://localhost:3191',
    CLOUDFLARE_ACCOUNT_ID: 'acct',
    CLOUDFLARE_D1_DATABASE_ID: 'dbid',
    CLOUDFLARE_API_TOKEN: 'tok',
};
const children = [];
try {
    await new Promise((r) => fakeD1.listen(3191, r));
    const A = 'device-aaaa', B = 'device-bbbb', C = 'device-cccc', D = 'device-dddd';

    const port = 3193;
    children.push(await startServer(port, D1_ENV));

    const g1 = await playGame(port, [A, B, C]);
    check('sitting in a lobby is not counted', g1.requestsInLobby === 0);
    check('3 players, 1 game', counted(3, 1));
    check('device IDs are not sent to clients', !JSON.stringify(g1.sockets.map((s) => s.room)).includes('device-'));

    const late = player(port);
    late.emit('join_room', { roomCode: g1.roomCode, playerName: 'Late', deviceId: D });
    await until(() => late.room);
    late.emit('join_as_guesser');
    await sleep(200);
    check('mid-game guesser adds a player, not a game', counted(4, 1));

    g1.sockets[2].disconnect();
    await sleep(100);
    const sub = player(port);
    sub.emit('join_room', { roomCode: g1.roomCode, playerName: 'Sub', deviceId: 'device-eeee' });
    await until(() => sub.room);
    const options = Object.values(sub.room.players).find((p) => p.joinOptions).joinOptions;
    sub.emit('rejoin_as', { targetPlayerId: options.disconnectedPlayers[0].id });
    await sleep(200);
    check('taking over a seat counts the new person', counted(5, 1));

    const g2 = await playGame(port, [A, B]);
    check('returning players are counted once', counted(5, 2));

    const g3 = await playGame(port, [undefined, { bad: true }]);
    check('missing or invalid device IDs fall back to the session', counted(7, 3));

    // A new process adds to the same data. Start it during an outage.
    d1Down = true;
    children.push(await startServer(3195, D1_ENV));
    const g4 = await playGame(3195, [A, B]);
    check('games still start when the database is down', g4.sockets[1].room.phase === 'ranking' && counted(7, 3));
    d1Down = false;
    const g5 = await playGame(3195, [A, B]);
    check('counting resumes without a restart, on top of earlier counts', counted(7, 4));

    const before = requests;
    children.push(await startServer(3194, {}));
    const g6 = await playGame(3194, [A, B]);
    check('nothing is sent without credentials', requests === before);

    [g1, g2, g3, g4, g5, g6].forEach((g) => g.sockets.forEach((s) => s.disconnect()));
    [late, sub].forEach((s) => s.disconnect());
} catch (err) {
    failed++;
    console.error(err);
} finally {
    children.forEach((c) => c.kill());
    fakeD1.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
