import { useState } from 'react';

const PLOT_HEIGHT = 200;

// Dates are plain calendar days; format in UTC so they never shift
export function formatDay(date) {
    return new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// Smallest 1/2/5 x 10^n step that covers max in at most 4 intervals
function getTicks(max) {
    const target = Math.max(max, 4) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= target);
    return Array.from({ length: Math.ceil(Math.max(max, 4) / step) + 1 }, (_, i) => i * step);
}

export default function DailyPlayersChart({ days }) {
    const [active, setActive] = useState(null);
    const ticks = getTicks(Math.max(...days.map((d) => d.players)));
    const top = ticks[ticks.length - 1];
    const labelEvery = Math.ceil(days.length / 5);
    const center = (i) => ((i + 0.5) / days.length) * 100;
    const activeDay = active !== null ? days[active] : null;

    return (
        <div className="relative ml-10 mr-4 mt-14 mb-8" style={{ height: PLOT_HEIGHT }}>
            {ticks.map((t) => (
                <div
                    key={t}
                    className="absolute inset-x-0 border-t border-charcoal/10"
                    style={{ bottom: `${(t / top) * 100}%` }}
                >
                    <span className="absolute right-full mr-2 -translate-y-1/2 text-xs text-charcoal/70 tabular-nums">
                        {t.toLocaleString()}
                    </span>
                </div>
            ))}

            <div className="absolute inset-0 flex" onPointerLeave={() => setActive(null)}>
                {days.map((d, i) => (
                    <div
                        key={d.date}
                        role="img"
                        tabIndex={0}
                        aria-label={`${formatDay(d.date)}: ${d.players} players, ${d.games} games`}
                        onPointerEnter={() => setActive(i)}
                        onPointerDown={() => setActive(i)}
                        onFocus={() => setActive(i)}
                        onBlur={() => setActive(null)}
                        className="flex-1 min-w-0 h-full flex items-end justify-center px-px outline-none focus-visible:bg-charcoal/5"
                    >
                        <div
                            className={`w-full max-w-6 rounded-t ${i === active ? 'bg-amber-dark' : 'bg-amber'}`}
                            style={{ height: `${(d.players / top) * 100}%` }}
                        />
                    </div>
                ))}
            </div>

            {days.map((d, i) => (days.length - 1 - i) % labelEvery === 0 && (
                <span
                    key={d.date}
                    className="absolute top-full mt-2 -translate-x-1/2 text-xs text-charcoal/70 whitespace-nowrap"
                    style={{ left: `${center(i)}%` }}
                >
                    {formatDay(d.date)}
                </span>
            ))}

            {activeDay && (
                <div
                    className="absolute bottom-full mb-2 -translate-x-1/2 bg-charcoal text-white text-sm rounded-lg px-3 py-1 whitespace-nowrap pointer-events-none"
                    style={{ left: `clamp(3.5rem, ${center(active)}%, calc(100% - 3.5rem))` }}
                >
                    <div className="font-semibold">{activeDay.players} {activeDay.players === 1 ? 'player' : 'players'}</div>
                    <div className="text-xs text-white/80">
                        {formatDay(activeDay.date)}, {activeDay.games} {activeDay.games === 1 ? 'game' : 'games'}
                    </div>
                </div>
            )}
        </div>
    );
}
