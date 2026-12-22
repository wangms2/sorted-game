import AwardArt from './AwardArt.jsx';

// One Awards Night card. Awards about a specific question include it and span both columns.
export default function AwardCard({ award }) {
    const wide = Boolean(award.question);
    return (
        <li
            className={`flex min-w-0 overflow-hidden bg-card border-3 border-charcoal rounded-xl shadow-chunky text-center ${wide ? 'col-span-2' : 'flex-col'}`}
        >
            <div
                className={`flex flex-col items-center justify-center px-2 pt-1.5 pb-1 border-charcoal ${wide ? 'w-2/5 flex-shrink-0 border-r-3' : 'border-b-3'}`}
                style={{ backgroundColor: award.color }}
            >
                <AwardArt label={award.label} className="h-16 short:h-14" />
                <p className="font-display text-sm text-white">{award.label}</p>
            </div>
            <div className={`flex-1 min-w-0 flex flex-col justify-center py-2 short:py-1.5 ${wide ? 'px-3 text-left' : 'px-2'}`}>
                <p className="font-bold text-charcoal leading-tight break-words">{award.winner}</p>
                {wide && <p className="text-sm text-charcoal leading-snug mt-0.5 break-words">{award.question}</p>}
                <p className="text-xs text-charcoal/70 leading-snug mt-0.5 break-words text-balance">{award.reason}</p>
            </div>
        </li>
    );
}
