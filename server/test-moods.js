// Checks how decks are dealt and the lobby's mood setting. Starts its own server.
//   node test-moods.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { dealRound, deckData } from './deckManager.js';
import { startGame, playAgain } from './gameEngine.js';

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
