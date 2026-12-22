import { useState, useCallback, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Timer from '../ui/Timer.jsx';
import PageLayout from '../ui/PageLayout.jsx';
import CardText from '../ui/CardText.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import RankList from '../ui/RankList.jsx';
import NamedPrompt from '../ui/NamedPrompt.jsx';

export default function GuessingScreen() {
    const { room, myPlayer, submitGuess, syncGuess, players } = useGameState();
    const hotSeat = room?.hotSeat;
    const [pulsing, setPulsing] = useState(false);

    const [items, setItems] = useState(() => hotSeat?.cards?.map((c) => c.id) || []);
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
        syncGuess(newItems);
    };

    const handleLockIn = useCallback(() => {
        setPulsing(true);
        setTimeout(() => submitGuess(items), 200);
    }, [items, submitGuess]);

    if (!room || !myPlayer || !hotSeat) return null;

    const hasGuessed = myPlayer.hasGuessed;
    const isCoop = room.mode === 'coop';
    const targetPlayerId = hotSeat.targetPlayerId || hotSeat.playerId;
    const assignment = hotSeat.assignment;

    // After locking in, show waiting state
    if (hasGuessed) {
        const unguessed = players.filter(
            (p) => !p.hasGuessed && p.connected && (isCoop || p.id !== hotSeat.playerId)
        );
        return (
            <PageLayout>
                <Card className="w-full max-w-md text-center animate-fade-in">
                    <div className="text-4xl mb-3">&#x1F512;</div>
                    <h2 className="font-display text-2xl font-normal text-charcoal mb-5">Guess Locked In!</h2>

                    <div className="mb-6">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.guessingTimerSeconds} />
                    </div>

                    {unguessed.length > 0 && (
                        <div>
                            <h3 className="text-charcoal/65 text-sm uppercase tracking-wide mb-2 font-medium">
                                Still guessing ({unguessed.length})
                            </h3>
                            <div className="flex flex-wrap justify-center gap-2">
                                {unguessed.map((p) => (
                                    <span key={p.id} className="bg-surface text-charcoal/65 px-3 py-1 rounded-lg text-sm font-medium">
                                        {p.name}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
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
                    <h2 className="font-display text-xl font-normal text-charcoal leading-snug">
                        <NamedPrompt assignment={assignment} playerId={targetPlayerId} />
                    </h2>
                </div>

                {/* Scale labels */}
                <div className="flex justify-between text-xs text-charcoal/65 px-2 mb-2 font-medium">
                    <span>&#x2B06; Most</span>
                    <span>Drag to reorder</span>
                </div>

                {/* Sortable list */}
                <div className="bg-surface rounded-2xl p-3 mb-3">
                    <RankList items={items} renderText={(id) => <CardText card={cardMap[id]} forGuesser />} onReorder={handleReorder} />
                </div>

                <div className="flex justify-between text-xs text-charcoal/65 px-2 mb-2 font-medium">
                    <span>&#x2B07; Least</span>
                    <span></span>
                </div>

                {/* Lock In button */}
                <div className="sticky bottom-0 bg-page pt-2 pb-4 short:pt-1 short:pb-1.5">
                    <Button
                        onClick={handleLockIn}
                        className={pulsing ? 'animate-pulse-brand' : ''}
                    >
                        Lock In Guess
                    </Button>
                </div>
            </div>
        </PageLayout>
    );
}
