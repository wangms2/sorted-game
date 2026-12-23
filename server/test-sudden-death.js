// Checks Sudden Death: who plays, what each person can see, how it is decided, and
// people leaving or reconnecting partway through. Starts its own server.
//   node test-sudden-death.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import {
    needsSuddenDeath, startSuddenDeath, lockOrder, unlockOrder, settleSuddenDeath, backFinalist, revealSuddenDeath, filterSuddenDeath,
} from './suddenDeath.js';
import { playerReady } from './gameEngine.js';

const PORT = 3188;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
    if (ok) passed++; else failed++;
}

console.log('rules');
function makeRoom(scores, mode = 'competitive') {
    const players = Object.fromEntries(Object.entries(scores).map(([id, score]) => [id, { id, name: id, score, connected: true }]));
    return { mode, settings: { mood: 'mix' }, usedDeckIds: [], players, playerOrder: Object.keys(players), hostId: Object.keys(players)[0] };
}
check('a tie for 1st needs it', needsSuddenDeath(makeRoom({ a: 9, b: 9, c: 3 })));
check('a tie for 2nd does not', !needsSuddenDeath(makeRoom({ a: 9, b: 4, c: 4 })));
check('2-player games never do', !needsSuddenDeath(makeRoom({ a: 9, b: 9 }, 'coop')));
const offline = makeRoom({ a: 9, b: 9, c: 3, d: 1 });
offline.players.b.connected = false;
check('not when only one tied player is still here', !needsSuddenDeath(offline));

// Orders are strings of card positions in the subject's order: '01234' is a perfect guess
function play(scores, guesses, lockOrderOf = Object.keys(guesses)) {
    const room = makeRoom(scores);
    startSuddenDeath(room);
    const ids = room.duel.cards.map((c) => c.id);
    const subject = Object.values(room.players).find((p) => p.duel.isSubject);
    if (subject) lockOrder(room, subject, ids);
    lockOrderOf.forEach((id, i) => {
        lockOrder(room, room.players[id], [...guesses[id]].map((n) => ids[n]));
        room.players[id].duel.lockedAt = 1000 + i;
    });
    settleSuddenDeath(room);
    return { room, ids, subject };
}
function winnerOf({ room }) {
    for (let i = 0; i < 5; i++) revealSuddenDeath(room, room.players[filterSuddenDeath(room, 'a').revealerId].id);
    const { winnerId, decidedBy } = filterSuddenDeath(room, 'a');
    return `${winnerId} ${decidedBy}`;
}
const three = { a: 9, b: 9, c: 3 };
check('the person guessed is not tied', play(three, { a: '01234', b: '43210' }).subject.id === 'c');
check('the closer guess wins', winnerOf(play(three, { a: '43210', b: '10234' })) === 'b points');
// 01432: 3 exact = 6 points. 10243: 1 exact and 4 one off = 6 points
check('then more exact spots', winnerOf(play(three, { b: '10243', a: '01432' })) === 'a exact');
check('then whoever locked in first', winnerOf(play(three, { a: '10234', b: '01243' }, ['b', 'a'])) === 'b speed');
const everyone = play({ a: 9, b: 9, c: 9 }, { a: '01234', b: '01243', c: '43210' });
check('everyone tied: they all rank and the group order decides', !everyone.subject && everyone.room.duel.isGroup && everyone.room.duel.stage === 'reveal');
check('and someone wins', /^[abc] /.test(winnerOf(everyone)));

const done = play(three, { a: '01234', b: '43210' });
winnerOf(done);
Object.values(done.room.players).forEach((p) => playerReady(done.room, p.id, null, () => {}));
check('scores do not change', Object.values(done.room.players).map((p) => p.score).join() === '9,9,3');
check('the game ends with one winner', done.room.phase === 'game_end' && done.room.players.a.wonTiebreak && !done.room.players.b.wonTiebreak);

