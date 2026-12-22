// Where one guesser put a card, in their color, next to its real spot.
// Exact: solid with an orange ring. One off: solid. Further off: outline only.
// The number rolls when it changes. Locked guesses get a dark outline.
export default function GuessBadge({ position, actual, color, locked = false, className = '' }) {
    const off = Math.abs(position - actual);
    const missed = off >= 2;
    return (
        <span
            className={`inline-flex items-center justify-center w-6 h-6 rounded-full border-2 text-xs font-bold shrink-0 overflow-hidden transition-colors duration-300
                ${off === 0 ? 'ring-2 ring-brand ring-offset-1 ring-offset-white' : ''} ${className}`}
            style={{
                backgroundColor: missed ? 'var(--color-card)' : color,
                borderColor: locked ? 'var(--color-charcoal)' : color,
                color: missed ? color : 'white',
            }}
        >
            <span key={position} className="animate-roll">{position}</span>
        </span>
    );
}
