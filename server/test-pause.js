// Checks that the host can pause and resume the game, and that nothing moves on in between.
// Starts its own server.
//   node test-pause.js
import { mock } from 'node:test';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { createRoom, joinRoom, handleDisconnect, getRoom, reconnectPlayer, filterRoomForPlayer } from './roomManager.js';
import { startGame, submitRanking, checkAllRanked } from './gameEngine.js';
import { startSuddenDeath, settleSuddenDeath, lockOrder } from './suddenDeath.js';
import { pauseGame, resumeGame } from './pause.js';

const PORT = 3297;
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
async function newGame(count, { timerSeconds = 0, teams = false } = {}) {
    const all = [];
    for (let i = 0; i < count; i++) {
        const s = await connect();
        if (i) s.emit('join_room', { roomCode: all[0].room.code, playerName: `P${i}` });
        else s.emit('create_room', { playerName: 'P0' });
        await until('join', () => s.room);
        all.push(s);
    }
    all[0].emit('update_settings', { teams });
    await wait(50);
    all[0].emit('start_game', { totalRounds: 1, timerSeconds });
    await until('start', () => all.every((s) => s.room.phase === 'ranking'));
    return all;
}
const rank = (s) => s.emit('submit_ranking', { ranking: me(s).cards.map((c) => c.id) });
const guess = (s) => s.emit('submit_guess', { guess: s.room.hotSeat.cards.map((c) => c.id) });
const inPhase = (all, phase) => until(phase, () => all.every((s) => s.room.phase === phase));
const pause = async (all) => { all[0].emit('pause_game'); await until('pause', () => all.every((s) => !s.connected || s.room.isPaused)); };
const resume = async (all) => { all[0].emit('resume_game'); await until('resume', () => all.every((s) => !s.connected || !s.room.isPaused)); };
const spotlightOf = (all) => all.find((s) => s.id === s.room.hotSeat.playerId);

async function everyPhase() {
    const all = await newGame(4, { timerSeconds: 60 });
    all[1].emit('pause_game');
    await wait(200);
    check('only the host can pause', !all[0].room.isPaused);

    await wait(1000);
    const left = all[0].room.timerEndAt - Date.now();
    await pause(all);
    check('pausing stops the timer', all.every((s) => s.room.timerEndAt === null));
    all[1].emit('resume_game');
    await wait(2000);
    check('only the host can resume', all[0].room.isPaused);
    all.forEach(rank);
    await wait(200);
    check('nobody can lock in a ranking', all.every((s) => !me(s).hasRanked) && all[0].room.phase === 'ranking');
    const order = me(all[1]).cards.map((c) => c.id).reverse();
    all[1].emit('sync_ranking', { ranking: order });
    await wait(100);
    await resume(all);
    const now = all[0].room.timerEndAt - Date.now();
    check('the timer goes on from where it stopped', Math.abs(left - now) < 400, { left, now });
    check('a card dropped as the game paused is saved', me(all[1]).draftRanking?.join() === order.join());

    all.forEach(rank);
    await inPhase(all, 'guessing');
    await pause(all);
    const guessers = all.filter((s) => s !== spotlightOf(all));
    guessers.forEach(guess);
    await wait(200);
    check('nobody can lock in a guess', all[0].room.phase === 'guessing' && all.every((s) => !me(s).hasGuessed || s === spotlightOf(all)));
    await resume(all);
    guessers.forEach(guess);
    await inPhase(all, 'reveal');

    await pause(all);
    const star = spotlightOf(all);
    star.emit('reveal_next', { positionIndex: 2 });
    all[0].emit('end_game');
    all[0].emit('kick_player', { targetId: all[2].id });
    await wait(200);
    check('no card is revealed, and nothing else happens', all[0].room.hotSeat.revealedPositions.length === 0 && all[0].room.phase === 'reveal' && Object.keys(all[0].room.players).length === 4);
    await resume(all);
    for (let i = 0; i < 5; i++) { star.emit('reveal_next', { positionIndex: i }); await wait(40); }
    await until('revealed', () => all[0].room.waitingFor);
    all.slice(1).forEach((s) => s.emit('advance_round'));
    await until('countdown', () => all[0].room.timerEndAt);
    await wait(11000);
    await pause(all);
    all[0].emit('advance_round');
    await wait(5500);
    check('the Moving on countdown stops, and Next does nothing', all[0].room.phase === 'reveal' && all[0].room.waitingFor.length === 1);
    await resume(all);
    const secs = (all[0].room.timerEndAt - Date.now()) / 1000;
    check('with little time left, everyone gets 5 seconds', secs > 4.5 && secs <= 5.1, secs);
    await until('5 seconds pass', () => false).catch(() => {});
    await wait(2500);
    check('and then it moves on', all[0].room.phase === 'guessing', all[0].room.phase);
}

