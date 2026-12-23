// "+4" next to a total, once a reveal has been scored
export default function PointsGained({ points, className = 'text-brand-dark' }) {
    if (!points) return null;
    return <span className={`text-[11px] font-bold animate-count-pop ${className}`}>+{points}</span>;
}
