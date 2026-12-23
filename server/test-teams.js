// Checks team games: when they apply, whose turn is next, team guesses and scoring, Sudden
// Death, and people being removed partway through. Starts its own server.
//   node test-teams.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { usesTeams, nextSpotlights, startTeamGame, setSpotlights, replaceSpotlights, duelSpotlights, startTeamRound } from './teams.js';
import { defaultRounds } from './rounds.js';
import { dealRound } from './deckManager.js';
import { groupOrder } from './bonusRound.js';
import { tally } from './scoring.js';

const PORT = 3187;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
    if (ok) passed++; else failed++;
}

check.quiet = (ok) => { if (!ok) check('unexpected state', false); };

console.log('rules');
function makeRoom(sizes, teams = true) {
    const players = {};
    sizes.forEach((size, team) => {
        for (let i = 0; i < size; i++) players[`${team}${i}`] = { id: `${team}${i}`, team, connected: true, cards: [] };
    });
    return { players, pendingSettings: { teams }, settings: {} };
}
check('off below 4 players', !usesTeams(makeRoom([2, 1])));
check('the host chooses with 4 to 10', usesTeams(makeRoom([2, 2])) && !usesTeams(makeRoom([5, 5], false)));
check('always on with 11 or more', usesTeams(makeRoom([6, 5], false)));

for (const [teams, counts] of [[true, { 4: 3, 5: 2, 8: 2, 9: 1, 20: 1 }], [false, { 2: 3, 3: 3, 4: 2, 6: 2, 7: 1, 10: 1, 11: 1 }]]) {
    const found = Object.keys(counts).map((n) => defaultRounds(makeRoom([Math.ceil(n / 2), Math.floor(n / 2)], teams)));
    check(`rounds suggested in ${teams ? 'teams' : 'solo'}`, found.join() === Object.values(counts).join(), found);
}

// Plays out a round: who goes each time
function schedule(room) {
    const turns = [];
    for (let next = nextSpotlights(room); next.length && turns.length < 50; next = nextSpotlights(room)) {
        turns.push(next);
        next.forEach((p) => { room.teamGame.turns[p.team]++; p.turnsTaken++; p.turnsThisRound++; });
    }
    return turns;
}
for (const [sizes, rounds, expected] of [[[2, 2], 1, 2], [[2, 2], 3, 6], [[3, 2], 2, 6], [[8, 7], 1, 8], [[4, 3], 3, 12], [[10, 10], 1, 10], [[2, 6], 1, 6]]) {
    const room = makeRoom(sizes);
    startTeamGame(room);
    const turns = [];
    let everyRound = true;
    for (let i = 0; i < rounds; i++) {
        if (i) startTeamRound(room);
        turns.push(...schedule(room));
        everyRound &&= Object.values(room.players).every((p) => p.turnsThisRound);
    }
    check(`${sizes.join(' vs ')}, ${rounds} round(s): ${expected} turns with one player from each team`, turns.length === expected && turns.every((t) => t.map((p) => p.team).join() === '0,1'), turns.length);
    const taken = [0, 1].map((t) => Object.values(room.players).filter((p) => p.team === t).map((p) => p.turnsTaken));
    check('  everyone has a turn each round, shared fairly', everyRound && taken.every((list) => Math.max(...list) - Math.min(...list) <= 1), taken);
}
const short = makeRoom([2, 3]);
startTeamGame(short);
short.players['00'].connected = false;
check('a team down to one person sits a turn out', nextSpotlights(short).map((p) => p.team).join() === '1');
short.teamGame.turns = [0, 1];
check('and the game ends if they are still short after that', nextSpotlights(short).length === 0);
short.players['00'].connected = true;
check('or carries on if someone comes back', nextSpotlights(short).length === 2);

