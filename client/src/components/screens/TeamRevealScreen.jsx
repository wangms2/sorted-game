import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Button from '../ui/Button.jsx';
import CardText from '../ui/CardText.jsx';
import NamedPrompt from '../ui/NamedPrompt.jsx';
import GuessBadge from '../ui/GuessBadge.jsx';
import Confetti from '../ui/Confetti.jsx';
import CountUpNumber from '../ui/CountUpNumber.jsx';
import PointsGained from '../ui/PointsGained.jsx';
import { TEAMS } from '../../utils/teams.js';

const CARDS = 5;
const NEXT = { turn: 'Next Turn', duel: 'Sudden Death', end: 'See Final Results' };

// Each team's total, and what it gained this turn once its reveal is done (null until then).
// Sudden Death has no totals, only this turn's points.
function TeamScores({ scores, gained }) {
    return (
        <div className="grid grid-cols-2 gap-3">
            {TEAMS.map((team, i) => (
                <div key={team.name} className="flex items-center justify-center gap-2 rounded-xl text-white font-display text-lg px-2 py-1" style={{ backgroundColor: team.color }}>
                    {team.name}
                    {scores ? (
                        <>
                            <CountUpNumber from={scores[i] - gained[i]} value={scores[i]} />
                            <PointsGained points={gained[i]} className="text-white" />
                        </>
                    ) : gained[i] !== null && <span className="animate-roll">+{gained[i]}</span>}
                </div>
            ))}
        </div>
    );
}

function Points({ value }) {
    return (
        <span className={`flex-shrink-0 text-xs font-bold px-2 py-0.5 rounded-lg
            ${value === 2 ? 'animate-hit bg-brand text-charcoal' : value === 1 ? 'bg-brand/30 text-brand-dark' : 'bg-charcoal/10 text-charcoal/65'}`}>
            +{value}
        </span>
    );
}