const undo = play(three, { a: '43210' });
const kept = undo.room.players.a.duel.order;
check('a locked-in order can be taken back', unlockOrder(undo.room, undo.room.players.a) && !filterSuddenDeath(undo.room, 'a').isLocked);
check('and is still there to change', filterSuddenDeath(undo.room, 'a').myOrder === kept);
lockOrder(undo.room, undo.room.players.b, undo.ids);
check('the reveal waits for it', !settleSuddenDeath(undo.room) && undo.room.duel.stage === 'playing');
settleSuddenDeath(undo.room, true);
check('it counts if time runs out', undo.room.duel.stage === 'reveal' && undo.room.players.a.duel.order === kept);
check('nothing can be taken back once the reveal starts', !unlockOrder(undo.room, undo.room.players.a));

const left = play(three, {}, []);
delete left.room.players.b;
check('if only one finalist is left, they win', settleSuddenDeath(left.room) && left.room.players.a.wonTiebreak && left.room.phase === 'game_end');
const noSubject = makeRoom(three);
startSuddenDeath(noSubject);
delete noSubject.players.c;
check('if the person being guessed leaves first, it stays a tie', settleSuddenDeath(noSubject) && noSubject.phase === 'game_end'
    && !noSubject.players.a.wonTiebreak && !noSubject.players.b.wonTiebreak);
const timeUp = makeRoom(three);
startSuddenDeath(timeUp);
check('when time runs out, everyone\'s current order counts', settleSuddenDeath(timeUp, true) && timeUp.duel.stage === 'reveal' && !!timeUp.players.a.duel.order);

console.log('game');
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
const duel = (s) => s.room.suddenDeath;

