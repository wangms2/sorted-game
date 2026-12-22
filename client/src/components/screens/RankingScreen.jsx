import { useState, useCallback, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Timer from '../ui/Timer.jsx';
import PageLayout from '../ui/PageLayout.jsx';
import CardText from '../ui/CardText.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import RankList from '../ui/RankList.jsx';

export default function RankingScreen() {
    const { room, myPlayer, submitRanking, syncRanking, players } = useGameState();
    const [items, setItems] = useState(() => myPlayer?.cards?.map((c) => c.id) || []);
    const isTeamTurn = room?.phase === 'guessing' && !!room.teamGame; // new cards, ranked while their team guesses
    const isRankingTime = room?.phase === 'ranking' || isTeamTurn;
    const [pulsing, setPulsing] = useState(false);
    const itemsRef = useRef(items);
    itemsRef.current = items;

    // Sync initial card order to server as draft ranking
    useEffect(() => {
        if (items.length > 0 && isRankingTime && !myPlayer?.hasRanked) {
            syncRanking(items);
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-submit current order if phase transitions away before lock-in
    const hasRankedRef = useRef(myPlayer?.hasRanked);
    hasRankedRef.current = myPlayer?.hasRanked;
    useEffect(() => {
        if (!isRankingTime && !hasRankedRef.current) {
            submitRanking(itemsRef.current);
        }
    }, [isRankingTime, submitRanking]);

    const cardMap = {};
    if (myPlayer?.cards) {
        for (const card of myPlayer.cards) {
            cardMap[card.id] = card;
        }
    }

    const handleReorder = (newItems) => {
        setItems(newItems);
        syncRanking(newItems);
    };

    const handleLockIn = useCallback(() => {
        setPulsing(true);
        setTimeout(() => submitRanking(items), 200);
    }, [items, submitRanking]);

    if (!room || !myPlayer) return null;

    const { assignment } = myPlayer;
    const hasRanked = myPlayer.hasRanked;

    // After locking in, show waiting state
    if (hasRanked) {
        const unranked = players.filter((p) => !p.hasRanked && p.connected);
        return (
            <PageLayout>
                <Card className="w-full max-w-md text-center animate-fade-in">
                    <div className="text-4xl mb-3">&#x1F512;</div>
                    <h2 className="font-display text-2xl font-normal text-charcoal mb-5">Locked In!</h2>

                    <div className="mb-6">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.rankingTimerSeconds} />
                    </div>

                    {unranked.length > 0 && (
                        <div>
                            <h3 className="text-charcoal/65 text-sm uppercase tracking-wide mb-2 font-medium">
                                Still ranking ({unranked.length})
                            </h3>
                            <div className="flex flex-wrap justify-center gap-2">
                                {unranked.map((p) => (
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

    // Ranking UI
    return (
        <PageLayout className="items-start">
            <div className="w-full max-w-md animate-fade-in">
                {/* Header */}
                <div className="text-center mb-4 short:mb-2">
                    <div className="mb-3 short:mb-1.5">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.rankingTimerSeconds} />
                    </div>
                    {assignment?.isBonus && <p className="font-display text-brand-dark mb-1 short:mb-0.5">Bonus Round</p>}
                    {isTeamTurn && <p className="font-display text-2xl text-brand-dark leading-tight">{room.hotSeat?.isDuel ? 'Sudden Death' : 'You\u2019re in the Spotlight!'}</p>}
                    <h2 className="font-display text-xl font-normal text-charcoal leading-snug">{assignment?.prompt}</h2>
                    <p className="text-charcoal/65 text-xs mt-2 short:mt-1">
                        {assignment?.isBonus ? 'Match the group\u2019s average order to score' : `${room.usesTeams ? 'Your team' : 'Others'} will try to guess your order`}
                    </p>
                </div>

                {/* Scale labels */}
                <div className="flex justify-between text-xs text-charcoal/65 px-2 mb-2 font-medium">
                    <span>&#x2B06; Most</span>
                    <span>Drag to reorder</span>
                </div>

                {/* Sortable list */}
                <div className="bg-surface rounded-2xl p-3 mb-3">
                    <RankList items={items} renderText={(id) => <CardText card={cardMap[id]} />} onReorder={handleReorder} tilt />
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
                        Lock In Ranking
                    </Button>
                </div>
            </div>
        </PageLayout>
    );
}