// Same question for both players, however people come and go
function playThrough(sizes, rounds, happen = () => {}) {
    const room = Object.assign(makeRoom(sizes), { usedDeckIds: [] });
    room.settings.mood = 'mix';
    room.playerOrder = Object.keys(room.players);
    startTeamGame(room);
    const lock = () => Object.values(room.players).filter((p) => p.cards.length && !p.hasRanked).map((p) => Object.assign(p, { hasRanked: true, ranking: p.cards.map((c) => c.id) }));
    const result = { turns: 0, reranks: 0, same: true, repeats: 0, everyone: false };
    const played = new Set();
    const look = () => {
        const spots = Object.values(room.players).filter((p) => p.inSpotlight);
        const keys = spots.map((p) => p.assignment.id + p.cards.map((c) => c.id));
        if (spots.some((p) => p.cards.length !== 5) || new Set(keys).size !== 1) result.same = false;
        return keys[0];
    };
    const play = (next, options) => {
        setSpotlights(room, next, options);
        const key = look();
        if (played.has(key)) result.repeats++;
        played.add(key);
        if (!options) result.reranks += next.filter((p) => !p.hasRanked).length;
        if (happen('guessing', room)) {
            replaceSpotlights(room);
            if (room.hotSeat.order.length) look();
        }
        lock();
    };
    for (let i = 0; i < rounds; i++) {
        if (i) startTeamRound(room);
        dealRound(room);
        lock();
        for (let next = nextSpotlights(room); next.length && result.turns < 60; next = nextSpotlights(room)) {
            result.turns++;
            play(next);
            happen('between', room);
        }
    }
    result.everyone = Object.values(room.players).every((p) => p.turnsTaken);
    if (duelSpotlights(room).length === 2) play(duelSpotlights(room), { isDuel: true });
    return result;
}
for (const [sizes, rounds, reranks] of [[[4, 4], 2, 0], [[4, 3], 1, 1], [[4, 3], 3, 3], [[10, 10], 1, 0], [[2, 6], 1, 4]]) {
    const r = playThrough(sizes, rounds);
    check(`${sizes.join(' vs ')}, ${rounds} round(s): same question and cards every turn, ${reranks} ranked again`, r.same && !r.repeats && r.everyone && r.reranks === reranks, r);
}
const bad = [];
for (let i = 0; i < 3000; i++) {
    const sizes = [2 + (i % 5), 2 + (Math.floor(i / 5) % 5)];
    const r = playThrough(sizes, 1 + (i % 3), (when, room) => {
        const players = Object.values(room.players);
        const pick = players[Math.floor(Math.random() * players.length)];
        const roll = Math.random();
        if (when === 'guessing') {
            if (roll > 0.2) return false;
            const spot = players.find((p) => p.inSpotlight);
            delete room.players[spot.id];
            return true;
        }
        if (roll < 0.15) delete room.players[pick.id];
        else if (roll < 0.5) pick.connected = !pick.connected;
        return false;
    });
    if (!r.same || r.repeats || r.turns >= 60) bad.push([sizes, r]);
}
check('and in 3,000 games where people drop out, return or are removed', !bad.length, bad.slice(0, 2));

const server = spawn('node', ['index.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { PATH: process.env.PATH, PORT },
    stdio: ['ignore', 'ignore', 'inherit'],
});
let crashed = false;
server.on('exit', () => { crashed = true; });
const sockets = [];
async function connect() {
    const s = io(`http://localhost:${PORT}`, { forceNew: true });
    s.on('room_updated', ({ room }) => { s.room = room; });
    s.on('guess_preview', ({ drafts }) => { s.preview = drafts; });
    s.on('error', ({ message }) => { s.error = message; });
    await new Promise((r) => s.on('connect', r));
    sockets.push(s);
    return s;
}
async function until(what, fn) {
    for (let i = 0; i < 130; i++) { if (fn()) return; await wait(30); }
    throw new Error(`Timed out: ${what}`);
}
const me = (s) => s.room.players[s.id];
async function newRoom(count, settings = {}) {
    const all = [];
    for (let i = 0; i < count; i++) {
        const s = await connect();
        if (i) s.emit('join_room', { roomCode: all[0].room.code, playerName: `P${i}` });
        else s.emit('create_room', { playerName: 'Host' });
        await until('join', () => s.room);
        all.push(s);
    }
    all[0].emit('update_settings', { totalRounds: 1, timerSeconds: 0, teams: true, ...settings });
    await until('settings', () => all.every((s) => Object.keys(s.room.players).length === count && s.room.pendingSettings.timerSeconds === 0));
    return all;
}
const start30 = (all) => all[0].emit('start_game', { timerSeconds: 30 });
const start = (all) => all[0].emit('start_game', { timerSeconds: 0 });
const hands = {}; // the order each socket ranked its cards in
function rankAll(all) {
    all.filter((s) => !me(s).hasRanked).forEach((s) => {
        hands[s.id] = me(s).cards.map((c) => c.id).sort(() => Math.random() - 0.5);
        s.emit('submit_ranking', { ranking: hands[s.id] });
    });
}
// Each player's hotSeat.playerId is their own team's player while guessing, and whoever is revealing after that
const isSpot = (s) => s.room.hotSeat.playerId === s.id;
const spotFor = (all, s) => all.find((o) => o.id === s.room.hotSeat.playerId);
// Everyone does their part, then both players reveal. guessFor(socket, answer) returns that player's guess.
async function playTurn(all, guessFor) {
    const spots = all.filter(isSpot);
    if (spots.length === 2 && new Set(spots.map((s) => me(s).assignment.id + me(s).cards.map((c) => c.id))).size > 1) check('both Spotlight players have the same question', false);
    rankAll(all);
    const guesses = {};
    const results = [];
    all.filter((s) => !isSpot(s) && !me(s).hasGuessed).forEach((s) => { guesses[s.id] = guessFor(s, hands[s.room.hotSeat.playerId]); s.emit('submit_guess', { guess: guesses[s.id] }); });
    await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
    for (let n = 0; n < 2; n++) {
        const spot = spotFor(all, all[0]);
        for (let i = 0; i < 5; i++) spot.emit('reveal_next', {});
        await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
        results.push({ team: me(spot).team, answer: hands[spot.id] });
        if (!n) { check.quiet(all[0].room.teamNextUp.step === 'reveal'); await next(all); }
    }
    return { guesses, results };
}
async function next(all) {
    const key = (s) => [s.room.phase, s.room.hotSeat?.revealIndex, s.room.teamGame.turns].join();
    const before = key(all[0]);
    all.forEach((s) => s.emit('advance_round'));
    await until('next', () => all.every((s) => key(s) !== before));
}
const shuffled = (list) => [...list].sort(() => Math.random() - 0.5);

