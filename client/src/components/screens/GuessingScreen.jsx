import { useState, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Timer from '../ui/Timer.jsx';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import LockInButton from '../ui/LockInButton.jsx';
import UnlockButton from '../ui/UnlockButton.jsx';
import RankList from '../ui/RankList.jsx';
import NamedPrompt from '../ui/NamedPrompt.jsx';
import { TEAMS } from '../../utils/teams.js';

export default function GuessingScreen() {
    const { room, myPlayer, submitGuess, syncGuess, players, guessPreview } = useGameState();
    const hotSeat = room?.hotSeat;
    const [hasMoved, setHasMoved] = useState(false);

    const [items, setItems] = useState(() => (myPlayer?.hasGuessed && myPlayer.currentGuess) || hotSeat?.cards?.map((c) => c.id) || []);
    const itemsRef = useRef(items);
    itemsRef.current = items;

    // Sync initial card order to server as draft guess
    useEffect(() => {
        if (items.length > 0 && room?.phase === 'guessing' && !myPlayer?.hasGuessed) {
            syncGuess(items);
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-submit current order if phase transitions away before lock-in
    const hasGuessedRef = useRef(myPlayer?.hasGuessed);
    hasGuessedRef.current = myPlayer?.hasGuessed;
    useEffect(() => {
        if (room?.phase !== 'guessing' && !hasGuessedRef.current) {
            submitGuess(itemsRef.current);
        }
    }, [room?.phase, submitGuess]);

    const cardMap = {};
    if (hotSeat?.cards) {
        for (const card of hotSeat.cards) {
            cardMap[card.id] = card;
        }
    }

    const handleReorder = (newItems) => {
        setItems(newItems);
        setHasMoved(true);
        syncGuess(newItems);
    };

    if (!room || !myPlayer || !hotSeat) return null;

    const hasGuessed = myPlayer.hasGuessed;
    const isCoop = room.mode === 'coop';
    const targetPlayerId = hotSeat.targetPlayerId || hotSeat.playerId;
    const assignment = hotSeat.assignment;

    // Their team is short of people this turn, so only the other one is guessing
    const sitsOut = !!room.teamGame && hotSeat.team !== myPlayer.team;
    const team = room.teamGame ? TEAMS[myPlayer.team] : null;
    const guesserCount = players.filter((p) => p.connected && p.team === myPlayer.team && p.id !== hotSeat.playerId).length;
    const teamOrder = team && guesserCount > 1 && guessPreview?.[`team_${myPlayer.team}`]?.guess;

    // After locking in, show waiting state
    if (hasGuessed) {
        const unguessed = players.filter(
            (p) => !p.hasGuessed && (p.connected || isCoop) && (isCoop || p.id !== hotSeat.playerId) && (!sitsOut || p.team === hotSeat.team)
        );
        return (
            <PageLayout>
                <Card className="w-full max-w-md text-center animate-fade-in">
                    {!sitsOut && <div className="text-4xl mb-3">&#x1F512;</div>}
                    <h2 className="font-display text-2xl font-normal text-charcoal mb-5">{sitsOut ? `${TEAMS[hotSeat.team].name} is guessing` : 'Guess Locked In!'}</h2>

                    <div className="mb-6">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.guessingTimerSeconds} />
                    </div>

                    {teamOrder && (
                        <div className="mb-6 short:mb-4">
                            <h3 className="font-display text-lg text-white rounded-t-xl py-0.5" style={{ backgroundColor: team.color }}>
                                {team.name}&apos;s order so far
                            </h3>
                            <ol className="bg-surface rounded-b-xl px-3 py-2 text-left text-charcoal font-medium">
                                {teamOrder.map((id, i) => (
                                    <li key={`${i}:${id}`} className="flex gap-2 py-0.5 animate-bump">
                                        <span className="text-brand-dark w-4 flex-shrink-0">{i + 1}</span>
                                        {cardMap[id]?.guessText || cardMap[id]?.text}
                                    </li>
                                ))}
                            </ol>
                        </div>
                    )}

                    {unguessed.length > 0 && (
                        <div>
                            <h3 className="text-charcoal/65 text-sm uppercase tracking-wide mb-2 font-medium">
                                Still guessing ({unguessed.length})
                            </h3>
                            <div className="flex flex-wrap justify-center gap-2">
                                {unguessed.map((p) => (
                                    <span key={p.id} className="bg-surface text-charcoal/65 px-3 py-1 rounded-lg text-sm font-medium">
                                        {p.name}{!p.connected && ' (offline)'}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    {myPlayer.currentGuess && <div className="mt-6 short:mt-4"><UnlockButton /></div>}
                </Card>
            </PageLayout>
        );
    }

    // Guessing UI
    return (
        <PageLayout className="items-start">
            <div className="w-full max-w-md animate-fade-in">
                {/* Header */}
                <div className="text-center mb-4 short:mb-2">
                    <div className="mb-3 short:mb-1.5">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.guessingTimerSeconds} />
                    </div>
                    {hotSeat.isDuel && <p className="font-display text-2xl text-brand-dark leading-tight">Sudden Death</p>}
                    <h2 className="font-display text-xl font-normal text-charcoal leading-snug">
                        <NamedPrompt assignment={assignment} playerId={targetPlayerId} />
                    </h2>
                    {team && (
                        <p className="text-charcoal/65 text-sm font-medium mt-1">
                            {guesserCount > 1
                                ? <>Talk it over with <span style={{ color: team.color }}>{team.name}</span>. Your guesses get averaged.</>
                                : <>You&apos;re guessing for <span style={{ color: team.color }}>{team.name}</span></>}
                        </p>
                    )}
                </div>

                {/* Scale labels */}
                <div className="flex justify-between text-xs text-charcoal/65 px-2 mb-2 font-medium">
                    <span>&#x2B06; Most</span>
                    <span>Drag to reorder</span>
                </div>

                {/* Sortable list */}
                <div className="bg-surface rounded-2xl p-3 mb-3">
                    <RankList items={items} renderText={(id) => cardMap[id]?.guessText || cardMap[id]?.text || id} onReorder={handleReorder} />
                </div>

                <div className="flex justify-between text-xs text-charcoal/65 px-2 mb-2 font-medium">
                    <span>&#x2B07; Least</span>
                    <span></span>
                </div>

                {/* Lock In button */}
                <div className="sticky bottom-0 bg-page pt-2 pb-4 short:pt-1 short:pb-1.5">
                    <LockInButton hasMoved={hasMoved} onLockIn={() => submitGuess(items)}>Lock In Guess</LockInButton>
                </div>
            </div>
        </PageLayout>
    );
}
