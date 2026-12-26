import { createContext, useState, useCallback, useEffect, useRef } from 'react';
import useSocket from '../hooks/useSocket.js';
import { EVENTS } from '@shared/socketEvents.js';
import { getDeviceId } from '../utils/deviceId.js';

export const GameContext = createContext(null);

// A lock-in that landed just after the game moved on, or twice. The order on screen already
// counted, so there's nothing to tell anyone.
const LATE_LOCK_IN = [
    'Not in ranking phase', 'Not in guessing phase', 'Already submitted ranking', 'Already submitted guess',
    'Sudden Death has moved on', 'Already locked in',
];

const NOT_IN_ROOM = ['Room not found', 'Session not found', 'The host removed you from the room'];

export function GameProvider({ children }) {
    const [room, setRoom] = useState(null);
    const [error, setError] = useState(null);
    const [guessPreview, setGuessPreview] = useState(null);
    const errorTimerRef = useRef(null);
    // How far this device's clock is ahead of the server's. The smallest reading is the
    // most accurate one, because network delay only ever adds to it.
    const clockAheadRef = useRef(Infinity);

    const handleRoomUpdate = useCallback(({ room: update }) => {
        clockAheadRef.current = Math.min(clockAheadRef.current, Date.now() - update.serverNow);
        const roomData = {
            ...update,
            // Server time converted to this device's time, so every countdown matches
            timerEndAt: update.timerEndAt && update.timerEndAt + clockAheadRef.current,
        };
        setRoom(roomData);
        if (roomData.phase !== 'guessing') setGuessPreview(null);
        // Persist session info for reconnection
        const myPlayer = Object.values(roomData.players).find((p) => p.sessionToken);
        if (myPlayer) {
            sessionStorage.setItem('rankit_sessionToken', myPlayer.sessionToken);
            sessionStorage.setItem('rankit_roomCode', roomData.code);
        }
        // Update URL with room code for shareable links
        const url = new URL(window.location);
        if (roomData.code && url.searchParams.get('room') !== roomData.code) {
            url.searchParams.set('room', roomData.code);
            window.history.replaceState({}, '', url);
        }
    }, []);

    const handleError = useCallback(({ message }) => {
        // Clear stale session if room/session no longer exists
        if (NOT_IN_ROOM.includes(message)) {
            sessionStorage.removeItem('rankit_sessionToken');
            sessionStorage.removeItem('rankit_roomCode');
            const url = new URL(window.location);
            url.searchParams.delete('room');
            window.history.replaceState({}, '', url.pathname);
            setRoom(null); // away too long: back to the title screen, not a frozen game
        }
        if (LATE_LOCK_IN.includes(message)) return;
        setError(message === 'Session not found' ? 'You are no longer in that room' : message);
        clearTimeout(errorTimerRef.current);
        errorTimerRef.current = setTimeout(() => setError(null), 4000);
    }, []);

    const handleGuessPreview = useCallback(({ drafts }) => {
        setGuessPreview(drafts);
    }, []);

    const { emit, request, tryReconnect, disconnect } = useSocket(handleRoomUpdate, handleError, handleGuessPreview);

    // Attempt reconnection on mount
    useEffect(() => {
        tryReconnect();
    }, [tryReconnect]);

    const createRoom = useCallback(
        (playerName) => emit(EVENTS.CREATE_ROOM, { playerName, deviceId: getDeviceId() }),
        [emit]
    );

    const joinRoom = useCallback(
        (roomCode, playerName) => emit(EVENTS.JOIN_ROOM, { roomCode, playerName, deviceId: getDeviceId() }),
        [emit]
    );

    const startGame = useCallback(
        (totalRounds, timerSeconds) => emit(EVENTS.START_GAME, { totalRounds, timerSeconds }),
        [emit]
    );

    const updateSettings = useCallback(
        (settings) => emit(EVENTS.UPDATE_SETTINGS, settings),
        [emit]
    );

    const setTeam = useCallback((playerId, team) => emit(EVENTS.SET_TEAM, { playerId, team }), [emit]);

    const shuffleTeams = useCallback(() => emit(EVENTS.SHUFFLE_TEAMS), [emit]);

    const submitRanking = useCallback(
        (ranking) => emit(EVENTS.SUBMIT_RANKING, { ranking }),
        [emit]
    );

    const submitGuess = useCallback(
        (guess) => emit(EVENTS.SUBMIT_GUESS, { guess }),
        [emit]
    );

    const syncRanking = useCallback(
        (ranking) => emit(EVENTS.SYNC_RANKING, { ranking }),
        [emit]
    );

    const syncGuess = useCallback(
        (guess) => emit(EVENTS.SYNC_GUESS, { guess }),
        [emit]
    );

    const unlock = useCallback(() => emit(EVENTS.UNLOCK), [emit]);

    const revealNext = useCallback((positionIndex) => emit(EVENTS.REVEAL_NEXT, { positionIndex }), [emit]);

    const backFinalist = useCallback((finalistId) => emit(EVENTS.BACK_FINALIST, { finalistId }), [emit]);

    const advanceRound = useCallback(() => emit(EVENTS.ADVANCE_ROUND), [emit]);

    // Host only, from the leaderboard between rounds
    const startRound = useCallback((number) => emit(EVENTS.ADVANCE_ROUND, { startRound: number }), [emit]);

    // Host only: go on without waiting for everyone to tap Next
    const continueWithoutWaiting = useCallback(() => emit(EVENTS.ADVANCE_ROUND, { force: true }), [emit]);

    // Host only
    const pauseGame = useCallback(() => emit(EVENTS.PAUSE_GAME), [emit]);
    const resumeGame = useCallback(() => emit(EVENTS.RESUME_GAME), [emit]);

    const playAgain = useCallback(() => emit(EVENTS.PLAY_AGAIN), [emit]);

    const kickPlayer = useCallback(
        (targetId) => emit(EVENTS.KICK_PLAYER, { targetId }),
        [emit]
    );

    const rejoinAs = useCallback(
        (targetPlayerId) => emit(EVENTS.REJOIN_AS, { targetPlayerId }),
        [emit]
    );

    const joinAsGuesser = useCallback(
        () => emit(EVENTS.JOIN_AS_GUESSER),
        [emit]
    );

    const endGame = useCallback(
        () => emit(EVENTS.END_GAME),
        [emit]
    );

    const sendFeedback = useCallback(
        async (message) => (await request(EVENTS.SEND_FEEDBACK, { message }))?.ok === true,
        [request]
    );

    const leaveRoom = useCallback(() => {
        disconnect();
        setRoom(null);
        sessionStorage.removeItem('rankit_sessionToken');
        sessionStorage.removeItem('rankit_roomCode');
        // Clear room code from URL
        const url = new URL(window.location);
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.pathname);
    }, [disconnect]);

    const clearError = useCallback(() => setError(null), []);

    return (
        <GameContext.Provider
            value={{
                room,
                error,
                guessPreview,
                createRoom,
                sendFeedback,
                joinRoom,
                startGame,
                updateSettings,
                setTeam,
                shuffleTeams,
                submitRanking,
                syncRanking,
                submitGuess,
                unlock,
                syncGuess,
                revealNext,
                backFinalist,
                advanceRound,
                startRound,
                continueWithoutWaiting,
                playAgain,
                kickPlayer,
                rejoinAs,
                joinAsGuesser,
                endGame,
                pauseGame,
                resumeGame,
                leaveRoom,
                clearError,
            }}
        >
            {children}
        </GameContext.Provider>
    );
}