async function lobby() {
    console.log('lobby');
    const all = await newRoom(5, { totalRounds: undefined });
    const [host, guest] = all;
    const teams = () => all.map((s) => host.room.players[s.id].team);
    check('people are split evenly as they join', teams().filter((t) => t === 0).length === 3, teams());
    guest.emit('set_team', { playerId: guest.id, team: 0 });
    guest.emit('shuffle_teams');
    await wait(100);
    check('only the host can change teams', teams().join() === '0,1,0,1,0', teams());
    all.slice(1).forEach((s) => host.emit('set_team', { playerId: s.id, team: 0 }));
    await until('moved', () => teams().every((t) => t === 0));
    start(all);
    await until('refused', () => host.error);
    check('each team needs 2 players', /at least 2/.test(host.error) && host.room.phase === 'lobby', host.error);
    host.emit('shuffle_teams');
    await until('shuffled', () => teams().filter((t) => t === 1).length === 2);
    check('shuffling evens the teams out', true);
    check('2 rounds are suggested until the host picks', host.room.defaultRounds === 2 && host.room.pendingSettings.totalRounds === null);
    host.emit('update_settings', { totalRounds: 11 });
    host.emit('update_settings', { totalRounds: 3 });
    await until('rounds', () => guest.room.pendingSettings.totalRounds === 3);
    start(all);
    await until('ranking', () => host.room.phase === 'ranking');
    check('the number of rounds can be set', host.room.totalRounds === 3);
}

