import { useState, useEffect, useRef } from 'react';

// Counts up to value when it changes. It starts at `from`, or pops in from 0 without one.
export default function CountUpNumber({ value, from }) {
    const [display, setDisplay] = useState(from ?? 0);
    const shown = useRef(from ?? 0);
    useEffect(() => {
        const show = (n) => { shown.current = n; setDisplay(n); };
        if (value <= shown.current) { show(value); return; }
        const step = Math.max(1, Math.ceil((value - shown.current) / 20));
        const interval = setInterval(() => {
            show(Math.min(shown.current + step, value));
            if (shown.current >= value) clearInterval(interval);
        }, 30);
        return () => clearInterval(interval);
    }, [value]);
    return <span className={`inline-block ${from === undefined ? 'animate-count-pop' : ''}`}>{display}</span>;
}
