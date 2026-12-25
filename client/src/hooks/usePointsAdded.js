import { useState, useEffect } from 'react';

const HOLD_MS = 1200; // long enough to see what the last card was worth

// Whether a reveal's points have moved from "+N" into the totals: shortly after the last card,
// or already if the screen opens on a finished reveal
export default function usePointsAdded(isDone) {
    const [added, setAdded] = useState(isDone);
    useEffect(() => {
        if (!isDone) { setAdded(false); return; }
        const timer = setTimeout(() => setAdded(true), HOLD_MS);
        return () => clearTimeout(timer);
    }, [isDone]);
    return isDone && added;
}
