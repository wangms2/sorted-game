import Card from './Card.jsx';
import CountUpNumber from './CountUpNumber.jsx';
import { medalFor, placeOf } from '../../utils/medal.js';

// Everyone's score, best first. showMoves adds how many places each player went up or down this round.
export default function Leaderboard({ players, rankScore = (p) => p.score, showMoves = false, className = '' }) {
    const sorted = [...players].sort((a, b) => rankScore(b) - rankScore(a));
    const scores = sorted.map(rankScore);
    const twoColumns = sorted.length >= 6; // reads down the left column, then the right
    const placesUp = (p) => placeOf(p.scoreBefore, sorted.map((o) => o.scoreBefore)) - placeOf(rankScore(p), scores);

    return (
        <Card className={className}>
            <div
                className={twoColumns ? 'grid grid-flow-col grid-cols-2 gap-x-2 gap-y-2 short:gap-y-1' : 'space-y-3 short:space-y-1'}
                style={twoColumns ? { gridTemplateRows: `repeat(${Math.ceil(sorted.length / 2)}, auto)` } : undefined}
            >
                {sorted.map((player) => {
                    const isFirst = rankScore(player) === scores[0];
                    const up = showMoves ? placesUp(player) : 0;
                    return (
                        <div
                            key={player.id}
                            className={`flex items-center min-w-0 py-2 short:py-1 rounded-xl ${twoColumns ? 'gap-1.5 px-1.5' : 'gap-3 px-3'}
                                ${isFirst ? 'bg-brand-light border-2 border-brand' : twoColumns ? 'border-2 border-transparent' : ''}`}
                        >
                            <span className={`text-brand-dark font-bold text-right flex-shrink-0 ${twoColumns ? 'w-6' : 'w-8'}`}>
                                {medalFor(rankScore(player), scores)}
                            </span>
                            <span className={`flex-1 min-w-0 truncate font-medium text-charcoal ${isFirst && !twoColumns ? 'text-lg' : ''}`}>
                                {player.name}
                                {player.guesserOnly && (
                                    <span className="ml-2 text-xs text-charcoal/65 font-normal">guesser</span>
                                )}
                            </span>
                            {up !== 0 && (
                                <span
                                    aria-label={`${up > 0 ? 'Up' : 'Down'} ${Math.abs(up)}`}
                                    className={`flex-shrink-0 text-xs font-bold ${up > 0 ? 'text-[#3A766F]' : 'text-charcoal/65'}`}
                                >
                                    {up > 0 ? '\u25B2' : '\u25BC'}{Math.abs(up)}
                                </span>
                            )}
                            <span className={`font-bold flex-shrink-0 ${isFirst ? 'text-brand-dark' : 'text-charcoal'} ${twoColumns ? '' : isFirst ? 'text-xl' : 'text-lg'}`}>
                                <CountUpNumber value={player.score} />
                            </span>
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}
