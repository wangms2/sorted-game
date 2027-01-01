import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { EVENTS, MAX_NAME, MAX_FEEDBACK } from '../shared/socketEvents.js';
import {
    createRoom,
    joinRoom,
    getRoomBySocketId,
    reconnectPlayer,
    removePlayer,
    handleDisconnect,
    emitRoomUpdate,
    rejoinAsPlayer,
    joinAsGuesser,
} from './roomManager.js';
import {
    startGame,
    submitRanking,
    checkAllRanked,
    unlock,
    submitGuess,
    checkAllGuessed,
    revealNext,
    startNextRound,
    playerReady,
    playAgain,
    revealerId,
    revealIfAway,
    stopWaitingFor,
    cancelAutoReveal,
    clearRoomTimer,
    isRankingTime,
    isOrderOf,
    draftGuess,
    hasTooFew,
    carryOnWithout,
    continueIfReady,
    waitingFor,
} from './gameEngine.js';
import { MOODS } from './deckManager.js';
import { shuffleTeams, teamPreview, lockedPreview } from './teams.js';
import { defaultRounds } from './rounds.js';
import { draftOrder, lockOrder, unlockOrder, backFinalist, settleSuddenDeath, revealSuddenDeath, finishSuddenDeath } from './suddenDeath.js';
import { pauseGame, resumeGame, AWAY_MS } from './pause.js';
import { safely } from './safely.js';
import { recordGameStart, recordMidGameJoin, saveFeedback } from './stats.js';

const app = express();
app.use(cors());

const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST'],
    },
    pingInterval: 25000,
    pingTimeout: 120000,
});

app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
});

// Serve built client in production
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDist));
app.get('*', (_req, res, next) => {
    // Only serve index.html for non-API/non-socket requests
    if (_req.path.startsWith('/socket.io') || _req.path === '/health') return next();
    res.sendFile(path.join(clientDist, 'index.html'));
});

// Send live guess preview to the spotlight player (competitive mode only)
function emitGuessPreview(io, room, bypassThrottle) {
    if (room.mode === 'coop' || room.phase !== 'guessing' || !room.hotSeat) return;
    const now = Date.now();
    const waitMs = bypassThrottle ? 0 : (room._lastPreviewEmit || 0) + 150 - now;
    if (waitMs > 0) {
        // Too soon after the last update. Send one when the wait is over, so no move is lost.
        room._previewTimer ??= setTimeout(safely('a guess preview', () => {
            room._previewTimer = null;
            emitGuessPreview(io, room, true);
        }), waitMs);
        return;
    }
    room._lastPreviewEmit = now;

    if (room.teamGame) {
        // People who have finished their part see their team's order so far
        const live = [0, 1].map((team) => teamPreview(room, team));
        const locked = [0, 1].map((team) => lockedPreview(room, team));
        for (const player of Object.values(room.players)) {
            const preview = (player.inSpotlight ? live : locked)[player.team];
            if (player.pendingMidGameChoice || !player.hasGuessed) continue;
            io.sockets.sockets.get(player.id)?.emit(EVENTS.GUESS_PREVIEW, { drafts: preview ? { [`team_${player.team}`]: preview } : {} });
        }
        return;
    }

    const hotSeatSocketId = room.hotSeat.playerId;
    const hotSeatSocket = io.sockets.sockets.get(hotSeatSocketId);
    if (!hotSeatSocket) return;

    const drafts = {};
    for (const [id, player] of Object.entries(room.players)) {
        if (id === hotSeatSocketId || !player.connected || player.pendingMidGameChoice) continue;
        const guess = player.hasGuessed ? player.currentGuess : player.draftGuess;
        if (!guess) continue;
        drafts[id] = { guess, locked: player.hasGuessed };
    }
    hotSeatSocket.emit(EVENTS.GUESS_PREVIEW, { drafts });
}

// For when someone returns, drops out or is removed: who counts, and their ids, may have changed
function emitRoomAndPreview(io, room) {
    emitRoomUpdate(io, room);
    emitGuessPreview(io, room, true);
}

