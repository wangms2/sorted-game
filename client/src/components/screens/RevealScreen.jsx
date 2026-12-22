import { useState, useEffect } from 'react';
import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import CardText from '../ui/CardText.jsx';
import Button from '../ui/Button.jsx';
import NamedPrompt from '../ui/NamedPrompt.jsx';
import GuessBadge from '../ui/GuessBadge.jsx';
import Confetti from '../ui/Confetti.jsx';
import { playerColor } from '../../utils/playerColors.js';

function CountUpNumber({ value, prefix = '' }) {
    const [display, setDisplay] = useState(0);
    useEffect(() => {
        if (value === 0) { setDisplay(0); return; }
        let start = 0;
        const step = Math.max(1, Math.ceil(value / 15));
        const interval = setInterval(() => {
            start = Math.min(start + step, value);
            setDisplay(start);
            if (start >= value) clearInterval(interval);
        }, 30);
        return () => clearInterval(interval);
    }, [value]);
    return <span className="animate-count-pop inline-block">{prefix}{display}</span>;
}

export default function RevealScreen() {
    const { room, isHost, isHotSeat, revealNext, advanceRound, players, myPlayer } = useGameState();
    const hotSeat = room?.hotSeat;
    const [scoringOpen, setScoringOpen] = useState(false);

    if (!room || !hotSeat) return null;

    const isCoop = room.mode === 'coop';
    const isBonus = !!hotSeat.isBonus; // the group's order, revealed by the host
    const coopPhase = hotSeat.coopPhase;
    const isSecondReveal = coopPhase === 'reveal_second';

    // In coop, the spotlight (revealer) is the target player
    const targetPlayerId = hotSeat.targetPlayerId || hotSeat.playerId;
    const nameWidth = players.length <= 4 ? 'max-w-28' : players.length <= 7 ? 'max-w-20' : 'max-w-16'; // full names when there's room
    const targetPlayer = room.players[targetPlayerId];
    const targetName = (isBonus ? room.players[room.hostId] : targetPlayer)?.name || 'Unknown';
    const assignment = hotSeat.assignment;

    // Determine who controls the reveal
    const myId = myPlayer?.id;
    const isMyRanking = myId === targetPlayerId;
    const canReveal = isCoop
        ? myId === targetPlayerId  // in coop, the person being revealed controls it
        : isBonus ? isHost : isHotSeat;

    const revealedRanking = hotSeat.revealedRanking || {};
    const revealedPositions = new Set(hotSeat.revealedPositions || []);
    const revealIndex = hotSeat.revealIndex;
    const allRevealed = revealIndex >= 5;
    const canTap = (index) => canReveal && !allRevealed && (!isBonus || index === 4 - revealIndex); // bonus: last place first
    const myGuess = hotSeat.myGuess || null;
    const guesserId = hotSeat.guesserId || null;
    const perfectIds = (allRevealed && hotSeat.perfectGuessers) || [];
    const readyPlayers = new Set(hotSeat.readyPlayers || []);
    const iAmReady = myId ? readyPlayers.has(myId) : false;

    // Build a card lookup from shuffled cards
    const cardMap = {};
    if (hotSeat.cards) {
        for (const card of hotSeat.cards) {
            cardMap[card.id] = card;
        }
    }

    // In coop, myGuess is actually the guesser's guess (could be either player)
    const guesserName = isCoop && guesserId ? (room.players[guesserId]?.name || 'Guesser') : null;
    // Show guess column if we have a guess (competitive: always if non-hotseat; coop: both see it)
    const showGuessColumn = !!myGuess;

    // Build the 5 slots
    const slots = [];
    for (let i = 0; i < 5; i++) {
        const isRevealed = revealedPositions.has(i);
        if (isRevealed) {
            const cardId = revealedRanking[i];
            let myGuessedPos = null;
            let pointsEarned = null;
            if (myGuess && myGuess.length > 0) {
                const guessIdx = myGuess.indexOf(cardId);
                if (guessIdx !== -1) {
                    myGuessedPos = guessIdx + 1;
                    const diff = Math.abs(myGuessedPos - (i + 1));
                    pointsEarned = diff === 0 ? 2 : diff === 1 ? 1 : 0;
                }
            }
            slots.push({
                position: i + 1,
                index: i,
                revealed: true,
                card: cardMap[cardId] || { id: cardId, text: cardId },
                myGuessedPos,
                pointsEarned,
            });
        } else {
            slots.push({ position: i + 1, index: i, revealed: false, card: null, myGuessedPos: null, pointsEarned: null });
        }
    }

    // Assign colors by playerOrder index (consistent across screens)
    const playerColors = {};
    (room.playerOrder || []).forEach((id, i) => {
        playerColors[id] = playerColor(i);
    });

    // All guesses (only available to hot seat player)
    const allGuesses = hotSeat.allGuesses || null;

    // Determine guesser count for two-row badge layout
    const guesserIds = allGuesses
        ? (room.playerOrder || []).filter(id => id !== hotSeat.playerId && allGuesses[id])
        : [];
    const useTwoRowBadges = guesserIds.length >= 5;

    // Helper to render guesser badges for a slot
    function guesserBadgesFor(slot) {
        return guesserIds.map(id => {
            const guessPos = allGuesses[id].indexOf(slot.card?.id);
            if (guessPos === -1) return null;
            return (
                <GuessBadge
                    key={id}
                    position={guessPos + 1}
                    actual={slot.position}
                    color={playerColors[id]}
                    className={guessPos + 1 === slot.position ? 'animate-hit' : ''}
                />
            );
        });
    }

    // Score entries — all players, ordered by playerOrder (spotlight order)
    const roundScores = hotSeat.roundScores || {};
    const scoreEntries = (room.playerOrder || [])
        .map((id) => {
            const p = room.players[id];
            if (!p) return null;
            return {
                id,
                name: p.name,
                roundPoints: roundScores[id] ?? 0,
                totalScore: p.score,
                isHotSeat: id === hotSeat.playerId,
            };
        })
        .filter(Boolean);

    // What's next — find next eligible spotlight (skip guesserOnly/disconnected)
    const hotSeatIndex = room.hotSeatIndex;
    let nextHotSeatId = null;
    for (let i = hotSeatIndex + 1; i < room.playerOrder.length; i++) {
        const pid = room.playerOrder[i];
        const p = room.players[pid];
        if (p && p.connected && !p.guesserOnly) {
            nextHotSeatId = pid;
            break;
        }
    }
    const moreHotSeats = nextHotSeatId !== null;
    const nextHotSeatName = nextHotSeatId ? room.players[nextHotSeatId]?.name : null;
    const currentRound = room.currentRoundNumber;
    const totalRounds = room.totalRounds;
    const isLastSpotlightLastRound = isCoop
        ? (isSecondReveal && currentRound >= totalRounds)
        : (!moreHotSeats && currentRound >= totalRounds);

    // In coop first reveal, next is the second reveal
    const secondPlayerName = isCoop && hotSeat.coopSecondId
        ? room.players[hotSeat.coopSecondId]?.name
        : null;

    function getNextButtonText() {
        if (isCoop) {
            if (!isSecondReveal) {
                return `Next: ${secondPlayerName || 'Partner'}'s Reveal`;
            }
            if (currentRound >= totalRounds) return 'See Final Results';
            return `Round ${currentRound} Results`;
        }
        if (!moreHotSeats && room.bonusNext) return 'Bonus Round';
        if (room.suddenDeathNext) return 'Sudden Death';
        if (isLastSpotlightLastRound) return 'See Final Results';
        if (nextHotSeatName) return `Next Spotlight: ${nextHotSeatName}`;
        if (moreHotSeats) return 'Next Spotlight';
        return `Round ${currentRound} Results`;
    }

    // "Perfect! Theo and Sam got all 5", worded for whoever is looking
    function perfectMessage() {
        const names = perfectIds
            .filter((id) => id !== myId && room.players[id])
            .map((id) => room.players[id].name);
        if (perfectIds.includes(myId)) names.unshift('You');
        const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
        return `Perfect! ${list} got all 5${isMyRanking ? ' of yours' : ''}`;
    }

    const connectedCount = players.filter(p => p.connected).length;
    const readyCount = readyPlayers.size;

    // "?" inside the score card, and the explanation it opens
    const scoringButton = (
        <button
            onClick={() => setScoringOpen(!scoringOpen)}
            aria-label="How scoring works"
            aria-expanded={scoringOpen}
            className="flex-shrink-0 p-1.5 cursor-pointer group"
        >
            <span className="w-5 h-5 flex items-center justify-center rounded-full border-2 border-charcoal/65 text-charcoal/65 text-xs font-bold group-hover:text-charcoal group-hover:border-charcoal transition">
                {scoringOpen ? '✕' : '?'}
            </span>
        </button>
    );
    const scoringHelp = scoringOpen && (
        <div className="text-charcoal/65 text-xs leading-relaxed text-center pt-1 pb-1.5">
            <p>
                <span className="font-semibold text-brand-dark">+2</span> right spot,{' '}
                <span className="font-semibold text-brand-dark">+1</span> one spot off
            </p>
            {isBonus && <p>The group&apos;s order is the average of everyone&apos;s rankings</p>}
            {!isCoop && !isBonus && (
                <p>Spotlight player: <span className="font-semibold text-brand-dark">+1</span> for each guess in the right spot</p>
            )}
        </div>
    );

    return (
        <PageLayout>
            <div className="w-full max-w-lg animate-fade-in">
                {/* Header */}
                <div className={`text-center mb-5 short:mb-3 ${isHost ? 'max-sm:px-10' : ''}`}>
                    {isCoop && (
                        <p className="text-charcoal/65 text-xs mb-1 font-medium">Reveal {isSecondReveal ? '2' : '1'} of 2</p>
                    )}
                    {isBonus && <p className="font-display text-brand-dark mb-1 short:mb-0.5">The group&apos;s order</p>}
                    <h2 className="font-display text-xl font-normal text-charcoal leading-snug">
                        {isMyRanking || isBonus ? assignment?.prompt : <NamedPrompt assignment={assignment} playerId={targetPlayerId} />}
                    </h2>
                </div>

                {/* Compact scoreboard bar */}
                <div className="bg-surface rounded-2xl px-3 py-2 mb-4 short:py-1.5 short:mb-2 flex items-center justify-center gap-x-2 gap-y-1.5 flex-wrap">
                    {scoreEntries.map((entry) => (
                        <div key={entry.id} className="flex items-center gap-1 rounded-lg px-1.5">
                            <span
                                className={`text-xs font-medium truncate ${nameWidth} text-white px-1.5 py-0.5 rounded`}
                                style={{ backgroundColor: playerColors[entry.id] || '#888' }}
                            >
                                {entry.name}
                            </span>
                            {entry.isHotSeat && <span className="text-brand-dark text-[10px]">&#x2605;</span>}
                            <span className={`font-bold text-xs ${entry.roundPoints > 0 ? 'text-brand-dark' : 'text-charcoal/65'}`}>
                                <CountUpNumber value={entry.roundPoints} prefix="+" />
                            </span>
                        </div>
                    ))}
                </div>


                {/* Scale label + column legend */}
                <div className="flex items-center gap-3 px-4 mb-2 short:mb-1 text-xs text-charcoal/65 font-medium">
                    {showGuessColumn ? <span className="w-8 text-center">{guesserName || 'You'}</span> : null}
                    <span className="w-8 text-center">&#x2B06;</span>
                    <span>Most</span>
                </div>

                {/* Card slots */}
                <div className="space-y-3 mb-3">
                    {slots.map((slot) => {
                        let borderColor = 'border-charcoal';
                        let bgAccent = '';
                        if (slot.revealed && slot.pointsEarned !== null) {
                            if (slot.pointsEarned === 2) {
                                borderColor = 'border-brand-dark';
                                bgAccent = 'bg-brand/5';
                            } else if (slot.pointsEarned === 1) {
                                borderColor = 'border-brand-dark/40';
                                bgAccent = 'bg-brand/[0.02]';
                            }
                        }
                        return (
                            <div
                                key={slot.position}
                                style={{ '--glow-delay': `${500 + slot.index * 130}ms` }}
                                onClick={() => !slot.revealed && canTap(slot.index) && revealNext(slot.index)}
                                className={`rounded-2xl transition-all duration-300
                                    ${slot.revealed
                                        ? `bg-card ${bgAccent} border-3 ${borderColor} ${slot.pointsEarned ? 'shadow-[0_4px_0_currentColor] text-brand-dark' : 'shadow-chunky'} ${perfectIds.length ? 'animate-perfect' : 'animate-card-flip'}`
                                        : `bg-surface border-3 ${isBonus && canTap(slot.index) ? 'border-brand' : 'border-surface'} ${canTap(slot.index) ? 'cursor-pointer hover:border-brand/30 hover:bg-surface/80 active:scale-[0.98]' : ''}`}`}
                            >
                                <div className={`flex items-center gap-3 px-4 py-3 short:py-2 ${useTwoRowBadges ? 'short:py-1.5' : ''}`}>
                                    {slot.revealed && slot.myGuessedPos !== null ? (
                                        <span title="Your guessed position" className={`flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-lg font-bold text-xs
                                            ${slot.pointsEarned === 2 ? 'bg-brand/20 text-brand-dark' : slot.pointsEarned === 1 ? 'bg-brand/10 text-brand-dark/60' : 'bg-charcoal/5 text-charcoal/65'}`}>
                                            {slot.myGuessedPos}
                                        </span>
                                    ) : (
                                        showGuessColumn && <span className="flex-shrink-0 w-8 h-8" />
                                    )}

                                    <span className={`flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full font-display text-lg
                                        ${slot.revealed ? 'bg-brand text-charcoal' : 'bg-charcoal/10 text-charcoal/65'}`}>
                                        {slot.position}
                                    </span>
                                    {slot.revealed ? (
                                        <span className="text-charcoal font-medium text-lg short:text-base flex-1 min-w-0">
                                            <CardText card={slot.card} forGuesser={!isMyRanking} />
                                        </span>
                                    ) : (
                                        <span className="text-charcoal/20 italic text-lg short:text-base flex-1">???</span>
                                    )}

                                    {/* Inline guesser badges for ≤4 guessers */}
                                    {!useTwoRowBadges && slot.revealed && allGuesses && (
                                        <div className="flex flex-wrap gap-1 shrink-0">
                                            {guesserBadgesFor(slot)}
                                        </div>
                                    )}

                                    {slot.revealed && slot.pointsEarned !== null && (
                                        <span className={`flex-shrink-0 text-xs font-bold px-2 py-0.5 rounded-lg
                                            ${slot.pointsEarned === 2 ? 'animate-hit bg-brand text-charcoal' : slot.pointsEarned === 1 ? 'bg-brand/30 text-brand-dark' : 'bg-charcoal/10 text-charcoal/65'}`}>
                                            +{slot.pointsEarned}
                                        </span>
                                    )}
                                </div>
                                {/* Below-text guesser badges for 5+ guessers */}
                                {useTwoRowBadges && slot.revealed && allGuesses && (
                                    <div className="flex flex-wrap gap-1.5 px-4 pb-3 -mt-1 short:pb-1.5 short:-mt-2 ml-11">
                                        {guesserBadgesFor(slot)}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Scale label bottom */}
                <div className="flex items-center gap-3 px-4 mb-4 short:mb-2 text-xs text-charcoal/65 font-medium">
                    {showGuessColumn && <span className="w-8" />}
                    <span className="w-8 text-center">&#x2B07;</span>
                    <span>Least</span>
                </div>

                {/* Instruction (during reveals) */}
                {!allRevealed && (
                    <div className="text-center mb-4">
                        <p className="text-charcoal/65 font-medium">
                            {canReveal
                                ? (isBonus ? `Tap number ${5 - revealIndex} to reveal it` : 'Tap a card to reveal it')
                                : `Waiting for ${targetName} to reveal...`}
                        </p>
                    </div>
                )}

                {/* Perfect guess */}
                {perfectIds.length > 0 && (
                    <p className="font-display text-2xl leading-tight text-brand-dark text-center text-balance mb-4 short:mb-3 animate-slide-up">
                        {perfectMessage()}
                    </p>
                )}
                {perfectIds.length > 0 && (isMyRanking || perfectIds.includes(myId)) && <Confetti />}

                {/* Post-reveal: total scores */}
                {allRevealed && (
                    <div className="space-y-3 mb-2">
                        {isCoop ? (
                            <>
                                {/* Coop: show 2pt/1pt/0pt breakdown */}
                                {(() => {
                                    const counts = { 2: 0, 1: 0, 0: 0 };
                                    for (const slot of slots) {
                                        if (slot.revealed && slot.pointsEarned !== null) {
                                            counts[slot.pointsEarned]++;
                                        }
                                    }
                                    return (
                                        <div className="bg-surface rounded-2xl px-3 py-1.5">
                                            <div className="flex items-center justify-center gap-1">
                                                <p className="text-center text-charcoal/65 text-xs font-medium">
                                                    <span className="whitespace-nowrap">
                                                        Connection Score: <span className="text-brand-dark font-bold">
                                                            <CountUpNumber value={players.reduce((sum, p) => sum + p.score, 0)} />
                                                        </span>
                                                    </span>
                                                    {' · '}
                                                    <span className="whitespace-nowrap">{counts[2]} exact · {counts[1]} off by one · {counts[0]} missed</span>
                                                </p>
                                                {scoringButton}
                                            </div>
                                            {scoringHelp}
                                        </div>
                                    );
                                })()}
                            </>
                        ) : (
                            <div className="bg-surface rounded-2xl px-3 pt-1 pb-2.5">
                                <div className="flex items-center justify-center gap-1">
                                    <h3 className="text-charcoal/65 text-[10px] uppercase tracking-wide font-medium">Leaderboard</h3>
                                    {scoringButton}
                                </div>
                                <div className="flex items-center justify-center gap-x-2 gap-y-1.5 flex-wrap">
                                    {[...scoreEntries].sort((a, b) => b.totalScore - a.totalScore).map((entry) => (
                                        <div key={entry.id} className="flex items-center gap-1">
                                            <span
                                                className={`text-white text-xs font-medium truncate ${nameWidth} px-1.5 py-0.5 rounded`}
                                                style={{ backgroundColor: playerColors[entry.id] || '#888' }}
                                            >
                                                {entry.name}
                                            </span>
                                            <span className="text-charcoal font-bold text-xs">
                                                <CountUpNumber value={entry.totalScore} />
                                            </span>
                                        </div>
                                    ))}
                                </div>
                                {scoringHelp}
                            </div>
                        )}
                    </div>
                )}

                {/* Next button — shown when all revealed */}
                {allRevealed && (
                    <div className="mt-5 short:mt-3">
                        {iAmReady ? (
                            <div className="text-center">
                                <p className="text-charcoal/65 text-sm font-medium">
                                    Waiting for others... ({readyCount}/{connectedCount})
                                </p>
                            </div>
                        ) : (
                            <Button onClick={advanceRound}>
                                {getNextButtonText()}
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </PageLayout>
    );
}
