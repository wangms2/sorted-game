// Self-contained: starts its own server(s) and a fake D1 endpoint (needs Node 22.13+
// for node:sqlite; the server itself does not).
// Run: node test-admin-stats.js
import { spawn } from 'child_process';
import { createServer } from 'http';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';

const cwd = path.dirname(fileURLToPath(import.meta.url));
const PASSWORD = 'test-password';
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
const fakeD1 = createServer(async (req, res) => {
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
    for (const k of ['ADMIN_PASSWORD', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_D1_DATABASE_ID', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_BASE', 'STATS_TIMEZONE']) delete base[k];
    const child = spawn('node', ['index.js'], { cwd, env: { ...base, PORT: port, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    for (let i = 0; i < 50; i++) {
        try { await fetch(`http://localhost:${port}/health`); return child; } catch { await sleep(100); }
    }
    throw new Error('Server did not start');
}

async function getStats(port, password = PASSWORD, days = 7) {
    const res = await fetch(`http://localhost:${port}/api/admin/stats?days=${days}`, {
        headers: { Authorization: `Bearer ${password}` },
    });
    return { status: res.status, body: await res.json() };
}
const last = (r) => r.body.days[r.body.days.length - 1];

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
    const lobby = await getStats(port);
    sockets[0].emit('start_game', { totalRounds: 1, timerSeconds: 0 });
    await until(() => sockets.every((s) => s.room.phase === 'ranking'));
    await sleep(100);
    return { sockets, roomCode, lobby };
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

    for (const [name, port, env] of [
        ['memory', 3192, {}],
        ['d1', 3193, D1_ENV],
    ]) {
        console.log(`\n${name} storage`);
        children.push(await startServer(port, { ADMIN_PASSWORD: PASSWORD, ...env }));

        check('wrong password is rejected', (await getStats(port, 'nope')).status === 401);
        check('missing password is rejected', (await fetch(`http://localhost:${port}/api/admin/stats`)).status === 401);
        const empty = await getStats(port);
        check('returns 7 zero-filled days', empty.body.days.length === 7 && empty.body.days.every((d) => d.players === 0 && d.games === 0));
        check('reports whether storage is persistent', empty.body.persistent === (name === 'd1'));
        check('unknown range falls back to 30 days', (await getStats(port, PASSWORD, 9999)).body.days.length === 30);

        const g1 = await playGame(port, [A, B, C]);
        check('sitting in a lobby is not counted', last(g1.lobby).players === 0);
        check('3 players, 1 game', last(await getStats(port)).players === 3 && last(await getStats(port)).games === 1);
        check('device IDs are not sent to clients', !JSON.stringify(g1.sockets.map((s) => s.room)).includes('device-'));

        const late = player(port);
        late.emit('join_room', { roomCode: g1.roomCode, playerName: 'Late', deviceId: D });
        await until(() => late.room);
        late.emit('join_as_guesser');
        await sleep(200);
        check('mid-game guesser adds a player, not a game', last(await getStats(port)).players === 4 && last(await getStats(port)).games === 1);

        g1.sockets[2].disconnect();
        await sleep(100);
        const sub = player(port);
        sub.emit('join_room', { roomCode: g1.roomCode, playerName: 'Sub', deviceId: 'device-eeee' });
        await until(() => sub.room);
        const options = Object.values(sub.room.players).find((p) => p.joinOptions).joinOptions;
        sub.emit('rejoin_as', { targetPlayerId: options.disconnectedPlayers[0].id });
        await sleep(200);
        check('taking over a seat counts the new person', last(await getStats(port)).players === 5);

        const g2 = await playGame(port, [A, B]);
        check('returning players are counted once', last(await getStats(port)).players === 5 && last(await getStats(port)).games === 2);

        const g3 = await playGame(port, [undefined, { bad: true }]);
        check('missing or invalid device IDs fall back to the session', last(await getStats(port)).players === 7);

        if (name === 'd1') {
            // A second server sees the same data, i.e. counts survive a restart
            children.push(await startServer(3195, { ADMIN_PASSWORD: PASSWORD, ...D1_ENV }));
            const restarted = last(await getStats(3195));
            check('counts survive a restart', restarted.players === 7 && restarted.games === 3);

            d1Down = true;
            const { sockets } = await (async () => {
                const s = [player(port), player(port)];
                s[0].emit('create_room', { playerName: 'X', deviceId: A });
                await until(() => s[0].room);
                s[1].emit('join_room', { roomCode: s[0].room.code, playerName: 'Y', deviceId: B });
                await until(() => s[1].room);
                s[0].emit('start_game', { totalRounds: 1, timerSeconds: 0 });
                await until(() => s[1].room.phase === 'ranking');
                return { sockets: s };
            })();
            check('games still start when the database is down', true);
            check('stats endpoint reports the outage', (await getStats(port)).status === 502);
            children.push(await startServer(3196, { ADMIN_PASSWORD: PASSWORD, ...D1_ENV }));
            check('server starts while the database is down', (await getStats(3196)).status === 502);
            d1Down = false;
            check('and recovers without a restart', last(await getStats(3196)).players === 7);
            sockets.forEach((s) => s.disconnect());
        }
        [...g1.sockets, ...g2.sockets, ...g3.sockets, late, sub].forEach((s) => s.disconnect());
    }

    console.log('\nno password configured');
    children.push(await startServer(3194, {}));
    check('endpoint is disabled', (await getStats(3194, '')).status === 503);
} catch (err) {
    failed++;
    console.error(err);
} finally {
    children.forEach((c) => c.kill());
    fakeD1.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