async function fullGame() {
    console.log('game');
    const all = await newRoom(7); // 4 vs 3, so 4 turns each
    start(all);
    await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
    rankAll(all);
    await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));

    const spots = all.filter(isSpot);
    check('both have the same question and cards, already ranked', me(spots[0]).assignment.prompt === me(spots[1]).assignment.prompt
        && me(spots[0]).cards.map((c) => c.id).join() === me(spots[1]).cards.map((c) => c.id).join() && spots.every((s) => me(s).hasRanked && !('hand' in me(s))));
    check('each team guesses its own player at the same time', spots.length === 2 && me(spots[0]).team !== me(spots[1]).team
        && all.every((s) => me(s).team === me(spotFor(all, s)).team));
    check('the answers are not sent early', all.filter((s) => !isSpot(s)).every((s) => !('revealedRanking' in s.room.hotSeat) && !Object.keys(s.room.hotSeat.teamSpots).length && !s.room.players[s.room.hotSeat.playerId].ranking)
        // Cards are shuffled for each guesser, so one of them can match the answer by chance, but not all
        && all.filter((s) => !isSpot(s)).some((s) => s.room.hotSeat.cards.map((c) => c.id).join() !== hands[s.room.hotSeat.playerId].join()));
    const [spot] = spots;
    const [a, b] = all.filter((s) => s !== spot && me(s).team === me(spot).team);
    const draft = shuffled(hands[spot.id]);
    const own = `team_${me(a).team}`;
    a.emit('sync_guess', { guess: draft });
    await until('preview', () => spot.preview?.[own]);
    check('the Spotlight player sees their team decide', spot.preview[own].guess.join() === draft.join() && Object.keys(spot.preview).length === 1);
    a.emit('submit_guess', { guess: draft });
    await until('own preview', () => a.preview);
    check('so does anyone who has locked in, but not before', a.preview[own] && !b.preview && !Object.keys(spots[1].preview || {}).length);
    const other = shuffled(draft);
    b.emit('sync_guess', { guess: other });
    await wait(400);
    check("but not a teammate's guess until they lock in", Object.keys(a.preview[own].guesses).join() === a.id && a.preview[own].guess.join() === draft.join());
    b.emit('submit_guess', { guess: other });
    await until('both', () => a.preview[own].guesses[b.id]);
    check('then it counts toward the average', a.preview[own].guesses[b.id].join() === other.join() && b.preview[own].guesses[a.id].join() === draft.join());
    b.emit('unlock');
    await wait(400);
    check('and nobody can change theirs after seeing it', me(b).hasGuessed && a.preview[own].guesses[b.id].join() === other.join());
    const wrong = me(a).cards.map((c) => c.id); // a's own cards, from another pair
    a.emit('sync_guess', { guess: wrong });
    b.emit('submit_guess', { guess: wrong });
    await until('refused', () => b.error);
    check("cards from another question are refused", true);

    const totals = [0, 0];
    const seen = new Set();
    let turns = 0;
    let right = true;
    let reranked = 0;
    while (all[0].room.phase !== 'game_end') {
        all.filter(isSpot).forEach((s) => { if (!me(s).hasRanked) reranked++; if (!s.room.hotSeat.isDuel) seen.add(s.id); });
        const isDuel = all[0].room.hotSeat.isDuel;
        const { guesses, results } = await playTurn(all, (_, order) => shuffled(order));
        if (isDuel) { await next(all); continue; } // a random tie: covered below
        turns++;
        for (const { team, answer } of results) {
            const list = all.filter((s) => guesses[s.id] && me(s).team === team).map((s) => guesses[s.id]);
            if (turns === 1 && team === me(a).team) list.push(draft, other); // locked in above
            const points = all[0].room.hotSeat.teamPoints[team];
            // Exact ties in the average can go either way, so compare against many deal orders
            const possible = new Set(Array.from({ length: 200 }, () => tally(answer, groupOrder(shuffled(answer).map((id) => ({ id })), list)).points));
            if (!possible.has(points)) { right = false; console.log('points', turns, team, points, [...possible], JSON.stringify([answer, list])); }
            totals[team] += points;
        }
        if (right && all[0].room.teamGame.scores.join() !== totals.join()) { right = false; console.log('totals', turns, totals, all[0].room.teamGame.scores); }
        await next(all);
    }
    check('a team scores its average order, +2 and +1', right, totals);
    check('everyone had a turn, 4 each', turns === 4 && seen.size === 7, [turns, seen.size]);
    check('only the person going twice ranked again', reranked === 1 || (reranked === 3 && all[0].room.teamGame.winner !== null), reranked);
    const { gameHistory } = all[0].room;
    check('only teammates are scored for the awards', gameHistory.length === 8 && gameHistory.every((t) => Object.keys(t.guessScores).every((id) => all[0].room.players[id].team === all[0].room.players[t.spotlightId].team)));
    check('own points come from own guesses', all.every((s) => me(s).score === gameHistory.reduce((sum, t) => sum + (t.guessScores[s.id]?.points || 0), 0)));
}

// 2 vs 2 for two rounds
async function rounds() {
    console.log('rounds');
    const all = await newRoom(4, { totalRounds: 2 });
    start(all);
    const seen = [];
    const firsts = [];
    for (let round = 1; round <= 2; round++) {
        await until('ranking', () => all.every((s) => s.room.phase === 'ranking' && s.room.currentRoundNumber === round));
        check(`round ${round}: everyone ranks new cards`, all.every((s) => me(s).cards.length === 5 && !me(s).hasRanked && !seen.includes(me(s).assignment.id)));
        seen.push(...new Set(all.map((s) => me(s).assignment.id)));
        rankAll(all);
        const went = new Set();
        for (let turn = 1; turn <= 2; turn++) {
            await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
            all.filter(isSpot).forEach((s) => went.add(s.id));
            const { results } = await playTurn(all, (_, answer) => answer);
            firsts.push(results[0].team);
            const step = turn === 1 ? 'turn' : round === 1 ? 'scores' : 'duel';
            check(`  turn ${turn}: next is ${step}`, all[0].room.teamNextUp.step === step, all[0].room.teamNextUp);
            await next(all);
        }
        check('  everyone had a turn', went.size === 4);
        if (round === 2) break;
        check('scores are shown between rounds', all.every((s) => s.room.phase === 'scores' && s.room.teamGame.scores.join() === '20,20' && s.room.teamGame.scoresBefore.join() === '0,0'));
        const guest = all.find((s) => s.id !== s.room.hostId);
        guest.emit('advance_round', { startRound: 2 });
        await wait(150);
        check('only the host starts the next round', all[0].room.phase === 'scores');
        all.find((s) => s.id === s.room.hostId).emit('advance_round', { startRound: 2 });
    }
    check('the teams take turns revealing first', firsts.every((team, i) => !i || team !== firsts[i - 1]), firsts);
    check('the second round adds to the first', all[0].room.teamGame.scores.join() === '40,40' && all[0].room.teamGame.scoresBefore.join() === '20,20');
}

