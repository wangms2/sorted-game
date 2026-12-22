import { useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Button from './Button.jsx';

// Goes back to the cards after locking in, while others are still deciding
export default function UnlockButton() {
    const { unlock } = useGameState();
    const shownAt = useRef(0);
    useEffect(() => { shownAt.current = Date.now(); }, []);

    // Ignores the second half of a double tap on Lock In
    return (
        <Button variant="secondary" onClick={() => Date.now() - shownAt.current > 600 && unlock()}>
            Change my order
        </Button>
    );
}
