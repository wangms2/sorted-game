// Checks that a game carries on when people drop out, come back or are removed at bad moments.
// Starts its own server.
//   node test-dropouts.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { createRoom, joinRoom, removePlayer } from './roomManager.js';
import { startGame, playAgain } from './gameEngine.js';

const PORT = 3185;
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
    stdio: 'ignore',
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
async function newGame(count, { timerSeconds = 0, teams = false, mood = 'mix' } = {}) {
    const all = [];
    for (let i = 0; i < count; i++) {
        const s = await connect();
        if (i) s.emit('join_room', { roomCode: all[0].room.code, playerName: `P${i}` });
        else s.emit('create_room', { playerName: 'P0' });
        await until('join', () => s.room);
        all.push(s);
    }
    all[0].emit('update_settings', { teams, mood });
    await wait(50);
    all[0].emit('start_game', { totalRounds: 1, timerSeconds });
    await until('start', () => all.every((s) => s.room.phase === 'ranking'));
    return all;
}
const cardIds = (s) => me(s).cards.map((c) => c.id);
const rankAll = (all) => all.forEach((s) => s.emit('submit_ranking', { ranking: cardIds(s) }));
const inPhase = (all, phase) => until(phase, () => all.every((s) => s.room.phase === phase));

const AWAY = 12000; // a little longer than the server waits for someone who dropped out
const guess = (s) => s.emit('submit_guess', { guess: s.room.hotSeat.cards.map((c) => c.id) });

async function lastToRank() {
    const all = await newGame(4);
    rankAll(all.slice(0, 3));
    await wait(100);
    all[3].close();
    await wait(3000);
    check('someone who drops out has a moment to come back', all[0].room.phase === 'ranking');
    await wait(AWAY - 3000);
    check('then ranking goes on without them, even with no timer', all[0].room.phase === 'guessing', all[0].room.phase);
}

async function lastToGuess() {
    const all = await newGame(4);
    rankAll(all);
    await inPhase(all, 'guessing');
    const [a, b, c] = all.filter((s) => s.id !== s.room.hotSeat.playerId);
    [a, b].forEach(guess);
    await wait(100);
    c.close();
    await wait(AWAY);
    check('guessing goes on without someone who dropped out', a.room.phase === 'reveal', a.room.phase);
}

// Other people dropping out must not restart the countdown
async function awayRevealer() {
    const all = await newGame(6, { mood: 'new_friends' });
    rankAll(all);
    await inPhase(all, 'guessing');
    const spotlight = all.find((s) => s.id === s.room.hotSeat.playerId);
    const others = all.filter((s) => s !== spotlight);
    others.forEach(guess);
    await inPhase(all, 'reveal');
    spotlight.close();
    await wait(6000);
    others[0].close();
    await wait(6000);
    check("an absent player's cards are revealed for them", others[1].room.hotSeat.revealIndex === 5, others[1].room.hotSeat.revealIndex);
}

async function partnerDrops() {
    const [a, b] = await newGame(2);
    const token = me(b).sessionToken;
    b.close();
    await wait(100);
    rankAll([a]);
    await until('locked in', () => me(a).hasRanked);
    check('2 players: locking in works while the other is away, and the game waits', a.room.phase === 'ranking');
    const back = await connect();
    back.emit('reconnect', { sessionToken: token, roomCode: a.room.code });
    await until('back', () => back.room);
    rankAll([back]);
    await inPhase([a, back], 'guessing');
    [a, back].forEach(guess);
    await inPhase([a, back], 'reveal');
    const first = [a, back].find((s) => s.id === s.room.hotSeat.playerId);
    const second = first === a ? back : a;
    for (let i = 0; i < 5; i++) first.emit('reveal_next', { positionIndex: i });
    await until('revealed', () => first.room.hotSeat.revealIndex === 5);
    [a, back].forEach((s) => s.emit('advance_round'));
    await until('second reveal', () => first.room.hotSeat.coopPhase === 'reveal_second');
    second.close();
    await wait(AWAY);
    check('2 players: the second reveal happens even if that player is away', first.room.hotSeat.revealIndex === 5);
}

// A third person has opened the link when the host removes the other player
async function onlookers() {
    const [a, b] = await newGame(2);
    const c = await connect();
    c.emit('join_room', { roomCode: a.room.code, playerName: 'Third' });
    await until('waiting', () => c.room);
    c.emit('join_as_guesser');
    await until('refused', () => c.error);
    check('2-player games have no guessers', me(c).pendingMidGameChoice);
    rankAll([a, b]);
    await inPhase([a, b], 'guessing');
    a.emit('kick_player', { targetId: b.id });
    await until('over', () => a.room.phase === 'game_end' && c.room.phase === 'game_end');
    check('removing the only opponent ends the game', true);
    check('a removed player is told', b.error === 'The host removed you from the room', b.error);
}