async function guesserDrops() {
    const all = await newGame(4);
    all.forEach(rank);
    await inPhase(all, 'guessing');
    const [last, ...rest] = all.filter((s) => s !== spotlightOf(all) && s !== all[0]);
    [...rest, all[0]].filter((s) => s !== spotlightOf(all)).forEach(guess);
    await wait(200);
    await pause(all);
    last.close();
    await wait(11500);
    check('someone leaving during a pause does not move the game on', all[0].room.phase === 'guessing');
    await resume(all);
    await wait(8000);
    check('they get 10 seconds to return after it', all[0].room.phase === 'guessing');
    await wait(3000);
    check('then the game goes on without them', all[0].room.phase === 'reveal', all[0].room.phase);
}

async function revealerDrops() {
    const all = await newGame(4);
    all.forEach(rank);
    await inPhase(all, 'guessing');
    all.filter((s) => s !== spotlightOf(all)).forEach(guess);
    await inPhase(all, 'reveal');
    await pause(all);
    const star = spotlightOf(all);
    star.close();
    const others = all.filter((s) => s !== star);
    await wait(11000);
    check('a revealer leaving during a pause: no cards show', others[0].room.hotSeat.revealedPositions.length === 0);
    const host = others.find((s) => s.room.hostId === s.id);
    check('there is a host if the host left', !!host);
    host.emit('resume_game');
    await until('resume', () => !host.room.isPaused);
    await wait(10800);
    check('their cards are revealed 10 seconds after it', host.room.hotSeat.revealedPositions.length === 5, host.room.hotSeat.revealedPositions);
}

async function hostReturns() {
    const all = await newGame(3);
    const seat = (s) => ({ sessionToken: me(s).sessionToken, roomCode: s.room.code });
    const seats = all.map(seat);
    await pause(all);
    for (const s of [all[1], all[2], all[0]]) { s.close(); await wait(80); }
    const back = await connect();
    back.emit('reconnect', seats[1]);
    await until('back', () => back.room);
    check('if everyone leaves, the first one back is host', back.room.hostId === back.id && back.room.isPaused);
    const host = await connect();
    host.emit('reconnect', seats[0]);
    await until('host back', () => host.room);
    check('the original host gets it back', host.room.hostId === host.id);
    host.emit('resume_game');
    await until('resume', () => !back.room.isPaused);
    check('and can resume', back.room.phase === 'ranking');
}

async function joinsDuringPause() {
    const all = await newGame(3);
    all.slice(0, 2).forEach(rank);
    await wait(100);
    await pause(all);
    all[2].close();
    await wait(100);
    const s = await connect();
    s.emit('join_room', { roomCode: all[0].room.code, playerName: 'New' });
    await until('join', () => s.room);
    s.emit('join_as_guesser');
    await until('guesser', () => me(s).guesserOnly);
    check('someone can join during a pause', s.room.isPaused && s.room.phase === 'ranking');
    await resume([all[0], all[1], s]);
    await wait(10500);
    check('and guess after it', s.room.phase === 'guessing' && !me(s).hasGuessed, s.room.phase);
}

async function otherModes() {
    const two = await newGame(2, { timerSeconds: 60 });
    await pause(two);
    await resume(two);
    two.forEach(rank);
    await inPhase(two, 'guessing');
    await pause(two);
    two.forEach(guess);
    await wait(150);
    check('2 players: guessing waits', two[0].room.phase === 'guessing');
    await resume(two);
    two.forEach(guess);
    await inPhase(two, 'reveal');
    check('2 players: and goes on', true);

    const teams = await newGame(4, { timerSeconds: 60, teams: true });
    teams.forEach(rank);
    await inPhase(teams, 'guessing');
    await pause(teams);
    const guessers = teams.filter((s) => me(s).id !== s.room.hotSeat.playerId);
    guessers.forEach(guess);
    await wait(150);
    check('teams: guessing waits', teams[0].room.phase === 'guessing' && teams[0].room.timerEndAt === null);
    await resume(teams);
    guessers.forEach(guess);
    await inPhase(teams, 'reveal');
    check('teams: and goes on', true);
}