// Everyone always guesses right, so the teams end level
async function reachDuel(count) {
    const all = await newRoom(count);
    start(all);
    await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
    rankAll(all);
    const turns = count / 2;
    for (let i = 0; i < turns; i++) {
        await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
        await playTurn(all, (_, answer) => answer);
        const isLast = i === turns - 1;
        check(`turn ${i + 1} of ${turns}: next is ${isLast ? 'Sudden Death' : 'another turn'}`, all[0].room.teamNextUp.step === (isLast ? 'duel' : 'turn'), all[0].room.teamNextUp);
        await next(all);
    }
    await until('duel', () => all.every((s) => s.room.hotSeat?.isDuel && s.room.phase === 'guessing'));
    return all;
}

async function suddenDeath() {
    console.log('sudden death');
    const all = await reachDuel(4);
    const spots = all.filter(isSpot);
    check('both players get the same new question to rank', spots.every((s) => !me(s).hasRanked) && spots[0].room.hotSeat.assignment.prompt === spots[1].room.hotSeat.assignment.prompt);
    const before = all[0].room.teamGame.scores.join();
    const cards = me(spots[0]).cards.map((c) => c.id);
    const guessers = all.filter((s) => !isSpot(s));
    const winners = me(guessers[0]).team;
    guessers.forEach((s) => s.emit('submit_guess', { guess: me(s).team === winners ? cards : [...cards].reverse() }));
    await wait(150);
    check('it waits for them to rank', all[0].room.phase === 'guessing');
    spots.forEach((s) => s.emit('submit_ranking', { ranking: cards }));
    await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
    for (let n = 0; n < 2; n++) {
        for (let i = 0; i < 5; i++) spotFor(all, all[0]).emit('reveal_next', i ? {} : { positionIndex: 0 });
        await until('done', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
        if (!n) check('Sudden Death is always revealed 5th to 1st', all[0].room.hotSeat.revealedPositions.join() === '4,3,2,1,0', all[0].room.hotSeat.revealedPositions);
        if (!n) await next(all);
    }
    check('the closer team wins', all[0].room.hotSeat.winner === winners && all[0].room.hotSeat.decidedBy === 'points');
    check('scores and awards are left alone', all[0].room.teamGame.scores.join() === before && all[0].room.gameHistory.length === 4);
    all.forEach((s) => s.emit('advance_round'));
    await until('end', () => all.every((s) => s.room.phase === 'game_end'));
    check('everyone sees who won', all.every((s) => s.room.teamGame.winner === winners));
    all[0].emit('play_again');
    await until('lobby', () => all.every((s) => s.room.phase === 'lobby'));
    check('Play Again keeps the teams and starts fresh', !all[0].room.teamGame && all[0].room.usesTeams);
}

// The second player is removed when their reveal is next
async function finalistRemoved() {
    console.log('removing a finalist');
    let all;
    let second;
    do { // the host can't remove themselves
        all = await reachDuel(6);
        rankAll(all);
        const guessers = all.filter((s) => !isSpot(s));
        guessers.forEach((s) => s.emit('submit_guess', { guess: hands[s.room.hotSeat.playerId] }));
        await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
        second = all.find((s) => s.id === s.room.hotSeat.nextId);
    } while (second === all[0]);
    for (let i = 0; i < 5; i++) spotFor(all, all[0]).emit('reveal_next', {});
    await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
    const { team } = all[0].room.hotSeat;
    all[0].emit('kick_player', { targetId: second.id });
    const rest = all.filter((s) => s !== second);
    await until('removed', () => rest.every((s) => !s.room.players[second.id]));
    check('there is a winner to show', rest.every((s) => s.room.hotSeat.winner === team), rest[0].room.hotSeat.winner);
    rest.forEach((s) => s.emit('advance_round'));
    await until('end', () => rest.every((s) => s.room.phase === 'game_end'));
    check('and the game ends with that winner', rest[0].room.teamGame.winner === team);
}

async function rejoin(all, old) {
    const { sessionToken, id } = me(old);
    old.disconnect();
    await until('gone', () => all.every((s) => s === old || !s.room.players[id].connected));
    const back = await connect();
    back.emit('reconnect', { sessionToken, roomCode: old.room.code });
    await until('back', () => back.room);
    hands[back.id] = hands[id];
    all[all.indexOf(old)] = back;
    await until('seen', () => all.every((s) => s.room.players[back.id]?.connected));
    return back;
}

// Nothing anyone did is lost when a phone drops its connection for a moment
async function reconnects() {
    console.log('coming back');
    const all = await newRoom(8);
    start(all);
    await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
    const order = me(all[7]).cards.map((c) => c.id).reverse();
    all[7].emit('sync_ranking', { ranking: order });
    await wait(100);
    check('an unfinished ranking comes back after a refresh', me(await rejoin(all, all[7])).draftRanking?.join() === order.join());
    rankAll(all);
    await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));

    const spot = all.find((s) => isSpot(s));
    const { team } = me(spot);
    const key = `team_${team}`;
    let [a, b, c] = all.filter((s) => me(s).team === team && !isSpot(s));
    const answer = hands[spot.id];
    const draft = [...answer].reverse();
    a.emit('sync_guess', { guess: draft });
    a.emit('sync_guess', { guess: ['junk', 1, 2, 3, 4] });
    await wait(100);
    let watching = await rejoin(all, spot);
    check('an unfinished guess survives the Spotlight player reconnecting', me(a).draftGuess?.join() === draft.join(), me(a).draftGuess);
    check('nobody else is sent it', all.every((s) => s === a || !('draftGuess' in s.room.players[a.id])));

    b.emit('submit_guess', { guess: answer });
    c.emit('submit_guess', { guess: answer });
    await until('locked', () => me(b).hasGuessed && me(c).hasGuessed);
    b = await rejoin(all, b);
    await wait(100);
    check('the team average comes back after a refresh', b.preview?.[key]?.guesses?.[b.id]?.join() === answer.join(), b.preview);
    check('teammates see it under their new id', Object.keys(c.preview[key].guesses).sort().join() === [b.id, c.id].sort().join());
    watching = await rejoin(all, watching);
    await wait(100);
    check('so does the Spotlight player\'s view', !!watching.preview?.[key], watching.preview);

    // c drops out after locking in: their guess still counts, so it still shows
    a.emit('sync_guess', { guess: draft });
    await wait(200);
    const withC = watching.preview[key].guess.join();
    const leftId = c.id;
    c.disconnect();
    await wait(200);
    check('a locked-in guess stays in the Spotlight player\'s view when they drop out', withC === groupOrder(watching.room.hotSeat.cards, [answer, answer, draft]).join() && watching.preview[key].guess.join() === withC);
    const host = all.find((s) => s !== c && s.room.hostId === s.id);
    if (host) {
        host.emit('kick_player', { targetId: leftId });
        await until('removed', () => !b.room.players[leftId]);
        await wait(100);
        check('a removed teammate leaves the average', Object.keys(b.preview[key].guesses).join() === b.id, Object.keys(b.preview[key].guesses));
    }
    const rest = all.filter((s) => s !== c);
    rest.filter((s) => !isSpot(s) && !me(s).hasGuessed).forEach((s) => s.emit('submit_guess', { guess: hands[s.room.hotSeat.playerId] }));
    await until('reveal', () => rest.every((s) => s.room.phase === 'reveal'));

    const revealer = spotFor(rest, rest[0]);
    revealer.emit('reveal_next', { positionIndex: 2 });
    revealer.emit('reveal_next', { positionIndex: 2 });
    await wait(150);
    check('a double tap reveals one card', rest[0].room.hotSeat.revealIndex === 1 && !revealer.error, [rest[0].room.hotSeat.revealIndex, revealer.error]);
    [0, 4, 1, 3].forEach((i) => revealer.emit('reveal_next', { positionIndex: i }));
    await until('revealed', () => rest.every((s) => s.room.hotSeat.revealIndex === 5));
    check('cards can be revealed in any order', rest[0].room.hotSeat.revealedPositions.join() === '2,0,4,1,3', rest[0].room.hotSeat.revealedPositions);
    const tapped = rest.find((s) => s !== revealer);
    tapped.emit('advance_round');
    await until('ready', () => tapped.room.hotSeat.readyPlayers.includes(tapped.id));
    const again = await rejoin(rest, tapped);
    check('a tap on Next still counts after reconnecting', again.room.hotSeat.readyPlayers.includes(again.id));
}

