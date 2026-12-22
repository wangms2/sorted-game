import { useState } from 'react';

const COLORS = ['var(--color-brand)', '#F3D08A', '#D98C8C', '#7F93C2', '#8DB59A'];

// One short burst when the game ends. Hidden for players who prefer reduced motion.
export default function Confetti() {
    const [pieces] = useState(() =>
        Array.from({ length: 60 }, (_, i) => ({
            left: `${Math.random() * 100}%`,
            backgroundColor: COLORS[i % COLORS.length],
            animationDelay: `${Math.random() * 0.6}s`,
            animationDuration: `${1.8 + Math.random() * 1.2}s`,
            '--spin': `${360 + Math.random() * 720}deg`,
        }))
    );
    return (
        <div aria-hidden="true" className="fixed inset-0 z-30 overflow-hidden pointer-events-none motion-reduce:hidden">
            {pieces.map((style, i) => (
                <span key={i} style={style} className="absolute -top-4 w-2 h-3 rounded-sm animate-confetti" />
            ))}
        </div>
    );
}
