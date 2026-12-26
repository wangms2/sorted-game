import { pauseRoomTimer, resumeRoomTimer, revealIfAway, stopWaitingFor, clearRoomTimer } from './gameEngine.js';
import { holdSeats, stopHoldingSeats } from './roomManager.js';
import { settleSuddenDeath } from './suddenDeath.js';
import { safely } from './safely.js';

export const AWAY_MS = 10000; // how long to wait for someone who dropped out
const MAX_PAUSE_MS = 60 * 60 * 1000; // so a paused room nobody returns to doesn't stay forever

// The host's break. Timers stop, seats are held, and nothing moves on until resumeGame.
export function pauseGame(room, io, emitRoomUpdate) {
    if (room.pausedAt || ['lobby', 'game_end'].includes(room.phase)) return;
    const pausedAt = Date.now();
    room.pausedAt = pausedAt;
    pauseRoomTimer(room);
    holdSeats(room);
    setTimeout(safely('ending a long pause', () => {
        if (room.pausedAt === pausedAt) resumeGame(room, io, emitRoomUpdate);
    }), MAX_PAUSE_MS).unref();
    emitRoomUpdate(io, room);
}

export function resumeGame(room, io, emitRoomUpdate) {
    if (!room.pausedAt) return;
    if (room.statsGame) room.statsGame.pausedMs += Date.now() - room.pausedAt;
    room.pausedAt = null;
    resumeRoomTimer(room);
    stopHoldingSeats(room, io, emitRoomUpdate);

    // Catch up with anyone who left or took a seat during the pause
    if (room.phase === 'sudden_death' && settleSuddenDeath(room)) clearRoomTimer(room.code);
    revealIfAway(room, io, emitRoomUpdate);
    const goOn = () => { if (!room.pausedAt) stopWaitingFor(room, io, emitRoomUpdate); };
    if (Object.values(room.players).every((p) => p.connected)) goOn();
    else setTimeout(safely('moving on after a pause', goOn), AWAY_MS);

    emitRoomUpdate(io, room);
}