const send = () => {};
function localGame(timerSeconds = 0) {
    const room = createRoom('A', 'a');
    ['b', 'c', 'd'].forEach((id) => joinRoom(room.code, id, id));
    room.settings.mood = 'mix';
    room.settings.rankingTimerSeconds = timerSeconds;
    room.settings.guessingTimerSeconds = timerSeconds;
    return room;
}
const MINUTE = 60000;

// Hours of waiting, with a pretend clock
function longPauses() {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 });
    try {
        const room = localGame();
        pauseGame(room, null, send);
        check('the lobby cannot be paused', !room.pausedAt);
        startGame(room, 1, null, send);
        room.statsGame = { pausedMs: 0 };
        handleDisconnect('b', null, send);
        mock.timers.tick(5 * MINUTE);
        pauseGame(room, null, send);
        handleDisconnect('c', null, send);
        mock.timers.tick(50 * MINUTE);
        check('seats are held during a pause', !!room.players.b && !!room.players.c);
        resumeGame(room, null, send);
        check('paused time is left out of the game length', room.statsGame.pausedMs === 50 * MINUTE);
        mock.timers.tick(9 * MINUTE);
        check('then there are 10 minutes to return', !!room.players.b && !!room.players.c);
        reconnectPlayer(room.players.c.sessionToken, room.code, 'c2');
        mock.timers.tick(2 * MINUTE);
        check('before a seat is lost', !room.players.b && !!room.players.c2);

        pauseGame(room, null, send);
        mock.timers.tick(20 * MINUTE);
        resumeGame(room, null, send);
        pauseGame(room, null, send);
        mock.timers.tick(45 * MINUTE);
        check('an earlier pause does not cut a later one short', !!room.pausedAt);
        for (const id of ['a', 'c2', 'd']) handleDisconnect(id, null, send);
        mock.timers.tick(16 * MINUTE);
        check('a pause ends after an hour', !room.pausedAt && !!getRoom(room.code));
        mock.timers.tick(11 * MINUTE);
        check('and an empty room is removed', !getRoom(room.code));

        const alone = localGame(60);
        startGame(alone, 1, null, send);
        mock.timers.tick(10000);
        pauseGame(alone, null, send);
        Object.values(alone.players).forEach((p) => submitRanking(alone, p.id, p.cards.map((c) => c.id)));
        check('nothing moves on while paused', !checkAllRanked(alone, null, send) && alone.phase === 'ranking');
        mock.timers.tick(10 * MINUTE);
        check('and no timer runs out', alone.phase === 'ranking' && filterRoomForPlayer(alone, 'a').isPaused);
        resumeGame(alone, null, send);
        check('it catches up on resuming', alone.phase === 'guessing');
    } finally {
        mock.timers.reset();
    }
}

function suddenDeath() {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 });
    try {
        const room = localGame();
        Object.assign(room, { mode: 'competitive', totalRounds: 1, currentRoundNumber: 1 });
        Object.values(room.players).forEach((p) => { p.score = ['a', 'b'].includes(p.id) ? 10 : 1; });
        startSuddenDeath(room);
        const needed = Object.values(room.players).filter((p) => p.duel.key || p.duel.isSubject);
        const last = needed.pop();
        needed.forEach((p) => lockOrder(room, p, p.duel.cards.map((c) => c.id)));
        pauseGame(room, null, send);
        last.connected = false;
        check('Sudden Death: someone leaving during a pause changes nothing', !settleSuddenDeath(room) && room.duel.stage === 'playing');
        resumeGame(room, null, send);
        check('Sudden Death: it is settled on resuming', room.phase !== 'sudden_death' || room.duel.stage === 'reveal');
    } finally {
        mock.timers.reset();
    }
}

longPauses();
suddenDeath();
await wait(1000);
await Promise.all([everyPhase, guesserDrops, revealerDrops, hostReturns, joinsDuringPause, otherModes]
    .map((test) => test().catch((err) => { failed++; console.error(test.name, err); })));
sockets.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
