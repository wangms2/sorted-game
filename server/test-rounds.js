// Checks the leaderboard between rounds: when it shows, who can move on, and people coming and
// going while it's up. Starts its own server.
//   node test-rounds.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';

const PORT = 3183;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
    if (ok) passed++; else failed++;
}
const server = spawn('node', ['index.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { PATH: process.env.PATH, PORT },
    stdio: ['ignore', 'ignore', 'inherit'],
});
const sockets = [];
async function connect() {
    const s = io(`http://localhost:${PORT}`, { forceNew: true });
    s.on('room_updated', ({ room }) => { s.room = room; });
    s.on('error', ({ message }) => { s.error = message; });
    await new Promise((r) => s.on('connect', r));
    sockets.push(s);
    return s;
}
async function until(what, fn) {
    for (let i = 0; i < 100; i++) { if (fn()) return; await wait(30); }
    throw new Error(`Timed out: ${what}`);
}
const me = (s) => s.room.players[s.id];
async function newGame(count, totalRounds, timerSeconds = 0) {
    const all = [];
    for (let i = 0; i < count; i++) {
        const s = await connect();
        if (i) s.emit('join_room', { roomCode: all[0].room.code, playerName: `P${i}` });
        else s.emit('create_room', { playerName: 'P0' });
        await until('join', () => s.room);
        all.push(s);
    }
    all[0].emit('start_game', { totalRounds, timerSeconds });
    await until('start', () => all.every((s) => s.room.phase === 'ranking'));
    return all;
}
// Plays until the round is over. P0 guesses badly and the others guess well.
async function playRound(all) {
    const answers = {};
    all.forEach((s) => { answers[s.id] = me(s).cards.map((c) => c.id); s.emit('submit_ranking', { ranking: answers[s.id] }); });
    await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
    const isCoop = all[0].room.mode === 'coop';
    for (let turn = 0; turn < all.length; turn++) {
        if (!isCoop || !turn) {
            await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
            all.filter((s) => isCoop || s.id !== s.room.hotSeat.playerId).forEach((s) => {
                const answer = answers[s.room.hotSeat.targetPlayerId || s.room.hotSeat.playerId];
                s.emit('submit_guess', { guess: s === all[0] ? [...answer].reverse() : answer });
            });
            await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
        }
        for (let i = 0; i < 5; i++) all.find((s) => s.id === (s.room.hotSeat.targetPlayerId || s.room.hotSeat.playerId)).emit('reveal_next', { positionIndex: i });
        await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
        const before = all[0].room.hotSeat;
        // Everyone double-taps Next
        [...all, ...all].forEach((s) => s.emit('advance_round'));
        await until('next', () => all.every((s) => s.room.hotSeat?.playerId !== before.playerId || s.room.hotSeat.revealIndex < 5));
    }
    await wait(100);
}

async function solo() {
    const all = await newGame(3, 2, 30);
    const [host, guest] = all;
    await playRound(all);
    check('the leaderboard shows after round 1, even if everyone double-taps', all.every((s) => s.room.phase === 'scores' && s.room.currentRoundNumber === 1), host.room.phase);
    check('double taps show no errors', all.every((s) => !s.error), all.map((s) => s.error));
    check('no timer is running', !host.room.timerEndAt);
    guest.emit('advance_round', { startRound: 2 });
    host.emit('advance_round', { startRound: 3 });
    await until('refused', () => guest.error);
    check('only the host can start the next round', host.room.phase === 'scores');

    const late = await connect();
    late.emit('join_room', { roomCode: host.room.code, playerName: 'Late' });
    await until('late', () => late.room);
    late.emit('join_as_guesser');
    await until('late in', () => late.room.phase === 'scores' && !me(late).pendingMidGameChoice);
    check('someone can join while it is up', true);
    const token = me(guest).sessionToken;
    guest.close();
    const back = await connect();
    back.emit('reconnect', { sessionToken: token, roomCode: host.room.code });
    await until('back', () => back.room);
    check('or come back', back.room.phase === 'scores');
    host.emit('kick_player', { targetId: late.id });
    await until('removed', () => !host.room.players[late.id]);
    check('or be removed', host.room.phase === 'scores');

    const hostId = host.id;
    host.close();
    const rest = [back, all[2]];
    await until('new host', () => rest.every((s) => s.room.hostId !== hostId));
    const next = rest.find((s) => s.id === s.room.hostId);
    const scores = rest.map((s) => me(s).score);
    next.emit('advance_round', { startRound: 2 });
    next.emit('advance_round', { startRound: 2 });
    await until('round 2', () => rest.every((s) => s.room.phase === 'ranking'));
    check('if the host drops, the new host can start round 2', next.room.currentRoundNumber === 2 && rest.every((s) => !me(s).hasRanked && me(s).cards.length === 5));
    check('with a fresh timer', next.room.timerEndAt - next.room.serverNow > 29000);
    check('scores before the round are kept, to show who moved', rest.every((s, i) => me(s).scoreBefore === scores[i] && me(s).score === scores[i]), scores);
}

async function lastRound() {
    const all = await newGame(3, 1);
    await playRound(all);
    check('no leaderboard after the last round', all.every((s) => ['game_end', 'sudden_death'].includes(s.room.phase)), all[0].room.phase);
}

async function twoPlayers() {
    const all = await newGame(2, 2);
    await playRound(all);
    check('2 players get it too', all.every((s) => s.room.phase === 'scores'), all[0].room.phase);
    all[0].emit('advance_round', { startRound: 2 });
    await until('round 2', () => all.every((s) => s.room.phase === 'ranking' && s.room.currentRoundNumber === 2));
    await playRound(all);
    check('and the game ends after round 2', all.every((s) => s.room.phase === 'game_end'), all[0].room.phase);
}

await wait(1000);
await Promise.all([solo, lastRound, twoPlayers].map((test) => test().catch((err) => { failed++; console.error(test.name, err); })));
sockets.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