async function dropouts() {
    console.log('dropping out and back');
    const all = await newRoom(4);
    start(all);
    await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
    rankAll(all);
    await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
    for (const old of [all.find(isSpot), all.find((s) => !isSpot(s))]) {
        const wasSpot = isSpot(old);
        const { sessionToken, team } = me(old);
        const oldId = old.id;
        old.disconnect();
        const back = await connect();
        back.emit('reconnect', { sessionToken, roomCode: all.find((s) => s !== old).room.code });
        await until('back', () => back.room);
        hands[back.id] = hands[oldId];
        all[all.indexOf(old)] = back;
        await until('seen', () => all.every((s) => s.room.players[back.id]?.connected));
        check(`${wasSpot ? 'the Spotlight player' : 'a guesser'} gets their place back`, isSpot(back) === wasSpot && me(back).team === team && back.room.hotSeat.cards.length === 5);
    }
    await playTurn(all, (_, answer) => answer);
    check('and the turn plays out', all[0].room.teamGame.scores.join() === '10,10', all[0].room.teamGame.scores);
}

// Someone drops out just when the game is waiting on them
async function stalls() {
    console.log('drops during a reveal');
    async function atReveal(settings, revealed) {
        const all = await newRoom(6, { mood: 'new_friends', ...settings });
        start(all);
        await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
        rankAll(all);
        await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
        all.filter((s) => !isSpot(s)).forEach((s) => s.emit('submit_guess', { guess: hands[s.room.hotSeat.playerId] }));
        await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
        const spot = spotFor(all, all[0]);
        for (let i = 0; i < revealed; i++) spot.emit('reveal_next', { positionIndex: 4 - i });
        await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === revealed));
        return { all, spot };
    }
    for (const teams of [true, false]) {
        for (const how of ['drops out', 'is removed']) {
            const { all, spot } = await atReveal({ teams }, 5);
            const last = all.find((s) => s !== spot && s !== all[0]);
            const rest = all.filter((s) => s !== last);
            rest.forEach((s) => s.emit('advance_round'));
            await until('ready', () => rest.every((s) => s.room.hotSeat.readyPlayers.length === 5));
            if (how === 'drops out') last.disconnect(); else all[0].emit('kick_player', { targetId: last.id });
            const moved = await until('moves on', () => rest.every((s) => s.room.hotSeat.playerId !== spot.id)).then(() => true, () => false);
            check(`${teams ? 'teams' : 'solo'}: the game moves on if the last person to tap Next ${how}`, moved);
        }
    }

    const { all, spot } = await atReveal({ teams: true }, 5);
    const rest = all.filter((s) => s !== spot);
    const spotId = spot.id;
    spot.disconnect();
    await until('gone', () => rest.every((s) => !s.room.players[spotId].connected));
    rest.forEach((s) => s.emit('advance_round'));
    await until('second reveal', () => rest.every((s) => s.room.hotSeat.playerId !== spotId));
    await wait(10500);
    check("dropping out after your reveal doesn't reveal the next player's cards", rest[0].room.hotSeat.revealIndex === 0, rest[0].room.hotSeat.revealIndex);

    const { all: slow, spot: first } = await atReveal({ teams: true }, 5);
    slow[1].emit('advance_round', { force: true });
    await wait(150);
    check('only the host can move everyone on', slow[0].room.hotSeat.playerId === first.id);
    slow[0].emit('advance_round', { force: true });
    const forced = await until('forced', () => slow.every((s) => s.room.hotSeat.playerId !== first.id)).then(() => true, () => false);
    check('the host can', forced);
    slow[0].emit('advance_round');
    slow[0].emit('advance_round', { force: true });
    await wait(150);
    check("a second tap doesn't skip the next reveal", slow[0].room.phase === 'reveal' && slow[0].room.hotSeat.revealIndex === 0);
}

