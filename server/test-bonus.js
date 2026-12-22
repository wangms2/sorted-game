// Checks the bonus round: when it happens, how it is dealt, scored and revealed.
// Starts its own server.
//   node test-bonus.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { hasBonusRound, dealBonusRound, groupOrder } from './bonusRound.js';
import { FRIEND_QUESTIONS } from './friendQuestions.js';

const PORT = 3199;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
    if (ok) passed++; else failed++;
}

console.log('dealing');
const makeRoom = (n, mood = 'mix') => ({
    mode: 'competitive', settings: { mood }, currentRoundNumber: 1,
    players: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { id: `p${i}`, name: `P${i}`, connected: true }])),
});
check('5 players, Mix and Close Friends', hasBonusRound(makeRoom(5)) && hasBonusRound(makeRoom(5, 'close_friends')));
check('never in New Friends', !hasBonusRound(makeRoom(10, 'new_friends')));
check('never with 4 players', !hasBonusRound(makeRoom(4)));
const away = makeRoom(5);
away.players.p2.connected = false;
check('never when 5 joined but one is away', !hasBonusRound(away));

const big = makeRoom(10);
const seen = [];
const onCards = {};
for (let round = 1; round <= 16; round++) {
    big.currentRoundNumber = round;
    dealBonusRound(big);
    seen.push(big.bonus.assignment.id);
    big.bonus.cards.forEach((c) => { onCards[c.text] = (onCards[c.text] || 0) + 1; });
}
check('only once per round', !hasBonusRound(big));
check('all 16 questions before repeats', FRIEND_QUESTIONS.length === 16 && new Set(seen).size === 16);
check('everyone is on the cards equally often', Object.values(onCards).join() === Array(10).fill(8).join(), onCards);

console.log('group order');
const cards = [...'abcde'].map((id) => ({ id }));
const order = (...lists) => groupOrder(cards, lists.map((l) => l.split(''))).join('');
check('everyone agrees', order('edcba', 'edcba') === 'edcba');
check('average of different rankings', order('abcde', 'bacde', 'bcade') === 'bacde', order('abcde', 'bacde', 'bcade'));
// a, b and c all average 2nd place, but a has no first-place vote
check('a tie goes to more first places', order('bacde', 'cabde') === 'bcade', order('bacde', 'cabde'));
check('works if nobody ranked', order() === 'abcde');

console.log('game');
const server = spawn('node', ['index.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { PATH: process.env.PATH, PORT },
    stdio: 'ignore',
});
const open = [];
async function connect() {
    const s = io(`http://localhost:${PORT}`, { forceNew: true });
    s.on('room_updated', ({ room }) => { s.room = room; });
    s.on('error', ({ message }) => { s.error = message; });
    await new Promise((r) => s.on('connect', r));
    open.push(s);
    return s;
}
async function until(what, fn) {
    for (let i = 0; i < 100; i++) { if (fn()) return; await wait(30); }
    throw new Error(`Timed out: ${what}`);
}
const me = (s) => s.room.players[s.id];
const rank = (s) => s.emit('submit_ranking', { ranking: me(s).cards.map((c) => c.id) });

async function newGame(rounds, mood, count = 6) {
    const all = [];
    for (let i = 0; i < count; i++) {
        const s = await connect();
        const who = { playerName: `P${i}`, deviceId: `bonus-device-${i}` };
        if (i) s.emit('join_room', { roomCode: all[0].room.code, ...who });
        else s.emit('create_room', who);
        await until('join', () => s.room);
        all.push(s);
    }
    all[0].emit('update_settings', { mood });
    all[0].emit('start_game', { totalRounds: rounds, timerSeconds: 0 });
    await until('start', () => all.every((s) => s.room.phase === 'ranking'));
    return all;
}
// Play the normal part of a round. Stops when every spotlight is done.
// A tie for 1st goes to Sudden Death first
const isOver = (room) => ['game_end', 'sudden_death'].includes(room.phase);

async function playSpotlights(all) {
    all.forEach(rank);
    for (let turn = 0; turn < all.length; turn++) {
        await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
        const spot = all.find((s) => s.id === s.room.hotSeat.playerId);
        all.filter((s) => s !== spot).forEach((s) => s.emit('submit_guess', { guess: s.room.hotSeat.cards.map((c) => c.id) }));
        await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
        for (let i = 0; i < 5; i++) spot.emit('reveal_next', { positionIndex: i });
        await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
        if (turn === all.length - 1) check('the last spotlight says a bonus round is next', all[0].room.bonusNext === (all[0].room.settings.mood !== 'new_friends'));
        all.forEach((s) => s.emit('advance_round'));
        await until('next', () => all.every((s) => s.room.phase !== 'reveal'));
    }
}