// Anonymous per-browser ID, used only to count unique daily players
function parseDeviceId(value) {
    return typeof value === 'string' && /^[\w-]{8,64}$/.test(value) ? value : null;
}

io.on('connection', (socket) => {
    console.log(`Connected: ${socket.id}`);

    // A bug or a malformed message must not take the server down: every room lives in its memory
    const on = (event, handler) => socket.on(event, (...args) => {
        try {
            handler(...args);
        } catch (err) {
            console.error(`Error handling ${event}:`, err);
        }
    });

    // For anything that would move the game on. Ignored while it's paused.
    const onUnlessPaused = (event, handler) => on(event, (...args) => {
        if (!getRoomBySocketId(socket.id)?.pausedAt) handler(...args);
    });

    // For anyone joining, including players returning to their seat
    function seatPlayer(room) {
        socket.join(room.code);
        // Cancel auto-reveal if hot seat player reconnected during reveal
        if (room.phase === 'reveal' && revealerId(room) === socket.id) cancelAutoReveal(room);
        emitRoomAndPreview(io, room);
        // The game was waiting for people to come back. Give the others a moment too, then go on.
        const others = Object.values(room.players).filter((p) => p.connected && p.id !== socket.id);
        if (room.phase !== 'lobby' && others.length < 2) checkLater(room);
    }

    function checkLater(room, isStillTrue = () => true) {
        setTimeout(safely('moving on', () => {
            if (isStillTrue()) stopWaitingFor(room, io, emitRoomUpdate);
        }), AWAY_MS);
    }

    on(EVENTS.CREATE_ROOM, (data) => {
        const { playerName, deviceId } = data || {};
        if (!playerName || typeof playerName !== 'string' || playerName.trim().length === 0 || playerName.trim().length > MAX_NAME) {
            socket.emit(EVENTS.ERROR, { message: `Name must be 1-${MAX_NAME} characters` });
            return;
        }
        const room = createRoom(playerName.trim(), socket.id, parseDeviceId(deviceId));
        socket.join(room.code);
        emitRoomUpdate(io, room);
    });

    on(EVENTS.JOIN_ROOM, (data) => {
        const { roomCode, playerName, deviceId } = data || {};
        if (!playerName || typeof playerName !== 'string' || playerName.trim().length === 0 || playerName.trim().length > MAX_NAME) {
            socket.emit(EVENTS.ERROR, { message: `Name must be 1-${MAX_NAME} characters` });
            return;
        }
        if (!roomCode || typeof roomCode !== 'string') {
            socket.emit(EVENTS.ERROR, { message: 'Room code is required' });
            return;
        }
        const result = joinRoom(roomCode.trim().toUpperCase(), playerName.trim(), socket.id, parseDeviceId(deviceId));
        if (result.error) {
            socket.emit(EVENTS.ERROR, { message: result.error });
            return;
        }
        seatPlayer(result.room);
    });

    on(EVENTS.RECONNECT, (data) => {
        const { sessionToken, roomCode } = data || {};
        if (!sessionToken || !roomCode) {
            socket.emit(EVENTS.ERROR, { message: 'Invalid reconnect data' });
            return;
        }
        const result = reconnectPlayer(sessionToken, roomCode, socket.id);
        if (result.error) {
            socket.emit(EVENTS.ERROR, { message: result.error });
            return;
        }
        seatPlayer(result.room);
    });

    on(EVENTS.START_GAME, (data) => {
        const { totalRounds, timerSeconds } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }
        if (room.hostId !== socket.id) { socket.emit(EVENTS.ERROR, { message: 'Only host can start' }); return; }
        if (room.phase !== 'lobby') { socket.emit(EVENTS.ERROR, { message: 'Game already started' }); return; }

        // Use pendingSettings (already validated via UPDATE_SETTINGS), with fallback to event payload
        const pending = room.pendingSettings || {};
        const finalRounds = typeof totalRounds === 'number' ? totalRounds : (pending.totalRounds ?? defaultRounds(room));
        const finalTimer = typeof timerSeconds === 'number' ? timerSeconds : (pending.timerSeconds ?? 60);

        // Apply timer setting if provided (0 = no timer)
        const allowedTimers = [0, 30, 45, 60, 90, 120];
        if (allowedTimers.includes(finalTimer)) {
            room.settings.rankingTimerSeconds = finalTimer;
            room.settings.guessingTimerSeconds = finalTimer;
        }

        room.settings.mood = pending.mood || 'mix';

        // With 2 players here, it's a 2-player game. Anyone who dropped out of the lobby can't be part of it.
        const away = Object.values(room.players).filter((p) => !p.connected);
        if (Object.keys(room.players).length - away.length === 2) away.forEach((p) => removePlayer(p.id, io));

        const result = startGame(room, finalRounds, io, emitRoomUpdate);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        recordGameStart(room);
        emitRoomUpdate(io, room);
    });

    on(EVENTS.SET_TEAM, (data) => {
        const room = getRoomBySocketId(socket.id);
        const player = room?.players[data?.playerId];
        if (!player || room.phase !== 'lobby' || room.hostId !== socket.id || ![0, 1].includes(data.team)) return;
        player.team = data.team;
        emitRoomUpdate(io, room);
    });

    on(EVENTS.SHUFFLE_TEAMS, () => {
        const room = getRoomBySocketId(socket.id);
        if (!room || room.phase !== 'lobby' || room.hostId !== socket.id) return;
        shuffleTeams(room);
        emitRoomUpdate(io, room);
    });

    on(EVENTS.UPDATE_SETTINGS, (data) => {
        const room = getRoomBySocketId(socket.id);
        if (!room) return;
        if (room.hostId !== socket.id) return;
        if (room.phase !== 'lobby') return;

        const { totalRounds, timerSeconds, mood, teams } = data || {};
        if (!room.pendingSettings) room.pendingSettings = { totalRounds: null, timerSeconds: 60, mood: 'mix' };

        if (Number.isInteger(totalRounds) && totalRounds >= 1 && totalRounds <= 10) {
            room.pendingSettings.totalRounds = totalRounds;
        }
        const allowedTimers = [0, 30, 45, 60, 90, 120];
        if (typeof timerSeconds === 'number' && allowedTimers.includes(timerSeconds)) {
            room.pendingSettings.timerSeconds = timerSeconds;
        }
        if (MOODS.includes(mood)) {
            room.pendingSettings.mood = mood;
        }
        if (typeof teams === 'boolean') room.pendingSettings.teams = teams;

        emitRoomUpdate(io, room);
    });

    onUnlessPaused(EVENTS.SUBMIT_RANKING, (data) => {
        const { ranking } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }

        if (room.phase === 'sudden_death') {
            const locked = lockOrder(room, room.players[socket.id], ranking);
            if (locked.error) { socket.emit(EVENTS.ERROR, { message: locked.error }); return; }
            if (settleSuddenDeath(room)) clearRoomTimer(room.code);
            emitRoomUpdate(io, room);
            return;
        }

        const result = submitRanking(room, socket.id, ranking);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        const isTeamTurn = room.phase === 'guessing'
        if (isTeamTurn) emitGuessPreview(io, room, true);
        const transitioned = (isTeamTurn ? checkAllGuessed : checkAllRanked)(room, io, emitRoomUpdate);
        if (!transitioned) emitRoomUpdate(io, room);
    });

    onUnlessPaused(EVENTS.SUBMIT_GUESS, (data) => {
        const { guess } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }

        const result = submitGuess(room, socket.id, guess);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        emitGuessPreview(io, room, true);
        const transitioned = checkAllGuessed(room, io, emitRoomUpdate);
        if (!transitioned) emitRoomUpdate(io, room);
    });

    // Silent when it's too late: everyone has locked in and the game has moved on
    onUnlessPaused(EVENTS.UNLOCK, () => {
        const room = getRoomBySocketId(socket.id);
        if (!room) return;
        const unlocked = room.phase === 'sudden_death' ? unlockOrder(room, room.players[socket.id]) : unlock(room, socket.id);
        if (!unlocked) return;
        emitGuessPreview(io, room, true);
        emitRoomUpdate(io, room);
    });

    on(EVENTS.SYNC_RANKING, (data) => {
        const { ranking } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (room?.phase === 'sudden_death') { draftOrder(room, room.players[socket.id], ranking); return; }
        if (!room || !isRankingTime(room, socket.id)) return;
        const player = room.players[socket.id];
        if (!player || player.hasRanked) return;
        if (!isOrderOf(player.cards, ranking)) return;
        player.draftRanking = ranking;
    });

    on(EVENTS.SYNC_GUESS, (data) => {
        const { guess } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (!room || room.phase !== 'guessing') return;
        const player = room.players[socket.id];
        if (!player || player.hasGuessed) return;
        if (draftGuess(room, player, guess)) emitGuessPreview(io, room, false);
    });

    onUnlessPaused(EVENTS.REVEAL_NEXT, (data) => {
        const { positionIndex } = data || {};
        const spot = typeof positionIndex === 'number' ? positionIndex : undefined;
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }

        if (room.phase === 'sudden_death') {
            const revealed = revealSuddenDeath(room, socket.id, spot);
            if (revealed.error) { socket.emit(EVENTS.ERROR, { message: revealed.error }); return; }
            emitRoomUpdate(io, room);
            return;
        }

        const result = revealNext(room, socket.id, io, emitRoomUpdate, spot);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        // emitRoomUpdate already called inside revealNext
    });

    onUnlessPaused(EVENTS.ADVANCE_ROUND, (data) => {
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }

        if (room.phase === 'sudden_death' || (room.phase === 'reveal' && room.hotSeat)) {
            if (!waitingFor(room)) return; // a second tap that lands after the next reveal has started
            const force = data?.force === true && room.hostId === socket.id && room.mode !== 'coop';
            playerReady(room, socket.id, io, emitRoomUpdate, force);
            return;
        }

        if (room.phase === 'lobby') { socket.emit(EVENTS.ERROR, { message: 'Not in scores/reveal phase' }); return; }

        // Between rounds, the host starts the next one. Naming the round means a second tap
        // on the last reveal can't skip the leaderboard.
        if (room.phase !== 'scores' || data?.startRound !== room.currentRoundNumber + 1) return;
        if (room.hostId !== socket.id) { socket.emit(EVENTS.ERROR, { message: 'Only the host can start the round' }); return; }
        startNextRound(room, io, emitRoomUpdate);
    });

    onUnlessPaused(EVENTS.BACK_FINALIST, (data) => {
        const room = getRoomBySocketId(socket.id);
        if (room?.phase !== 'sudden_death') return;
        const result = backFinalist(room, room.players[socket.id], data?.finalistId);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        emitRoomUpdate(io, room);
    });

    on(EVENTS.PLAY_AGAIN, () => {
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }

        if (room.hostId !== socket.id) { socket.emit(EVENTS.ERROR, { message: 'Only the host can start another game' }); return; }

        const result = playAgain(room, io, emitRoomUpdate);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        emitRoomUpdate(io, room);
    });

    onUnlessPaused(EVENTS.KICK_PLAYER, (data) => {
        const { targetId } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }
        if (room.hostId !== socket.id) { socket.emit(EVENTS.ERROR, { message: 'Only host can kick' }); return; }
        if (targetId === socket.id) { socket.emit(EVENTS.ERROR, { message: 'Cannot kick yourself' }); return; }
        if (!room.players[targetId]) { socket.emit(EVENTS.ERROR, { message: 'Player not found' }); return; }

        io.sockets.sockets.get(targetId)?.emit(EVENTS.ERROR, { message: 'The host removed you from the room' });
        const updatedRoom = removePlayer(targetId, io);
        if (!updatedRoom) return;

        // End game if fewer than 2 connected players
        if (hasTooFew(updatedRoom)) {
            clearRoomTimer(updatedRoom.code);
            updatedRoom.timerEndAt = null;
            updatedRoom.phase = 'game_end';
            updatedRoom.endedEarly = true;
        }

        settleSuddenDeath(updatedRoom);

        carryOnWithout(updatedRoom, io, emitRoomUpdate);
        emitRoomAndPreview(io, updatedRoom);
    });

    on(EVENTS.PAUSE_GAME, () => {
        const room = getRoomBySocketId(socket.id);
        if (room?.hostId === socket.id) pauseGame(room, io, emitRoomAndPreview);
    });

    on(EVENTS.RESUME_GAME, () => {
        const room = getRoomBySocketId(socket.id);
        if (room?.hostId === socket.id) resumeGame(room, io, emitRoomAndPreview);
    });

    onUnlessPaused(EVENTS.END_GAME, () => {
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }
        if (room.hostId !== socket.id) { socket.emit(EVENTS.ERROR, { message: 'Only host can end game' }); return; }
        if (room.phase === 'lobby' || room.phase === 'game_end') { socket.emit(EVENTS.ERROR, { message: 'No active game to end' }); return; }

        clearRoomTimer(room.code);
        room.timerEndAt = null;
        if (room.phase === 'sudden_death') finishSuddenDeath(room); // keeps the winner if it's already decided
        room.phase = 'game_end';
        room.endedEarly = true;
        emitRoomUpdate(io, room);
    });

    let feedbackSent = 0;
    on(EVENTS.SEND_FEEDBACK, async (data, reply) => {
        if (typeof reply !== 'function') return;
        const player = getRoomBySocketId(socket.id)?.players[socket.id];
        const message = typeof data?.message === 'string' ? data.message.trim() : '';
        // The limit is only there to stop someone flooding the database
        if (!player || !message || message.length > MAX_FEEDBACK || ++feedbackSent > 20) { reply({ ok: false }); return; }
        reply({ ok: await saveFeedback(getRoomBySocketId(socket.id), player.name, message) });
    });

    on(EVENTS.REJOIN_AS, (data) => {
        const { targetPlayerId } = data || {};
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }
        if (!targetPlayerId) { socket.emit(EVENTS.ERROR, { message: 'Target player required' }); return; }

        const result = rejoinAsPlayer(room, socket.id, targetPlayerId);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }

        recordMidGameJoin(room.players[socket.id]);

        // Cancel auto-reveal if rejoin player is the hot seat
        if (room.phase === 'reveal' && revealerId(room) === socket.id) cancelAutoReveal(room);

        // Check if this unblocks phase transitions
        let transitioned = false;
        if (room.phase === 'ranking') transitioned = checkAllRanked(room, io, emitRoomUpdate);
        else if (room.phase === 'guessing') transitioned = checkAllGuessed(room, io, emitRoomUpdate);
        if (!transitioned) emitRoomAndPreview(io, room);
    });

    on(EVENTS.JOIN_AS_GUESSER, () => {
        const room = getRoomBySocketId(socket.id);
        if (!room) { socket.emit(EVENTS.ERROR, { message: 'Not in a room' }); return; }

        const result = joinAsGuesser(room, socket.id);
        if (result.error) { socket.emit(EVENTS.ERROR, { message: result.error }); return; }
        recordMidGameJoin(room.players[socket.id]);

        let transitioned = false;
        if (room.phase === 'ranking') transitioned = checkAllRanked(room, io, emitRoomUpdate);
        if (!transitioned) emitRoomUpdate(io, room);
    });

    on('disconnect', () => {
        console.log(`Disconnected: ${socket.id}`);
        const room = getRoomBySocketId(socket.id);
        handleDisconnect(socket.id, io, emitRoomAndPreview);
        if (!room) return;
        if (room.mode !== 'coop') continueIfReady(room, io, emitRoomUpdate); // they may have been the last one
        revealIfAway(room, io, emitRoomUpdate);
        // Long enough to refresh the page or switch apps
        checkLater(room, () => room.players[socket.id]?.connected === false);
    });
});

const PORT = process.env.PORT || 3002;
httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