try {
    await wait(1000);
    // Ann and Bo guess everyone perfectly, the others guess backwards, so Ann and Bo tie
    const all = [];
    for (const playerName of ['Ann', 'Bo', 'Cy', 'Di', 'Ed']) {
        const s = await connect();
        s.tag = playerName;
        if (all.length) s.emit('join_room', { roomCode: all[0].room.code, playerName });
        else s.emit('create_room', { playerName });
        await until('join', () => s.room);
        all.push(s);
    }
    const [ann, bo] = all;
    ann.emit('start_game', { totalRounds: 1, timerSeconds: 0 });
    await until('start', () => all.every((s) => s.room.phase === 'ranking'));
    const rankings = Object.fromEntries(all.map((s) => [s.id, s.room.players[s.id].cards.map((c) => c.id)]));
    all.forEach((s) => s.emit('submit_ranking', { ranking: rankings[s.id] }));
    for (let turn = 0; turn < all.length; turn++) {
        await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
        const spot = all.find((s) => s.id === s.room.hotSeat.playerId);
        const answer = rankings[spot.id];
        all.filter((s) => s !== spot).forEach((s) => s.emit('submit_guess', { guess: s === ann || s === bo ? answer : [...answer].reverse() }));
        await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
        for (let i = 0; i < 5; i++) spot.emit('reveal_next', { positionIndex: i });
        await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
        check(`turn ${turn + 1}: not announced yet`, !ann.room.suddenDeathNext && ann.room.bonusNext);
        all.forEach((s) => s.emit('advance_round'));
        await until('next', () => all.every((s) => s.room.phase !== 'reveal'));
    }
    // The bonus round comes first. Ann and Bo rank it the same way, so they stay tied.
    await until('bonus', () => all.every((s) => s.room.phase === 'ranking' && s.room.players[s.id].assignment.isBonus));
    const friends = ann.room.players[ann.id].cards.map((c) => c.id);
    all.forEach((s) => s.emit('submit_ranking', { ranking: friends }));
    await until('bonus reveal', () => all.every((s) => s.room.phase === 'reveal'));
    for (let i = 0; i < 5; i++) ann.emit('reveal_next', {});
    await until('bonus revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
    check('Sudden Death is announced after the bonus round', ann.room.suddenDeathNext);
    all.forEach((s) => s.emit('advance_round'));
    await until('next', () => all.every((s) => s.room.phase !== 'reveal'));
    check('it starts after the bonus round', all.every((s) => s.room.phase === 'sudden_death'));
    check('Ann and Bo are the finalists', duel(ann).finalists.map((f) => f.id).sort().join() === [ann.id, bo.id].sort().join());

    const subject = all.find((s) => s.id === duel(s).subjectId);
    let [fan1, fan2] = all.filter((s) => ![ann, bo, subject].includes(s));
    fan1.emit('back_finalist', { finalistId: ann.id });
    fan2.emit('back_finalist', { finalistId: ann.id });
    const backing = (s, who) => duel(s).finalists.find((f) => f.id === who.id).backers.length;
    await until('backed', () => backing(fan1, ann) === 2);
    check('people picking see the sides live', backing(fan2, ann) === 2 && backing(subject, ann) === 2);
    check('finalists do not see them while guessing', backing(ann, ann) === 0 && backing(bo, ann) === 0);
    fan2.emit('back_finalist', { finalistId: bo.id });
    await until('switched', () => backing(fan1, bo) === 1 && backing(fan1, ann) === 1);
    check('people can switch sides', true);
    ann.emit('back_finalist', { finalistId: ann.id });
    await until('refused', () => ann.error);
    check('finalists cannot back anyone', backing(fan1, ann) === 1);

    // A finalist reloads the page
    const token = bo.room.players[bo.id].sessionToken;
    const oldBo = bo.id;
    bo.close();
    const bo2 = await connect();
    bo2.emit('reconnect', { sessionToken: token, roomCode: ann.room.code });
    await until('bo back', () => bo2.room && fan1.room.players[bo2.id]);
    check('a finalist who reconnects keeps their place and backers', bo2.id !== oldBo && duel(bo2).isRanking && !duel(bo2).isLocked && backing(fan1, bo2) === 1);

    const order = duel(subject).cards.map((c) => c.id);
    subject.emit('submit_ranking', { ranking: order });
    ann.emit('submit_ranking', { ranking: [...order].reverse() });
    await until('ann locked', () => duel(ann).isLocked);
    check('a locked finalist sees the sides', backing(ann, ann) === 1);
    check('nobody is sent the answer early', [ann, bo2, fan1].every((s) => !JSON.stringify(duel(s)).includes('"order"') && Object.keys(duel(s).revealedCards).length === 0));
    bo2.emit('submit_ranking', { ranking: order });
    await until('reveal', () => duel(fan1).stage === 'reveal');
    fan2.emit('back_finalist', { finalistId: ann.id });
    await until('late switch', () => backing(fan1, ann) === 2);
    fan2.emit('back_finalist', { finalistId: bo2.id });
    subject.emit('reveal_next', {});
    await until('first card', () => duel(fan1).revealed === 1);
    check('5th place is first', Object.keys(duel(fan1).revealedCards).join() === '4');
    fan2.error = null;
    fan2.emit('back_finalist', { finalistId: ann.id });
    ann.error = null;
    ann.emit('reveal_next', {});
    await until('refusals', () => fan2.error && ann.error);
    check('no switching after the first card, and only the person guessed reveals', duel(fan1).revealed === 1 && backing(fan1, bo2) === 1);

    // The person revealing drops out: the host takes over
    subject.close();
    await until('host reveals', () => duel(ann).revealerId === ann.room.hostId);
    for (let i = 0; i < 4; i++) ann.emit('reveal_next', {});
    await until('done', () => duel(fan1).revealed === 5);
    check('Bo wins with a perfect guess', duel(fan1).winnerId === bo2.id && duel(fan1).finalists.find((f) => f.id === bo2.id).points === 10);
    const here = [ann, bo2, fan1, fan2];
    here.forEach((s) => s.emit('advance_round'));
    await until('end', () => here.every((s) => s.room.phase === 'game_end'));
    check('everyone sees the winner at the end', here.every((s) => s.room.tiebreakWinnerId === bo2.id));
    check('scores are still tied', ann.room.players[ann.id].score === ann.room.players[bo2.id].score);
    ann.emit('play_again');
    await until('lobby', () => ann.room.phase === 'lobby');
    check('Play Again clears it', !ann.room.tiebreakWinnerId && !ann.room.suddenDeath);
} catch (err) {
    failed++;
    console.error(err);
}
sockets.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