async function timeouts() {
    console.log('running out of time');
    const all = await newRoom(5); // 3 vs 2
    start30(all);
    await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
    rankAll(all);
    for (let i = 0; i < 2; i++) {
        await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
        await playTurn(all, (_, answer) => answer);
        await next(all);
    }
    // Third turn: one player is going again, with new cards. Nobody locks in, but the orders on screen count.
    const spots = all.filter(isSpot);
    const orders = Object.fromEntries(spots.map((s) => [me(s).team, shuffled(me(s).cards.map((c) => c.id))]));
    spots.filter((s) => me(s).hasRanked).forEach((s) => { orders[me(s).team] = hands[s.id]; });
    check('on a second turn in a round, the player has new cards', spots.length === 2 && spots.filter((s) => !me(s).hasRanked).length === 1);
    spots.filter((s) => !me(s).hasRanked).forEach((s) => s.emit('sync_ranking', { ranking: orders[me(s).team] }));
    all.filter((s) => !isSpot(s)).forEach((s) => s.emit('sync_guess', { guess: orders[me(s).team] }));
    for (let i = 0; i < 9 && all[0].room.phase === 'guessing'; i++) await until('time', () => all[0].room.phase === 'reveal').catch(() => {});
    for (let n = 0; n < 2; n++) {
        for (let i = 0; i < 5; i++) spotFor(all, all[0]).emit('reveal_next', {});
        await until('revealed', () => all.every((s) => s.room.hotSeat.revealIndex === 5));
        if (!n) await next(all);
    }
    check('when time runs out, everyone\'s order on screen counts', all[0].room.hotSeat.teamPoints.join() === '10,10', all[0].room.hotSeat.teamPoints);
}

