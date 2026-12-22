import { useRef, useState } from 'react';

// A slider that snaps to the options. The whole strip, labels included, can be tapped or dragged.
// options: [{ val, label }]. Without onChange it only shows the value.
export default function TimerSlider({ options, value, onChange }) {
    const trackRef = useRef(null);
    const [drag, setDrag] = useState(null); // where the finger is, 0 to 1
    const last = options.length - 1;
    const index = Math.max(0, options.findIndex((o) => o.val === value));
    const position = drag ?? index / last;

    const choose = (i) => {
        const next = options[Math.min(last, Math.max(0, i))].val;
        if (next !== value) onChange(next);
    };

    const follow = (e) => {
        const { left, width } = trackRef.current.getBoundingClientRect();
        const at = Math.min(1, Math.max(0, (e.clientX - left) / width));
        setDrag(at);
        choose(Math.round(at * last));
    };

    const onKeyDown = (e) => {
        const target = {
            ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: last,
        }[e.key];
        if (target === undefined) return;
        e.preventDefault();
        choose(target);
    };

    const interactive = onChange && {
        role: 'slider',
        tabIndex: 0,
        'aria-label': 'Timer',
        'aria-valuemin': 0,
        'aria-valuemax': last,
        'aria-valuenow': index,
        'aria-valuetext': options[index].label,
        onKeyDown,
        onPointerDown: (e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            follow(e);
        },
        onPointerMove: (e) => { if (drag !== null) follow(e); },
        onPointerUp: () => setDrag(null),
        onPointerCancel: () => setDrag(null),
    };
    const glide = drag === null ? 'transition-all duration-150' : '';

    return (
        // touch-pan-y: sideways drags move the slider, up and down still scrolls the page
        <div
            {...interactive}
            className={`-mt-2 -mx-2 px-6 pt-3 pb-1 rounded-xl touch-pan-y ${onChange ? 'cursor-pointer' : ''}`}
        >
            <div ref={trackRef} className="relative h-13">
                <div className="absolute top-3 inset-x-0 h-1 bg-surface rounded-full" />
                <div className={`absolute top-3 left-0 h-1 bg-brand rounded-full ${glide}`} style={{ width: `${position * 100}%` }} />
                {options.map((opt, i) => (
                    <div key={opt.val} className="absolute top-1.5 -translate-x-1/2 flex flex-col items-center" style={{ left: `${(i / last) * 100}%` }}>
                        <span className={`w-4 h-4 rounded-full border-2 ${i / last <= position ? 'bg-brand border-brand' : 'bg-white border-surface'}`} />
                        <span className={`text-xs mt-2 font-medium ${i === index ? 'text-brand-dark' : 'text-charcoal/65'}`}>{opt.label}</span>
                    </div>
                ))}
                <div
                    className={`absolute top-0 w-7 h-7 -translate-x-1/2 rounded-full bg-brand border-3 border-charcoal ${glide} ${drag !== null ? 'scale-115' : ''}`}
                    style={{ left: `${position * 100}%` }}
                />
            </div>
        </div>
    );
}
