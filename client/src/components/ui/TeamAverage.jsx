import { useLayoutEffect, useRef } from 'react';

const SLIDE_MS = 600;

// Slides each row from where it was to its new place when the order changes
function useSlide(order) {
    const rows = useRef({});
    const tops = useRef({});
    const key = order.join();
    useLayoutEffect(() => {
        const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        for (const [id, row] of Object.entries(rows.current)) {
            if (!row) continue;
            const moved = (tops.current[id] ?? row.offsetTop) - row.offsetTop;
            tops.current[id] = row.offsetTop;
            if (moved && !isStill) {
                row.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'ease-in-out' });
            }
        }
    }, [key]);
    return (id) => (row) => { rows.current[id] = row; };
}

// How a team's guesses become one order: where each person put every card, and the average.
// The lowest average goes first.
export default function TeamAverage({ order, guesses, cards, color, myId, showAverage = true, showRank = true, className = '' }) {
    const rowRef = useSlide(order);
    const people = Object.keys(guesses).sort((a, b) => (b === myId) - (a === myId));
    const hasMine = myId in guesses;
    return (
        <div className={`bg-surface px-3 py-2 text-left ${className}`}>
            <div className="flex justify-between text-xs text-charcoal/65 font-medium pb-1">
                <span className="flex items-center gap-1.5">
                    {hasMine && <><Dot isMine />You</>}
                    <Dot color={color} />{hasMine ? (people.length > 2 ? 'Teammates' : 'Teammate') : 'Each guess'}
                </span>
                <span>Average</span>
            </div>
            <ol className="relative">
                {order.map((id, i) => {
                    const spots = people.map((p) => guesses[p].indexOf(id) + 1);
                    return (
                        <li key={id} ref={rowRef(id)} className="flex items-center gap-2.5 py-1">
                            <span className={`w-4 flex-shrink-0 font-display text-lg text-brand-dark transition-opacity duration-300 ${showRank ? '' : 'opacity-0'}`}>{i + 1}</span>
                            <span className="flex-1 min-w-0">
                                <span className="block text-charcoal font-medium text-base leading-tight">{cards[id]?.guessText || cards[id]?.text}</span>
                                <span className="flex flex-wrap gap-1 mt-1">
                                    {spots.map((spot, k) => <Dot key={people[k]} color={color} isMine={people[k] === myId}>{spot}</Dot>)}
                                </span>
                            </span>
                            <span className={`text-charcoal font-bold tabular-nums transition-opacity duration-300 ${showAverage ? '' : 'opacity-0'}`}>
                                {(spots.reduce((sum, n) => sum + n, 0) / spots.length).toFixed(1)}
                            </span>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

// Without a number, it's the key at the top
function Dot({ color, isMine, children }) {
    return (
        <span
            className={`inline-flex items-center justify-center rounded-full flex-shrink-0 text-[11px] font-bold ${children ? 'w-5 h-5' : 'w-2.5 h-2.5'}
                ${isMine ? 'bg-brand text-charcoal' : 'text-white'}`}
            style={isMine ? undefined : { backgroundColor: color }}
        >
            {children}
        </span>
    );
}
