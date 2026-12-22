// Checks that two people in a room can't share a name, and that people who drop out
// can still get back in. Starts its own server.
//   node test-names.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';

const PORT = 3198;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, detail) {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
    if (ok) passed++; else failed++;
}
const device = (n) => `device-${n}-0000-0000-000000000000`;

async function connect() {
    const s = io(`http://localhost:${PORT}`, { forceNew: true });
    s.on('room_updated', ({ room }) => { s.room = room; });
    s.on('error', ({ message }) => { s.error = message; });
    await new Promise((r) => s.on('connect', r));
    return s;
}
async function join(roomCode, playerName, deviceId) {
    const s = await connect();
    s.emit('join_room', { roomCode, playerName, deviceId });
    await wait(120);
    return s;
}
async function newRoom() {
    const host = await connect();
    host.emit('create_room', { playerName: 'Ann', deviceId: device(1) });
    await wait(120);
    const code = host.room.code;
    return { host, code, bo: await join(code, 'Bo', device(2)), cy: await join(code, 'Cy Lee', device(3)) };
}
const names = (s) => Object.values(s.room.players).map((p) => p.name).sort().join();
const TAKEN = 'That name is taken in this room. Pick another.';

const server = spawn('node', ['index.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { PATH: process.env.PATH, PORT },
    stdio: 'ignore',
});

async function lobby() {
    const { host, code, bo } = await newRoom();
    for (const name of ['Bo', 'bo', ' BO ', 'cy  lee']) {
        const s = await join(code, name, device(9));
        check(`lobby: "${name}" is taken`, s.error === TAKEN && !s.room, s.error);
        s.close();
    }
    const other = await join(code, 'Bob', device(9));
    check('lobby: a different name is fine', !!other.room && !other.error, other.error);
    const elsewhere = await connect();
    elsewhere.emit('create_room', { playerName: 'Bo' });
    await wait(120);
    check('the same name is fine in another room', !!elsewhere.room);

    bo.close();
    await wait(150);
    const stranger = await join(code, 'Bo', device(8));
    check('lobby: a dropped player keeps their name for now', stranger.error === TAKEN, stranger.error);
    const back = await join(code, 'Bo', device(2));
    check('lobby: same phone gets its seat back', back.room && names(host) === 'Ann,Bo,Bob,Cy Lee', names(host));
}

async function midGame() {
    const { host, code, bo, cy } = await newRoom();
    host.emit('start_game', { totalRounds: 1, timerSeconds: 0 });
    await wait(200);
    const cards = bo.room.players[bo.id].cards.map((c) => c.id).join();
    const taken = await join(code, 'bo', device(9));
    check('mid-game: a name in use is taken', taken.error === TAKEN && !taken.room, taken.error);

    bo.close();
    await wait(150);
    const back = await join(code, 'Bo', device(2));
    check('mid-game: same phone goes straight back to its seat',
        back.room?.players[back.id].cards?.map((c) => c.id).join() === cards && !back.room.players[back.id].pendingMidGameChoice);

    cy.close();
    await wait(150);
    const cy2 = await join(code, 'Cy Lee', device(7));
    check('mid-game: another phone is offered the seat', !!cy2.room && !cy2.error, cy2.error);
    cy2.emit('join_as_guesser');
    await wait(120);
    check('mid-game: but cannot become a second Cy Lee', /dropped out/.test(cy2.error || ''), cy2.error);
    const old = Object.values(host.room.players).find((p) => p.name === 'Cy Lee' && !p.connected);
    cy2.emit('rejoin_as', { targetPlayerId: old?.id });
    await wait(150);
    check('mid-game: taking the seat works', names(host) === 'Ann,Bo,Cy Lee' && !!cy2.room.players[cy2.id].cards, names(host));
}

await wait(1000);
await Promise.all([lobby(), midGame()]).catch((e) => { console.error(e); failed++; });
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
