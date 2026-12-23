import { useRef, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import { EVENTS } from '@shared/socketEvents.js';

let socket = null;
let listenersAttached = false;

function getSocket() {
    if (!socket) {
        socket = io('/', {
            autoConnect: false,
            transports: ['websocket', 'polling'],
        });
        listenersAttached = false;
    }
    return socket;
}

function savedSeat() {
    const sessionToken = sessionStorage.getItem('rankit_sessionToken');
    const roomCode = sessionStorage.getItem('rankit_roomCode');
    return sessionToken && roomCode ? { sessionToken, roomCode } : null;
}

export default function useSocket(onRoomUpdate, onError, onGuessPreview) {
    const onRoomUpdateRef = useRef(onRoomUpdate);
    const onErrorRef = useRef(onError);
    const onGuessPreviewRef = useRef(onGuessPreview);
    onRoomUpdateRef.current = onRoomUpdate;
    onErrorRef.current = onError;
    onGuessPreviewRef.current = onGuessPreview;

    const ensureListeners = useCallback((s) => {
        if (listenersAttached) return;
        s.on(EVENTS.ROOM_UPDATED, (data) => onRoomUpdateRef.current?.(data));
        s.on(EVENTS.ERROR, (data) => onErrorRef.current?.(data));
        s.on(EVENTS.GUESS_PREVIEW, (data) => onGuessPreviewRef.current?.(data));
        // A new connection is a stranger to the server, so ask for our seat back. Queued the moment
        // the old one drops, so it is sent before anything tapped while offline.
        s.on('disconnect', (reason) => {
            const seat = savedSeat();
            if (seat && !reason.startsWith('io ')) s.emit(EVENTS.RECONNECT, seat); // 'io ...' = left or kicked
        });
        listenersAttached = true;
    }, []);

    useEffect(() => {
        const s = getSocket();
        ensureListeners(s);
        if (!s.connected) s.connect();
    }, [ensureListeners]);

    const emit = useCallback((event, data) => {
        const s = getSocket();
        ensureListeners(s);
        if (!s.connected) s.connect();
        s.emit(event, data);
    }, [ensureListeners]);

    // For events the server replies to. null if there's no reply in time.
    const request = useCallback((event, data) => {
        const s = getSocket();
        ensureListeners(s);
        if (!s.connected) s.connect();
        return s.timeout(12000).emitWithAck(event, data).catch(() => null);
    }, [ensureListeners]);

    const tryReconnect = useCallback(() => {
        const seat = savedSeat();
        if (seat) emit(EVENTS.RECONNECT, seat);
        return !!seat;
    }, [emit]);

    const disconnect = useCallback(() => {
        const s = getSocket();
        if (s.connected) s.disconnect();
        socket = null;
        listenersAttached = false;
    }, []);

    return { emit, request, tryReconnect, disconnect };
}
