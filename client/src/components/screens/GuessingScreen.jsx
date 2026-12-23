import { useState, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Timer from '../ui/Timer.jsx';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import LockInButton from '../ui/LockInButton.jsx';
import UnlockButton from '../ui/UnlockButton.jsx';
import RankList from '../ui/RankList.jsx';
import NamedPrompt from '../ui/NamedPrompt.jsx';
import TeamAverage from '../ui/TeamAverage.jsx';
import { TEAMS } from '../../utils/teams.js';

export default function GuessingScreen() {
    const { room, myPlayer, submitGuess, syncGuess, players, guessPreview } = useGameState();
    const hotSeat = room?.hotSeat;
    const dealt = hotSeat?.cards?.map((c) => c.id) || [];
    // Their own order so far, if the page reloaded
    const [items, setItems] = useState(() => (myPlayer?.hasGuessed && myPlayer.currentGuess) || myPlayer?.draftGuess || dealt);
    const [hasMoved, setHasMoved] = useState(() => items.join() !== dealt.join());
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
    const guesserCount = players.filter((p) => p.connected && !p.pendingMidGameChoice && p.team === myPlayer.team && p.id !== hotSeat.playerId).length;
    const teamPreview = team && !sitsOut && guessPreview?.[`team_${myPlayer.team}`];
    // Everyone on their team who has locked in
    const preview = teamPreview?.guesses && (guesserCount > 1 || Object.keys(teamPreview.guesses).length > 1) ? teamPreview : null;

    // They can see their teammates' guesses now, so changing theirs could steer the average
    const isFinal = team && players.some((p) => p.team === myPlayer.team && p.id !== myPlayer.id && p.id !== hotSeat.playerId && !p.pendingMidGameChoice);

    // After locking in, show waiting state
    if (hasGuessed) {
        const unguessed = players.filter(
            (p) => !p.hasGuessed && (p.connected || isCoop) && (isCoop || p.id !== hotSeat.playerId) && (!sitsOut || p.team === hotSeat.team)
        );
        return (
            <PageLayout>
                <Card className="w-full max-w-md text-center animate-fade-in">
                    {!sitsOut && <div className={`text-4xl mb-3 ${preview ? 'short:hidden' : ''}`}>&#x1F512;</div>}
                    <h2 className="font-display text-2xl font-normal text-charcoal mb-2 short:mb-1">{sitsOut ? `${TEAMS[hotSeat.team].name} is guessing` : 'Guess Locked In!'}</h2>
                    <p className="text-charcoal font-medium leading-snug mb-5 short:mb-3">
                        <NamedPrompt assignment={assignment} playerId={targetPlayerId} />
                    </p>

                    <div className="mb-6">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.guessingTimerSeconds} />
                    </div>

                    {preview && (
                        <div className="mb-6 short:mb-4">
                            <h3 className="font-display text-lg text-white rounded-t-xl py-0.5" style={{ backgroundColor: team.color }}>
                                {team.name}&apos;s order so far
                            </h3>
                            <TeamAverage order={preview.guess} guesses={preview.guesses} cards={cardMap} color={team.color} myId={myPlayer.id} />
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

                    {myPlayer.currentGuess && !isFinal && <div className="mt-6 short:mt-4"><UnlockButton /></div>}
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
