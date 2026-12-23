import { useState, useEffect } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Button from './Button.jsx';

function useSecondsLeft(endAt) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!endAt) return;
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [endAt]);
    return endAt ? Math.max(0, Math.ceil((endAt - now) / 1000)) : null;
}

// After a reveal. The game moves on once everyone has tapped it, or when the countdown that
// starts once most people have runs out.
export default function NextButton({ children }) {
    const { room, myPlayer, isHost, advanceRound, continueWithoutWaiting } = useGameState();
    const seconds = useSecondsLeft(room.timerEndAt);
    const waiting = room.waitingFor || [];

    if (waiting.includes(myPlayer?.id)) {
        return (
            <>
                <Button onClick={advanceRound}>{children}</Button>
                {seconds !== null && (
                    <p className="text-center text-charcoal/65 text-sm font-medium tabular-nums mt-2">Moving on in {seconds}s</p>
                )}
            </>
        );
    }

    const names = waiting.map((id) => room.players[id]?.name);
    return (
        <div className="text-center text-charcoal/65 text-sm font-medium">
            <p className="tabular-nums">
                Waiting for {names.length > 3 ? `${names.length} others` : names.join(', ')}{seconds !== null && ` \u00B7 ${seconds}s`}
            </p>
            {isHost && room.mode !== 'coop' && (
                <button onClick={continueWithoutWaiting} className="text-brand-dark underline cursor-pointer py-1.5 px-3">
                    Continue without them
                </button>
            )}
        </div>
    );
}
