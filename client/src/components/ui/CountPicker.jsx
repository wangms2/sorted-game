import { useState } from 'react';

const styleFor = (isOn, isHost) => `flex-1 min-w-0 py-2 rounded-xl font-semibold text-center transition
    ${isOn ? 'bg-brand text-charcoal' : isHost ? 'bg-surface text-charcoal hover:bg-surface/70' : 'bg-surface text-charcoal/65'}`;

// options: [{ val, label, isOff }]. A few preset numbers, and a # button to type another one from 1 to 10. Read-only without onChange.
export default function CountPicker({ options, value, onChange, label }) {
    const [typed, setTyped] = useState(null); // text being typed into the # button, null when not typing
    const isCustom = !options.some((o) => o.val === value);

    if (!onChange) {
        return (
            <div className="flex gap-2">
                {options.map((o) => <div key={o.val} className={styleFor(value === o.val, false)}>{o.label}</div>)}
                {isCustom && <div className={styleFor(true, false)}>{value}</div>}
            </div>
        );
    }

    return (
        <div className="flex gap-2">
            {options.map((o) => (
                <button key={o.val} disabled={o.isOff} onClick={() => onChange(o.val)} className={`cursor-pointer disabled:cursor-default disabled:opacity-40 ${styleFor(typed === null && value === o.val, true)}`}>
                    {o.label}
                </button>
            ))}
            {typed === null ? (
                <button onClick={() => setTyped('')} aria-label={`Choose another ${label}`} className={`cursor-pointer ${styleFor(isCustom, true)}`}>
                    {isCustom ? value : '#'}
                </button>
            ) : (
                <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    aria-label={`${label}, 1 to 10`}
                    placeholder="1–10"
                    value={typed}
                    onChange={(e) => {
                        const n = Math.min(10, parseInt(e.target.value.replace(/\D/g, ''), 10) || 0);
                        setTyped(n ? String(n) : '');
                        if (n) onChange(n);
                    }}
                    onBlur={() => setTyped(null)}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                    className="flex-1 min-w-0 w-0 py-2 rounded-xl bg-brand text-charcoal text-center font-semibold outline-none placeholder:text-charcoal/60"
                />
            )}
        </div>
    );
}