// Each team's Spotlight player reveals 5th to 1st, next to where their team put the cards
export default function TeamRevealScreen() {
    const { room, myPlayer, isHost, isHotSeat, players, revealNext, advanceRound, continueWithoutWaiting } = useGameState();
    const { hotSeat, teamGame } = room || {};
    if (!hotSeat || !teamGame || !myPlayer) return null;

    const { isDuel, team, teamPoints, teamSpots, revealing, nextId, revealIndex, winner, decidedBy } = hotSeat;
    const isDone = revealIndex >= CARDS;
    const cards = Object.fromEntries((hotSeat.cards || []).map((c) => [c.id, c]));
    const spotlight = room.players[hotSeat.playerId];
    const gained = teamPoints.map((p, i) => (revealing.includes(i) && (i !== team || isDone) ? p : null));
    const scores = teamGame.scores.map((s, i) => s - teamPoints[i] + gained[i]);
    const isTurnOver = isDone && !nextId;
    const isPerfect = isDone && teamPoints[team] === CARDS * 2;
    const hasWon = isDuel && isTurnOver;
    const turnsLeft = room.teamNextUp?.turnsLeft || 0;
    const nextButton = nextId ? `Next: ${room.players[nextId]?.name}\u2019s Reveal` : NEXT[room.teamNextUp?.step] || `Round ${room.currentRoundNumber} Results`;
    const ready = hotSeat.readyPlayers || [];
    const waitingFor = players.filter((p) => p.connected && !p.pendingMidGameChoice && !ready.includes(p.id)).map((p) => p.name);

    const mine = hotSeat.myGuess && isDone
        ? Object.entries(hotSeat.revealedRanking).reduce((sum, [spot, id]) => sum + Math.max(0, 2 - Math.abs(hotSeat.myGuess.indexOf(id) - spot)), 0)
        : null;

    return (
        // Starts at the top, so nothing moves when the results appear below
        <PageLayout className="items-start">
            <div className="w-full max-w-md animate-fade-in">
                <div className={`text-center mb-4 short:mb-2.5 ${isHost ? 'max-sm:px-10' : ''}`}>
                    {isDuel && <p className="font-display text-2xl text-brand-dark leading-tight">Sudden Death</p>}
                    <h2 className="font-display text-xl font-normal text-charcoal leading-snug">
                        {isHotSeat ? hotSeat.assignment?.prompt : <NamedPrompt assignment={hotSeat.assignment} playerId={hotSeat.playerId} />}
                    </h2>
                </div>

                <div className="space-y-3 short:space-y-2 mb-3">
                    {Array.from({ length: CARDS }, (_, spot) => {
                        const cardId = hotSeat.revealedRanking?.[spot];
                        const isNext = isHotSeat && !isDone && spot === CARDS - 1 - revealIndex;
                        return (
                            <div
                                key={spot}
                                onClick={isNext ? () => revealNext(spot) : undefined}
                                className={`flex items-center gap-3 px-4 py-2.5 short:py-1.5 rounded-2xl border-3
                                    ${cardId ? 'bg-card border-charcoal shadow-chunky animate-card-flip'
                                        : `bg-surface ${isNext ? 'border-brand cursor-pointer active:scale-[0.98]' : 'border-surface'}`}`}
                            >
                                <span className={`flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full font-display text-lg
                                    ${cardId ? 'bg-brand text-charcoal' : 'bg-charcoal/10 text-charcoal/65'}`}>
                                    {spot + 1}
                                </span>
                                <span className={`flex-1 min-w-0 font-medium ${cardId ? 'text-charcoal' : 'text-charcoal/20 italic'}`}>
                                    {cardId ? <CardText card={cards[cardId]} forGuesser={!isHotSeat} /> : '???'}
                                </span>
                                {cardId && teamSpots[cardId] && (
                                    <>
                                        <GuessBadge position={teamSpots[cardId]} actual={spot + 1} color={TEAMS[team].color} />
                                        <Points value={Math.max(0, 2 - Math.abs(teamSpots[cardId] - spot - 1))} />
                                    </>
                                )}
                            </div>
                        );
                    })}
                </div>

                {!isDone && (
                    <p className="text-center text-charcoal/65 font-medium mb-4 short:mb-2.5">
                        {isHotSeat ? `Tap number ${CARDS - revealIndex} to reveal it` : `Waiting for ${spotlight?.name || 'someone'} to reveal...`}
                    </p>
                )}

                {isDone && (
                    <>
                        {isPerfect && !hasWon && (
                            <p className="font-display text-2xl leading-tight text-brand-dark text-center text-balance mb-3 animate-slide-up">
                                Perfect! {TEAMS[team].name} got all 5
                            </p>
                        )}
                        {mine !== null && !hasWon && (
                            <p className="text-center text-charcoal/65 text-sm font-medium mb-3 short:mb-2">
                                Your own guess: {mine} of 10
                            </p>
                        )}
                        {hasWon && (
                            <div className="text-center mb-4 short:mb-2.5 animate-slide-up">
                                <p className="font-display text-2xl leading-tight text-brand-dark">{TEAMS[winner].name} wins!</p>
                                {decidedBy !== 'points' && (
                                    <p className="text-charcoal/65 text-sm font-medium">
                                        Tied again, but {TEAMS[winner].name} {{ exact: 'had more exact spots', lockedAt: 'locked in first', coin: 'won a coin flip' }[decidedBy]}
                                    </p>
                                )}
                            </div>
                        )}
                    </>
                )}

                <div className={`bg-surface rounded-2xl px-3 pb-3 ${isDuel ? 'pt-3' : 'pt-1.5'}`}>
                    {!isDuel && (
                        <h3 className="text-center text-charcoal/65 text-[10px] uppercase tracking-wide font-medium mb-1">
                            Leaderboard{room.totalRounds > 1 && ` · Round ${room.currentRoundNumber}`}{isTurnOver && turnsLeft > 0 && ` · ${turnsLeft} ${turnsLeft === 1 ? 'turn' : 'turns'} left`}
                        </h3>
                    )}
                    <TeamScores scores={isDuel ? null : scores} gained={gained} />
                </div>

                {isDone && (
                    <>
                        {(hasWon ? winner === myPlayer.team : isPerfect && team === myPlayer.team) && <Confetti />}
                        <div className="mt-4 short:mt-3">
                            {ready.includes(myPlayer.id) ? (
                                <div className="text-center text-charcoal/65 text-sm font-medium">
                                    <p>Waiting for {waitingFor.length > 3 ? `${waitingFor.length} others` : waitingFor.join(', ')}</p>
                                    {isHost && (
                                        <button onClick={continueWithoutWaiting} className="text-brand-dark underline cursor-pointer py-1.5 px-3">
                                            Continue without them
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <Button onClick={advanceRound}>{nextButton}</Button>
                            )}
                        </div>
                    </>
                )}
            </div>
        </PageLayout>
    );
}
