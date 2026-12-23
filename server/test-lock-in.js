// Checks taking back a locked-in ranking or guess. Starts its own server.
//   node test-lock-in.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';

const PORT = 3184;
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

async function ranking() {
    const all = await newGame(3);
    const [a, b, c] = all;
    const first = cardIds(a);
    const second = [...first].reverse();
    a.emit('unlock');
    await wait(80);
    check('nothing to undo before locking in', !me(a).hasRanked && !a.error);
    a.emit('submit_ranking', { ranking: first });
    await until('locked', () => b.room.players[a.id].hasRanked);
    b.emit('submit_ranking', { ranking: cardIds(b) });
    a.emit('unlock');
    await until('unlocked', () => !me(a).hasRanked && !b.room.players[a.id].hasRanked);
    check('a locked-in ranking can be taken back, and others see that', me(b).hasRanked);
    c.emit('submit_ranking', { ranking: cardIds(c) });
    await wait(150);
    check('the game waits for them', a.room.phase === 'ranking');
    a.emit('submit_ranking', { ranking: second });
    await inPhase(all, 'guessing');
    check('the new order counts', me(a).ranking.join() === second.join());
    a.emit('unlock');
    await wait(100);
    check('too late once everyone has locked in', me(a).hasRanked && me(a).ranking.join() === second.join() && !a.error);

    const spotlight = all.find((s) => s.id === s.room.hotSeat.playerId);
    const [g, h] = all.filter((s) => s !== spotlight);
    let drafts;
    spotlight.on('guess_preview', (data) => { drafts = data.drafts; });
    const guess = g.room.hotSeat.cards.map((card) => card.id);
    g.emit('submit_guess', { guess });
    await until('guess locked', () => drafts?.[g.id]?.locked);
    g.emit('unlock');
    await until('guess unlocked', () => !me(g).hasGuessed);
    check('a guess can be taken back, and the Spotlight player still sees it', drafts[g.id].locked === false && drafts[g.id].guess.join() === guess.join(), drafts);
    spotlight.emit('unlock');
    await wait(80);
    check('the Spotlight player has nothing to take back', me(spotlight).hasGuessed && me(spotlight).hasRanked);
    h.emit('submit_guess', { guess });
    await wait(150);
    check('the reveal waits for the new guess', g.room.phase === 'guessing');
    g.emit('submit_guess', { guess: [...guess].reverse() });
    await inPhase(all, 'reveal');
    check('and the new guess counts', me(g).currentGuess.join() === [...guess].reverse().join());
}

// Time runs out while someone is changing their order
async function timeUp() {
    const all = await newGame(3, { timerSeconds: 30 });
    const [a, b, c] = all;
    const order = [...cardIds(a)].reverse();
    a.emit('submit_ranking', { ranking: order });
    b.emit('submit_ranking', { ranking: cardIds(b) });
    await until('locked', () => me(a).hasRanked);
    a.emit('unlock');
    for (let i = 0; i < 12 && c.room.phase === 'ranking'; i++) await wait(3000);
    check('if time runs out, the order they had locked in counts', a.room.phase === 'guessing' && me(a).ranking?.join() === order.join(), a.room.phase);
}

async function dropOut() {
    const all = await newGame(4);
    const [a, b, c, d] = all;
    const order = [...cardIds(b)].reverse();
    b.emit('submit_ranking', { ranking: order });
    await until('locked', () => me(b).hasRanked);
    b.emit('unlock');
    await until('unlocked', () => !me(b).hasRanked);
    const token = me(b).sessionToken;
    b.close();
    [a, c, d].forEach((s) => s.emit('submit_ranking', { ranking: cardIds(s) }));
    await inPhase([a, c, d], 'guessing');
    const back = await connect();
    back.emit('reconnect', { sessionToken: token, roomCode: a.room.code });
    await until('back', () => back.room);
    check('dropping out while changing it does not hold up the game', me(back).cards.length === 5);
}

async function twoPlayers() {
    const all = await newGame(2);
    rankAll(all);
    await inPhase(all, 'guessing');
    const guess = all[0].room.hotSeat.cards.map((card) => card.id);
    all[0].emit('submit_guess', { guess });
    await until('locked', () => me(all[0]).hasGuessed);
    all[0].emit('unlock');
    await until('unlocked', () => !me(all[0]).hasGuessed);
    check('works with 2 players', all[0].room.phase === 'guessing');
}

// 2 vs 3: on a second turn, a Spotlight player ranks new cards while their team guesses
async function teams() {
    const all = await newGame(5, { teams: true });
    rankAll(all);
    let checkedGuess = false;
    let checkedSpotlight = false;
    for (let step = 0; step < 60 && !checkedSpotlight && all[0].room.phase !== 'game_end'; step++) {
        await wait(60);
        const { phase, hotSeat } = all[0].room;
        if (phase === 'guessing') {
            const spotlights = all.filter((s) => s.room.hotSeat.playerId === s.id);
            const again = spotlights.find((s) => !me(s).hasRanked);
            if (again) {
                again.emit('submit_ranking', { ranking: cardIds(again) });
                await until('ranked', () => me(again).hasRanked);
                again.emit('unlock');
                await wait(80);
                check("a team's Spotlight player can't change after seeing their team's guess", me(again).hasRanked);
                checkedSpotlight = true;
            }
            const guessers = all.filter((s) => !spotlights.includes(s));
            const guess = (s) => s.emit('submit_guess', { guess: s.room.hotSeat.cards.map((card) => card.id) });
            if (!checkedGuess) {
                const alone = guessers.find((s) => guessers.filter((g) => me(g).team === me(s).team).length === 1);
                const shared = guessers.find((s) => me(s).team !== me(alone).team);
                [alone, shared].forEach(guess);
                await until('locked', () => me(alone).hasGuessed && me(shared).hasGuessed);
                [alone, shared].forEach((s) => s.emit('unlock'));
                await until('unlocked', () => !me(alone).hasGuessed);
                await wait(80);
                check('a guess can be taken back by a team\'s only guesser, but not with teammates', me(shared).hasGuessed);
                checkedGuess = true;
            }
            guessers.forEach(guess);
        } else if (phase === 'reveal') {
            if (hotSeat.revealIndex < 5) for (let i = 0; i < 5; i++) all.find((s) => s.id === hotSeat.playerId)?.emit('reveal_next', { positionIndex: i });
            else all.forEach((s) => s.emit('advance_round'));
        }
    }
    check('reached a second turn', checkedSpotlight);
}

await wait(1000);
await Promise.all([ranking, timeUp, dropOut, twoPlayers, teams].map((test) => test().catch((err) => { failed++; console.error(test.name, err); })));
sockets.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