async function kicks() {
    console.log('removing people');
    for (const [teams, phase] of [[true, 'guessing'], [true, 'reveal'], [false, 'guessing'], [false, 'reveal']]) {
        const label = `${teams ? 'teams' : 'solo'}: removing the Spotlight player during the ${phase}`;
        let all;
        let spot;
        for (;;) { // the host can't remove themselves, so start over until someone else is up
            all = await newRoom(6, { teams, mood: 'new_friends' });
            start(all);
            await until('ranking', () => all.every((s) => s.room.phase === 'ranking'));
            rankAll(all);
            await until('guessing', () => all.every((s) => s.room.phase === 'guessing'));
            if (!all.some((s) => isSpot(s) && s === all[0])) break;
        }
        spot = spotFor(all, all[0]);
        const guessAll = () => all.filter((s) => !isSpot(s)).forEach((s) => s.emit('submit_guess', { guess: hands[s.room.hotSeat.playerId] }));
        if (phase === 'reveal') {
            guessAll();
            await until('reveal', () => all.every((s) => s.room.phase === 'reveal'));
            spot = spotFor(all, all[0]);
        }
        const rest = all.filter((s) => s !== spot);
        const { playerOrder } = all[0].room;
        all[0].emit('kick_player', { targetId: spot.id });
        await until('moves on', () => rest.every((s) => s.room.hotSeat && s.room.hotSeat.playerId !== spot.id && (teams || s.room.phase === 'guessing')));
        if (!teams) {
            check(`${label} moves on to the next person`, rest[0].room.hotSeat.playerId === playerOrder[1]);
        } else if (phase === 'guessing') {
            const team = me(all[0]).team;
            check(`${label} puts a teammate in`, rest.some((s) => isSpot(s) && me(s).team === team) && rest.filter((s) => me(s).team === team && !isSpot(s)).every((s) => !me(s).hasGuessed));
            await playTurn(rest, (_, answer) => answer);
            check('  and the turn plays out', rest[0].room.teamGame.scores.join() === '10,10', rest[0].room.teamGame.scores);
        } else {
            check(`${label} moves on to the other team`, rest[0].room.phase === 'reveal' && me(spotFor(rest, rest[0])).team === rest[0].room.hotSeat.team);
        }
    }
    // A replacement has to rank the cards, so they get the full time
    let timed;
    for (;;) {
        timed = await newRoom(6);
        start30(timed);
        await until('ranking', () => timed.every((s) => s.room.phase === 'ranking'));
        rankAll(timed);
        await until('guessing', () => timed.every((s) => s.room.phase === 'guessing'));
        if (!isSpot(timed[0])) break;
    }
    await wait(1500);
    const [host] = timed;
    const [removed, stays] = timed.filter(isSpot);
    const { timerEndAt } = host.room;
    host.emit('kick_player', { targetId: removed.id });
    const left = timed.filter((s) => s !== removed);
    await until('replaced', () => left.every((s) => s.room.hotSeat.playerId !== removed.id && !s.room.players[removed.id]) && left.filter(isSpot).length === 2);
    const sub = left.filter(isSpot).find((s) => s !== stays);
    check('a replacement ranks the same cards with a full timer', me(sub).assignment.id === me(stays).assignment.id && !me(sub).hasRanked && host.room.timerEndAt - timerEndAt > 1000, host.room.timerEndAt - timerEndAt);
    const big = await newRoom(20, { teams: false });
    check('20 people fit, in teams', big[0].room.usesTeams);
    const late = await connect();
    late.emit('join_room', { roomCode: big[0].room.code, playerName: 'Late' });
    await until('full', () => late.error);
    check('and no more', /full/.test(late.error));
}

const only = process.argv[2];
await wait(1000);
await Promise.all([lobby, fullGame, rounds, suddenDeath, finalistRemoved, reconnects, dropouts, stalls, timeouts, kicks].filter((t) => !only || t.name === only).map((test) => test().catch((err) => {
    failed++;
    console.error(test.name, err);
})));
check('the server is still running', !crashed);
sockets.forEach((s) => s.close());
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
