import { useState, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Button from './Button.jsx';

const DOUBLE_TAP_MS = 500; // a second tap this soon is part of the first one

// Covers the cards while the game is paused. The screen underneath stays as it was.
export default function PauseScreen() {
    const { room, players, isHost, resumeGame } = useGameState();
    const { isPaused } = room;
    const [isResuming, setIsResuming] = useState(false);
    const dialog = useRef(null);
    const openedAt = useRef(0);

    useEffect(() => {
        if (isPaused) {
            openedAt.current = Date.now();
            if (!dialog.current.open) dialog.current.showModal();
            return;
        }
        // Stays up for a moment, so a second tap on Resume can't land on the game
        const id = setTimeout(() => { dialog.current?.close(); setIsResuming(false); }, DOUBLE_TAP_MS);
        return () => clearTimeout(id);
    }, [isPaused]);

    useEffect(() => {
        if (!isResuming) return;
        const id = setTimeout(() => setIsResuming(false), 3000); // can try again if it didn't arrive
        return () => clearTimeout(id);
    }, [isResuming]);

    function handleResume() {
        if (Date.now() - openedAt.current < DOUBLE_TAP_MS) return;
        setIsResuming(true);
        resumeGame();
    }

    const away = players.filter((p) => !p.connected && !p.pendingMidGameChoice).map((p) => p.name);

    return (
        <dialog
            ref={dialog}
            aria-labelledby="pause-title"
            onKeyDown={(e) => { if (e.key === 'Escape') e.preventDefault(); }}
            onCancel={(e) => e.preventDefault()}
            onClose={() => { if (isPaused) dialog.current.showModal(); }} // Android's back button can still close it
            className="w-full h-dvh max-w-none max-h-none bg-page outline-none"
        >
            <div className="min-h-full flex items-center justify-center p-4">
                <div className="w-full max-w-xs text-center">
                    <h2 id="pause-title" className="font-display text-4xl font-normal text-charcoal mb-3">Game paused</h2>
                    {away.length > 0 && (
                        <p className="text-charcoal/65 font-medium mb-3">Away: {away.join(', ')}</p>
                    )}
                    {isHost ? (
                        <div className="mt-6">
                            <Button onClick={handleResume} loading={isResuming}>Resume</Button>
                        </div>
                    ) : (
                        <p className="text-charcoal/65 font-medium">{room.players[room.hostId]?.name} will resume the game</p>
                    )}
                </div>
            </div>
        </dialog>
    );
}
