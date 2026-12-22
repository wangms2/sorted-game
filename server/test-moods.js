// Checks how decks are dealt and the lobby's mood setting. Starts its own server.
//   node test-moods.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { dealRound, deckData } from './deckManager.js';
import { startGame, playAgain } from './gameEngine.js';
import { FRIEND_QUESTIONS } from './friendQuestions.js';

const PORT = 3197;
let passed = 0;
let failed = 0;
function check(name, ok) {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}`);
    if (ok) passed++; else failed++;
}

const isPersonal = new Map(deckData.decks.map((d) => [d.id, d.personal]));
const personalCount = [...isPersonal.values()].filter(Boolean).length;

function deal(mood, numPlayers, rounds) {
    const ids = Array.from({ length: numPlayers }, (_, i) => `p${i}`);
    const room = {
        settings: { mood },
        usedDeckIds: [],
        playerOrder: ids,
        players: Object.fromEntries(ids.map((id) => [id, { connected: true }])),
    };
    for (let i = 0; i < rounds; i++) dealRound(room);
    return room.usedDeckIds;
}
const allUnique = (ids) => new Set(ids).size === ids.length;

console.log('dealing');
// The longest possible game: 10 players, 10 rounds
const easy = deal('new_friends', 10, 10);
check('New Friends never deals a personal deck', easy.every((id) => !isPersonal.get(id)));
check('New Friends has enough decks for the longest game', allUnique(easy));
const close = deal('close_friends', 10, 10);
check('Close Friends deals personal decks until they run out',
    close.slice(0, personalCount - personalCount % 10).every((id) => isPersonal.get(id)));
check('Close Friends then borrows without repeating', allUnique(close) && close.some((id) => !isPersonal.get(id)));
const mix = deal('mix', 10, 10);
check('Mix deals both kinds', mix.some((id) => isPersonal.get(id)) && mix.some((id) => !isPersonal.get(id)));

console.log('friend questions');
// Every friend question dealt over a number of rounds: { who, assignment, cards }
function friendDeals(mood, numPlayers, rounds, change = () => {}) {
    const ids = Array.from({ length: numPlayers }, (_, i) => `p${i}`);
    const room = {
        settings: { mood }, usedDeckIds: [], playerOrder: ids,
        players: Object.fromEntries(ids.map((id) => [id, { name: `Name ${id}`, connected: true }])),
    };
    change(room);
    const perRound = [];
    for (let i = 0; i < rounds; i++) {
        dealRound(room);
        perRound.push(ids.filter((id) => room.players[id].assignment?.id.startsWith('friends_'))
            .map((who) => ({ who, assignment: room.players[who].assignment, cards: room.players[who].cards })));
    }
    return { perRound, deals: perRound.flat(), room };
}
const never = (r) => r.deals.length === 0;
check('never in New Friends', never(friendDeals('new_friends', 10, 20)));
check('never with 5 players', never(friendDeals('mix', 5, 20)) && never(friendDeals('close_friends', 5, 20)));
check('never when 6 joined but one is away', never(friendDeals('mix', 6, 20, (room) => { room.players.p2.connected = false; })));
for (const [mood, size] of [['mix', 6], ['close_friends', 10]]) {
    const { perRound, deals, room } = friendDeals(mood, size, 16);
    check(`${mood}, ${size} players: exactly one person per round`, perRound.every((r) => r.length === 1));
    check(`${mood}, ${size} players: five different players, never yourself`, deals.every((d) => {
        const names = d.cards.map((c) => c.text);
        return names.length === 5 && allUnique(names) && !names.includes(`Name ${d.who}`)
            && names.every((n) => /^Name p\d$/.test(n)) && allUnique(d.cards.map((c) => c.id));
    }));
    check(`${mood}, ${size} players: everyone gets a turn before repeats`, allUnique(deals.slice(0, size).map((d) => d.who)));
    check(`${mood}, ${size} players: all 16 questions before repeats`, new Set(deals.map((d) => d.assignment.id)).size === 16);
    check(`${mood}, ${size} players: other players still get unique decks`, allUnique(room.usedDeckIds) && room.usedDeckIds.length === 16 * (size - 1));
}
check('every question has all its wordings', FRIEND_QUESTIONS.length === 16 && FRIEND_QUESTIONS.every((q) => q.prompt.endsWith('?')
    && [q.named, q.topic, q.fact, q.list].every((t) => !t.includes('undefined') && t.split('{name}').length === 2)));

console.log('play again');
const noop = () => {};
function playGames(mood, count) {
    const ids = Array.from({ length: 5 }, (_, i) => `p${i}`);
    const room = {
        code: 'TEST',
        settings: { mood, rankingTimerSeconds: 0, guessingTimerSeconds: 0 },
        usedDeckIds: [],
        playerOrder: ids,
        players: Object.fromEntries(ids.map((id) => [id, { id, connected: true }])),
    };
    for (let i = 0; i < count; i++) {
        startGame(room, 1, null, noop);
        room.phase = 'game_end';
        playAgain(room, null, noop);
    }
    return room.usedDeckIds;
}
const total = deckData.decks.length; // 165, so 33 games of 5 players
const everyDeck = playGames('mix', total / 5 + 1);
check('every deck is dealt once before any repeats', new Set(everyDeck.slice(0, total)).size === total);
check('then the oldest come back first',
    everyDeck.slice(total).sort().join() === everyDeck.slice(0, 5).sort().join());
const closeGames = playGames('close_friends', personalCount / 5);
check('Close Friends gets through every personal deck across games',
    allUnique(closeGames) && closeGames.every((id) => isPersonal.get(id)));

console.log('lobby');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
    for (let i = 0; i < 80; i++) { if (fn()) return true; await sleep(50); }
    return false;
}
const server = spawn('node', ['index.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { PATH: process.env.PATH, PORT },
    stdio: 'ignore',
});
const sockets = [0, 1].map(() => {
    const s = io(`http://localhost:${PORT}`);
    s.on('room_updated', ({ room }) => { s.room = room; });
    return s;
});
try {
    const [host, guest] = sockets;
    host.emit('create_room', { playerName: 'Host' });
    await until(() => host.room);
    check('starts on Mix', host.room.pendingSettings.mood === 'mix');
    guest.emit('join_room', { roomCode: host.room.code, playerName: 'Guest' });
    await until(() => guest.room);

    host.emit('update_settings', { mood: 'close_friends' });
    check('guests see the host change it', await until(() => guest.room.pendingSettings.mood === 'close_friends'));
    host.emit('update_settings', { mood: 'spicy', totalRounds: 3 });
    await until(() => guest.room.pendingSettings.totalRounds === 3);
    guest.emit('update_settings', { mood: 'new_friends' });
    await sleep(200);
    check('unknown values and guests cannot change it', host.room.pendingSettings.mood === 'close_friends');

    host.emit('start_game', { totalRounds: 1, timerSeconds: 0 });
    await until(() => sockets.every((s) => s.room.phase === 'ranking'));
    check('the game uses the chosen mood', sockets.every((s) => isPersonal.get(s.room.players[s.id].assignment.id)));
} catch (err) {
    failed++;
    console.error(err);
} finally {
    sockets.forEach((s) => s.disconnect());
    server.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
