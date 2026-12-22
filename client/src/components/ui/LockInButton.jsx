import { useState, useEffect, useRef } from 'react';
import Button from './Button.jsx';

const DOUBLE_TAP_MS = 600; // a second tap this soon is part of the first one

// Locks in on one tap if a card has been moved. If not, it asks first.
export default function LockInButton({ onLockIn, hasMoved, children }) {
    const [isAsking, setIsAsking] = useState(false);
    const [isSent, setIsSent] = useState(false);
    const lastStep = useRef(0);
    const timer = useRef(null);
    useEffect(() => {
        lastStep.current = Date.now();
        return () => clearTimeout(timer.current); // the game moved on first, and used the order on screen
    }, []);

    const needsAnswer = isAsking && !hasMoved;

    function handleTap() {
        if (isSent || Date.now() - lastStep.current < DOUBLE_TAP_MS) return;
        if (!hasMoved && !isAsking) {
            lastStep.current = Date.now();
            setIsAsking(true);
            return;
        }
        setIsSent(true);
        timer.current = setTimeout(() => {
            onLockIn();
            timer.current = setTimeout(() => setIsSent(false), 2000); // can try again if it didn't arrive
        }, 200);
    }

    return (
        <Button onClick={handleTap} className={isSent ? 'animate-pulse-brand' : ''}>
            {needsAnswer ? 'Keep this order?' : children}
        </Button>
    );
}
