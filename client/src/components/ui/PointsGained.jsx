// "+4" next to a total. Rolls each time it grows, and keeps its space while it's empty.
export default function PointsGained({ points, className = 'text-brand-dark' }) {
    return (
        <span className={`inline-block min-w-4.5 text-left text-[11px] font-bold ${className}`}>
            {points > 0 && <span key={points} className="inline-block animate-roll">+{points}</span>}
        </span>
    );
}