async function dropsFromLobby() {
    const [a, b, c] = await Promise.all([connect(), connect(), connect()]);
    a.emit('create_room', { playerName: 'A' });
    await until('room', () => a.room);
    for (const [s, playerName] of [[b, 'B'], [c, 'C']]) {
        s.emit('join_room', { roomCode: a.room.code, playerName });
        await until('join', () => s.room);
    }
    const { sessionToken: token, id } = me(c);
    c.close();
    await until('gone', () => !a.room.players[id].connected);
    a.emit('start_game', { totalRounds: 1, timerSeconds: 0 });
    await inPhase([a, b], 'ranking');
    const back = await connect();
    back.emit('reconnect', { sessionToken: token, roomCode: a.room.code });
    await until('told', () => back.error);
    rankAll([a, b]);
    await inPhase([a, b], 'guessing');
    [a, b].forEach(guess);
    await inPhase([a, b], 'reveal');
    check("someone who dropped out of the lobby can't block a 2-player game", true);
}

async function endedWithTimer() {
    const [a, b, c] = await newGame(3, { timerSeconds: 30 });
    rankAll([a]);
    [b, c].forEach((s) => a.emit('kick_player', { targetId: s.id }));
    await until('over', () => a.room.phase === 'game_end');
    check('the timer stops when the game ends early', !a.room.timerEndAt);
    await wait(31000);
    check('and does not restart it', a.room.phase === 'game_end', a.room.phase);
}

async function oddMessages() {
    const [a] = await newGame(3);
    a.emit('reconnect', { sessionToken: 'x', roomCode: 5 });
    a.emit('submit_ranking', { ranking: [1, 2, 3, 4, { toString: 1 }] });
    a.emit('submit_ranking', { ranking: cardIds(a) });
    await until('still working', () => me(a).hasRanked);
    check('a malformed message does not take the server down', true);
}

// The Wi-Fi goes down for everyone
async function everyoneDrops(teams) {
    const label = teams ? 'teams' : 'solo';
    const all = await newGame(4, { teams });
    rankAll(all.slice(0, 2));
    await until('ranked', () => me(all[0]).hasRanked && me(all[1]).hasRanked);
    const seats = all.map((s) => ({ sessionToken: me(s).sessionToken, roomCode: s.room.code }));
    all.forEach((s) => s.close());
    await wait(AWAY);
    const back = [];
    for (const seat of seats.slice(0, 3)) {
        const s = await connect();
        s.emit('reconnect', seat);
        await until('back', () => s.room || s.error);
        back.push(s);
    }
    check(`${label}: the game waits when everyone loses their connection`, back[0].room?.phase === 'ranking', back[0].room?.phase);
    back.filter((s) => !me(s).hasRanked).forEach((s) => s.emit('submit_ranking', { ranking: cardIds(s) }));
    await wait(AWAY);
    check(`${label}: and carries on once people are back`, back[0].room.phase === 'guessing', back[0].room.phase);
}
const everyoneDropsSolo = () => everyoneDrops(false);
const everyoneDropsTeams = () => everyoneDrops(true);

// Everyone drops, and the only person still ranking never comes back
async function lastOneNeverReturns() {
    const all = await newGame(4);
    rankAll(all.slice(0, 3));
    await until('ranked', () => all.slice(0, 3).every((s) => me(s).hasRanked));
    const seats = all.map((s) => ({ sessionToken: me(s).sessionToken, roomCode: s.room.code }));
    all.forEach((s) => s.close());
    await wait(500);
    const back = [];
    for (const seat of seats.slice(0, 3)) {
        const s = await connect();
        s.emit('reconnect', seat);
        await until('back', () => s.room);
        back.push(s);
    }
    await wait(AWAY);
    check('everyone drops and one stays away: the rest go on without them', back[0].room.phase === 'guessing', back[0].room.phase);
}

// Ten minutes after someone drops out, their seat is removed. Play Again may have done it already.
async function removedTwice() {
    const room = createRoom('A', 'a');
    ['b', 'c', 'd'].forEach((id) => joinRoom(room.code, id, id));
    room.players.d.connected = false;
    room.phase = 'game_end';
    playAgain(room);
    startGame(room, 1);
    removePlayer('d');
    check('removing someone already gone does not change whose turn it is', room.hotSeatIndex === 0, room.hotSeatIndex);
}

await wait(1000);
await Promise.all([everyoneDropsSolo, everyoneDropsTeams, lastOneNeverReturns, removedTwice, lastToRank, lastToGuess, awayRevealer, partnerDrops, onlookers, dropsFromLobby, endedWithTimer, oddMessages]
    .map((test) => test().catch((err) => { failed++; console.error(test.name, err); })));
sockets.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
