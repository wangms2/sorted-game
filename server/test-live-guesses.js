// Checks that the spotlight player always ends up seeing every guesser's latest move,
// even when several people move at once. Starts its own server.
//   node test-live-guesses.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';

const PORT = 3196;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
    if (ok) passed++; else failed++;
}

const server = spawn('node', ['index.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    env: { ...process.env, PORT },
    stdio: 'ignore',
});

async function run() {
    const players = [];
    for (const name of ['A', 'B', 'C', 'D']) {
        const s = io(`http://localhost:${PORT}`);
        s.on('room_updated', ({ room }) => { s.room = room; });
        s.on('guess_preview', ({ drafts }) => { s.drafts = drafts; s.previews = (s.previews || 0) + 1; });
        await new Promise((r) => s.on('connect', r));
        if (players.length) s.emit('join_room', { roomCode: players[0].room.code, playerName: name });
        else s.emit('create_room', { playerName: name });
        await wait(150);
        players.push(s);
    }
    players[0].emit('start_game', { totalRounds: 1 });
    await wait(200);
    for (const s of players) s.emit('submit_ranking', { ranking: s.room.players[s.id].cards.map((c) => c.id) });
    await wait(300);

    const spotlight = players.find((s) => s.id === s.room.hotSeat.playerId);
    const guessers = players.filter((s) => s !== spotlight);
    const ids = guessers[0].room.hotSeat.cards.map((c) => c.id);
    const rotated = (k) => ids.slice(k % 5).concat(ids.slice(0, k % 5));

    for (const gap of [0, 40, 100]) {
        let stale = 0;
        for (let i = 0; i < 6; i++) {
            for (const [g, s] of guessers.entries()) {
                s.emit('sync_guess', { guess: rotated(i + g) });
                await wait(gap);
            }
            await wait(300);
            if (guessers.some((s, g) => spotlight.drafts?.[s.id]?.guess.join() !== rotated(i + g).join())) stale++;
        }
        check(`latest moves show when players move ${gap}ms apart`, stale === 0, `${stale} of 6 were out of date`);
    }

    spotlight.previews = 0;
    for (let i = 0; i < 40; i++) { guessers[i % 3].emit('sync_guess', { guess: rotated(i) }); await wait(15); }
    await wait(300);
    check('a burst of moves is still sent in batches', spotlight.previews <= 8, `${spotlight.previews} updates`);
    check('other guessers never get live guesses', guessers.every((s) => !s.drafts));
    players.forEach((s) => s.close());
}

await wait(1000);
await run().catch((e) => { console.error(e); failed++; });
server.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
