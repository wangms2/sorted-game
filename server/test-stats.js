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
    const requestsBefore = requests;
    const sockets = deviceIds.map(() => player(port));
    sockets[0].emit('create_room', { playerName: 'P0', deviceId: deviceIds[0] });
    await until(() => sockets[0].room);
    const roomCode = sockets[0].room.code;
    for (let i = 1; i < sockets.length; i++) {
        sockets[i].emit('join_room', { roomCode, playerName: `P${i}`, deviceId: deviceIds[i] });
        await until(() => sockets[i].room);
    }
    const requestsInLobby = requests - requestsBefore;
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
    await sleep(300); // it clears old nicknames first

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

    // Each game is saved when it starts, and again when it ends
    const game = (where) => db.prepare(`SELECT * FROM games WHERE ${where} ORDER BY started_at DESC LIMIT 1`).get();
    const playersIn = (id) => db.prepare('SELECT * FROM game_players WHERE game_id = ? ORDER BY seat').all(id);
    const g7 = await playGame(port, [A, B, C]);
    let saved = game('1 = 1');
    check('a game is saved when it starts, as unfinished', saved.players === 3 && saved.rounds === 1 && saved.mood === 'mix' && saved.mode === 'solo' && saved.finished === 0 && saved.seconds === null);
    check('with nicknames and no scores yet', playersIn(saved.id).map((p) => `${p.name}${p.score}`).sort().join() === 'P0null,P1null,P2null');
    const everyone = g7.sockets;
    const gamesBefore = db.prepare('SELECT COUNT(*) AS n FROM games').get().n;
    let isTie = false;
    for (let turn = 0; everyone[0].room.phase !== 'game_end' && turn < 20; turn++) {
        const { phase, hotSeat } = everyone[0].room;
        const key = () => [everyone[0].room.phase, everyone[0].room.hotSeat?.playerId].join();
        const was = key();
        if (phase === 'ranking') everyone.forEach((s) => s.emit('submit_ranking', { ranking: s.room.players[s.id].cards.map((c) => c.id) }));
        if (phase === 'guessing') everyone.filter((s) => s.id !== hotSeat.playerId).forEach((s) => s.emit('submit_guess', { guess: s.room.hotSeat.cards.map((c) => c.id) }));
        if (phase === 'reveal') {
            for (let i = 0; i < 5; i++) everyone.find((s) => s.id === hotSeat.playerId).emit('reveal_next', { positionIndex: i });
            await until(() => everyone.every((s) => s.room.hotSeat?.revealIndex === 5));
            everyone.forEach((s) => s.emit('advance_round'));
        }
        if (phase === 'sudden_death') { isTie = true; everyone[0].emit('end_game'); }
        await until(() => key() !== was);
    }
    await sleep(200);
    saved = game(`id = '${saved.id}'`);
    const byName = Object.fromEntries(playersIn(saved.id).map((p) => [p.name, p]));
    const scores = Object.values(everyone[0].room.players);
    const top = Math.max(...scores.map((p) => p.score));
    check('the end adds scores, length and winner', saved.seconds !== null && saved.finished === Number(!isTie)
        && scores.every((p) => byName[p.name].score === p.score && byName[p.name].won === Number(!isTie && p.score === top)));
    check('one record per game', db.prepare('SELECT COUNT(*) AS n FROM games').get().n === gamesBefore);

    const g8 = await playGame(port, [A, B, C, D]);
    g8.sockets[0].emit('end_game');
    await sleep(200);
    saved = game('players = 4 AND seconds IS NOT NULL');
    check('a game the host ends early is unfinished, with a length and no winner', saved?.finished === 0 && playersIn(saved.id).every((p) => p.score === 0 && p.won === 0));

    const team = [];
    for (let i = 0; i < 4; i++) {
        const s = player(port);
        if (i) s.emit('join_room', { roomCode: team[0].room.code, playerName: `T${i}` });
        else s.emit('create_room', { playerName: 'T0' });
        await until(() => s.room);
        team.push(s);
    }
    team[0].emit('update_settings', { teams: true, totalRounds: 3 });
    team[0].emit('start_game', { timerSeconds: 0 });
    await until(() => team[0].room.phase === 'ranking');
    team[0].emit('end_game');
    await sleep(200);
    saved = game("mode = 'teams'");
    check('team games save rounds, team scores and sides', saved?.rounds === 3 && saved.team_scores === '[0,0]' && playersIn(saved.id).map((p) => p.team).sort().join() === '0,0,1,1');

    // Feedback, sent after the game or once someone has tapped Play Again
    const feedback = () => db.prepare('SELECT * FROM feedback ORDER BY sent_at').all();
    const tell = (s, data) => s.timeout(3000).emitWithAck('send_feedback', data).catch(() => null);
    check('feedback is saved with the nickname and game', (await tell(team[1], { message: '  Fun!  ' })).ok
        && feedback().length === 1 && feedback()[0].message === 'Fun!' && feedback()[0].name === 'T1' && feedback()[0].game_id === saved.id);
    team[0].emit('play_again');
    await until(() => team[1].room.phase === 'lobby');
    check('and after Play Again', (await tell(team[1], { message: 'Still writing' })).ok && feedback()[1].game_id === saved.id);
    const bad = await Promise.all([{}, null, { message: '   ' }, { message: 5 }, { message: 'x'.repeat(501) }].map((d) => tell(team[2], d)));
    const stranger = player(port);
    check('empty, too long or from nobody in a room is refused', bad.every((r) => r?.ok === false) && !(await tell(stranger, { message: 'Hi' })).ok && feedback().length === 2);
    stranger.disconnect();
    d1Down = true;
    check('the sender is told if it was not saved', (await tell(team[1], { message: 'Lost' })).ok === false);
    d1Down = false;
    db.prepare("INSERT INTO feedback VALUES ('older', '2020-01-01', ?, NULL, 'Someone', 'Nice')").run(new Date(Date.now() - 366 * 86400000).toISOString());

    for (const [id, days] of [['old', 366], ['recent', 364]]) {
        db.prepare("INSERT INTO games (id, day, started_at, players, rounds, mood, mode, timer) VALUES (?, '2020-01-01', ?, 1, 1, 'mix', 'solo', 60)").run(id, new Date(Date.now() - days * 86400000).toISOString());
        db.prepare("INSERT INTO game_players (game_id, seat, name, score) VALUES (?, 0, 'Someone', 12)").run(id);
    }
    children.push(await startServer(3189, D1_ENV));
    await sleep(300);
    check('nicknames are deleted after a year and scores are kept', playersIn('old')[0].name === null && playersIn('old')[0].score === 12 && playersIn('recent')[0].name === 'Someone');
    check('and from feedback', db.prepare("SELECT name, message FROM feedback WHERE id = 'older'").get().name === null && feedback().at(-1).name === 'T1');
    [...g7.sockets, ...g8.sockets, ...team].forEach((s) => s.disconnect());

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