async function fullGame() {
    const all = await newGame(2, 'mix');
    const [host, guest] = all;
    await playSpotlights(all);
    check('everyone ranks the same friends', all.every((s) => s.room.phase === 'ranking' && me(s).assignment.isBonus && !me(s).hasRanked)
        && new Set(all.map((s) => me(s).assignment.prompt + me(s).cards.map((c) => c.text).sort())).size === 1);

    const before = Object.fromEntries(all.map((s) => [s.id, me(s).score]));
    const votes = Object.fromEntries(all.map((s) => [s.id, me(s).cards.map((c) => c.id)]));
    all.forEach(rank);
    await until('bonus reveal', () => all.every((s) => s.room.phase === 'reveal'));
    check('nothing is given away before the reveal', all.every((s) => !s.room.bonus && !s.room.hotSeat.ranking
        && Object.keys(s.room.hotSeat.revealedRanking).length === 0));
    guest.emit('reveal_next', {});
    await wait(80);
    check('only the host can reveal', /host/.test(guest.error) && guest.room.hotSeat.revealIndex === 0, guest.error);
    host.emit('reveal_next', { positionIndex: 0 });
    await until('first reveal', () => host.room.hotSeat.revealIndex === 1);
    check('last place is revealed first', host.room.hotSeat.revealedPositions.join() === '4');
    for (let i = 0; i < 4; i++) host.emit('reveal_next', {});
    await until('bonus done', () => all.every((s) => s.room.hotSeat.revealIndex === 5));

    const answer = Object.values(host.room.hotSeat.revealedRanking);
    const expected = groupOrder(answer.map((id) => ({ id })), Object.values(votes));
    const spots = (list) => list.map((id) => Object.values(votes).reduce((sum, v) => sum + v.indexOf(id), 0));
    check('the answer is the average order', spots(answer).join() === spots(expected).join(), [answer, expected]);
    const points = (id) => answer.reduce((sum, card, i) => sum + Math.max(0, 2 - Math.abs(votes[id].indexOf(card) - i)), 0);
    check('+2 exact, +1 one spot off, nothing else', all.every((s) => me(s).score - before[s.id] === points(s.id)
        && s.room.hotSeat.roundScores[s.id] === points(s.id)));

    all.forEach((s) => s.emit('advance_round'));
    await until('leaderboard', () => all.every((s) => s.room.phase === 'scores'));
    host.emit('advance_round', { startRound: 2 });
    await until('round 2', () => all.every((s) => s.room.currentRoundNumber === 2 && s.room.phase === 'ranking'));
    check('round 2 starts with normal questions', all.every((s) => !me(s).assignment.isBonus && !me(s).hasRanked));

    // Second bonus round: people come and go
    await playSpotlights(all);
    const gone = all.pop();
    const goneName = me(gone).name;
    const hostId = host.id;
    gone.close();
    host.close();
    const rest = all.slice(1);
    await until('new host', () => rest.every((s) => s.room.hostId !== hostId));
    const late = await connect();
    late.emit('join_room', { roomCode: guest.room.code, playerName: 'Late', deviceId: 'bonus-device-late' });
    await until('late', () => late.room);
    late.emit('join_as_guesser');
    const back = await connect();
    back.emit('join_room', { roomCode: guest.room.code, playerName: goneName, deviceId: 'bonus-device-5' });
    await until('back', () => back.room);
    check('someone who returns can still rank', me(back).assignment?.isBonus && !me(back).hasRanked && me(back).cards.length === 5);
    [...rest, back].forEach(rank);
    await until('reveal 2', () => rest.every((s) => s.room.phase === 'reveal'));
    const newHost = [...rest, back].find((s) => s.id === s.room.hostId);
    for (let i = 0; i < 5; i++) newHost.emit('reveal_next', {});
    await until('done 2', () => rest.every((s) => s.room.hotSeat.revealIndex === 5));
    check('a new host can reveal after the host drops', true);
    [...rest, back, late].forEach((s) => s.emit('advance_round'));
    await until('end', () => rest.every((s) => isOver(s.room)));
    check('the game ends after the last bonus round', guest.room.gameHistory.filter((t) => t.isBonus).length === 2);
}

async function newFriends() {
    const all = await newGame(1, 'new_friends');
    await playSpotlights(all);
    check('New Friends goes straight to the final scores', all.every((s) => isOver(s.room)));
}

// The smallest group that gets a bonus round: everyone is on the cards
async function five() {
    const all = await newGame(1, 'close_friends', 5);
    await playSpotlights(all);
    const names = all.map((s) => me(s).name).sort().join();
    check('5 players: everyone ranks all five, themselves included', all.every((s) => me(s).assignment.isBonus && me(s).cards.map((c) => c.text).sort().join() === names));
    all.forEach(rank);
    await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
    for (let i = 0; i < 5; i++) all[0].emit('reveal_next', {});
    await until('done', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
    check('and scores it', all[0].room.gameHistory.filter((t) => t.isBonus && Object.keys(t.guessScores).length === 5).length === 1);
    all.forEach((s) => s.emit('advance_round'));
    await until('end', () => all.every((s) => isOver(s.room)));
}

// Drops out before ranking, comes back before their turn
async function returning() {
    const all = await newGame(1, 'mix', 3);
    const gone = all.pop();
    const goneId = gone.id;
    gone.close();
    await until('gone', () => !all[0].room.players[goneId].connected);
    all.forEach(rank);
    await until('guessing', () => all[0].room.phase === 'guessing');
    const back = await connect();
    back.emit('join_room', { roomCode: all[0].room.code, playerName: 'P2', deviceId: 'bonus-device-2' });
    await until('back', () => back.room);
    const everyone = [...all, back];
    for (let turn = 0; turn < 3 && back.room.phase === 'guessing'; turn++) {
        const spot = everyone.find((s) => s.id === s.room.hotSeat.playerId);
        everyone.filter((s) => s !== spot).forEach((s) => s.emit('submit_guess', { guess: s.room.hotSeat.cards.map((c) => c.id) }));
        await until('reveal', () => everyone.every((s) => s.room.phase === 'reveal'));
        for (let i = 0; i < 5; i++) spot.emit('reveal_next', { positionIndex: i });
        await until('revealed', () => everyone.every((s) => s.room.hotSeat.revealIndex === 5));
        everyone.forEach((s) => s.emit('advance_round'));
        await until('next', () => everyone.every((s) => s.room.phase !== 'reveal'));
    }
    check('someone who left before ranking can come back without breaking the game', isOver(back.room), back.room.phase);
}

await wait(1000);
for (const result of await Promise.allSettled([fullGame(), newFriends(), returning(), five()])) {
    if (result.status === 'rejected') { failed++; console.error(result.reason); }
}
open.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
