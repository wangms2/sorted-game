import { useState, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Timer from '../ui/Timer.jsx';
import PageLayout from '../ui/PageLayout.jsx';
import Button from '../ui/Button.jsx';
import LockInButton from '../ui/LockInButton.jsx';
import UnlockButton from '../ui/UnlockButton.jsx';
import RankList from '../ui/RankList.jsx';
import NamedPrompt from '../ui/NamedPrompt.jsx';
import GuessBadge from '../ui/GuessBadge.jsx';
import Confetti from '../ui/Confetti.jsx';
import { playerColor } from '../../utils/playerColors.js';

const CARDS = 5;

// "Maya", "Maya and Theo", "Maya, Theo and Sam"
function listNames(names) {
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
}

// The tied players and the person being guessed put the cards in order
function OrderCards({ cards, myOrder, forGuesser }) {
    const { submitRanking, syncRanking } = useGameState();
    const [items, setItems] = useState(() => myOrder || cards.map((c) => c.id));
    const [hasMoved, setHasMoved] = useState(false);
    const text = Object.fromEntries(cards.map((c) => [c.id, (forGuesser && c.guessText) || c.text]));

    // So the order on screen counts if time runs out
    const firstItems = useRef(items);
    useEffect(() => { syncRanking(firstItems.current); }, [syncRanking]);

    return (
        <>
            <div className="flex justify-between text-xs text-charcoal/65 px-2 mb-2 font-medium">
                <span>&#x2B06; Most</span>
                <span>Drag to reorder</span>
            </div>
            <div className="bg-surface rounded-2xl p-3 mb-3">
                <RankList items={items} renderText={(id) => text[id]} onReorder={(next) => { setItems(next); setHasMoved(true); syncRanking(next); }} />
            </div>
            <p className="text-xs text-charcoal/65 px-2 mb-2 font-medium">&#x2B07; Least</p>
            <div className="sticky bottom-0 bg-page pt-2 pb-4 short:pt-1 short:pb-1.5">
                <LockInButton hasMoved={hasMoved} onLockIn={() => submitRanking(items)}>{forGuesser ? 'Lock In Guess' : 'Lock In Ranking'}</LockInButton>
            </div>
        </>
    );
}

// Each finalist with the people backing them. Side by side for two, stacked for more.
function Sides({ canBack }) {
    const { room, myPlayer, backFinalist } = useGameState();
    const { finalists, stage, revealed } = room.suddenDeath;
    const color = (id) => playerColor(Math.max(0, room.playerOrder.indexOf(id)));
    const sideBySide = finalists.length === 2;

    return (
        <div className={`grid gap-3 short:gap-2 mb-4 short:mb-2.5 ${sideBySide ? 'grid-cols-2' : ''}`}>
            {finalists.map((finalist) => {
                const mine = finalist.backers.includes(myPlayer.id);
                const Tag = canBack ? 'button' : 'div';
                return (
                    <Tag
                        key={finalist.id}
                        onClick={canBack ? () => backFinalist(finalist.id) : undefined}
                        aria-pressed={canBack ? mine : undefined}
                        className={`min-w-0 bg-card border-3 border-charcoal rounded-2xl overflow-hidden text-center shadow-chunky ${sideBySide ? '' : 'flex items-stretch'}
                            ${canBack ? 'cursor-pointer active:translate-y-0.5 transition-transform' : ''}`}
                    >
                        <span
                            className={`flex items-center justify-center gap-2 min-w-0 text-white font-display text-lg px-3 py-1 border-charcoal
                                ${sideBySide ? 'border-b-3' : 'w-2/5 flex-shrink-0 border-r-3'}`}
                            style={{ backgroundColor: color(finalist.id) }}
                        >
                            <span className="truncate">{room.players[finalist.id]?.name}</span>
                            {stage === 'reveal' && <span key={`${revealed}:${finalist.points}`} className="animate-roll">{finalist.points}</span>}
                        </span>
                        <span className={`flex flex-wrap justify-center gap-1.5 p-2 ${sideBySide ? `content-start ${revealed ? 'min-h-10' : 'min-h-20'}` : 'flex-1 min-w-0 content-center min-h-11'}`}>
                            {finalist.backers.map((id) => (
                                <span
                                    key={id}
                                    className="max-w-full truncate text-xs font-medium text-white px-2 py-1 rounded-lg animate-bump"
                                    style={{ backgroundColor: color(id) }}
                                >
                                    {id === myPlayer.id ? 'You' : room.players[id]?.name}
                                </span>
                            ))}
                        </span>
                        {stage === 'playing' && (
                            <span className={`text-xs text-charcoal/65 font-medium ${sideBySide ? 'block pb-2' : 'self-center flex-shrink-0 w-20 pr-2'}`}>
                                {finalist.locked ? 'Locked in ✓' : 'Still deciding'}
                            </span>
                        )}
                    </Tag>
                );
            })}
        </div>
    );
}

export default function SuddenDeathScreen() {
    const { room, myPlayer, players, isHost, revealNext, advanceRound } = useGameState();
    const duel = room?.suddenDeath;
    if (!duel || !myPlayer) return null;

    const name = (id) => room.players[id]?.name || 'someone';
    const color = (id) => playerColor(Math.max(0, room.playerOrder.indexOf(id)));
    const { finalists, subjectId, isGroup, revealed, winnerId } = duel;
    const isFinalist = finalists.some((f) => f.id === myPlayer.id);
    const isSubject = subjectId === myPlayer.id;
    const isDone = revealed >= CARDS;
    const isReveal = duel.stage === 'reveal';
    const canReveal = isReveal && !isDone && duel.revealerId === myPlayer.id;
    const canBack = !duel.isRanking && revealed === 0;
    const forGuesser = !isSubject && !isGroup;
    const cards = Object.fromEntries(duel.cards.map((c) => [c.id, c]));
    const versus = finalists.length === 2 ? finalists.map((f) => name(f.id)).join(' vs. ') : `${finalists.length} players tied for 1st`;

    const header = (
        <div className={`text-center mb-4 short:mb-2.5 ${isHost ? 'max-sm:px-10' : ''}`}>
            {!isReveal && (
                <div className="mb-3 short:mb-1.5">
                    <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.rankingTimerSeconds} />
                </div>
            )}
            <p className="font-display text-2xl text-brand-dark leading-tight">Sudden Death</p>
            {!isReveal && <p className="text-charcoal/65 text-sm font-medium mb-2 short:mb-1">{versus}</p>}
            <h2 className="font-display text-xl font-normal text-charcoal leading-snug">
                {forGuesser ? <NamedPrompt assignment={duel.assignment} playerId={subjectId} /> : duel.assignment.prompt}
            </h2>
        </div>
    );

    if (duel.isRanking && !duel.isLocked && !isReveal) {
        return (
            <PageLayout className="items-start">
                <div className="w-full max-w-md animate-fade-in">
                    {header}
                    <p className="text-center text-charcoal/65 text-xs -mt-2 mb-2">
                        {isGroup && 'Closest to the group\u2019s average order wins the game'}
                        {isSubject && `${listNames(finalists.map((f) => name(f.id)))} will try to guess your order`}
                        {!isGroup && isFinalist && 'Closest guess wins the game'}
                    </p>
                    <OrderCards cards={duel.cards} myOrder={duel.myOrder} forGuesser={forGuesser} />
                </div>
            </PageLayout>
        );
    }

    if (!isReveal) {
        return (
            <PageLayout>
                <div className="w-full max-w-md animate-fade-in">
                    {header}
                    {canBack && <p className="font-display text-lg text-charcoal text-center mb-2">Who will win?</p>}
                    <Sides canBack={canBack} />
                    <p className="text-center text-charcoal/65 text-sm font-medium">
                        {canBack ? 'Tap a side. You can switch until the reveal.' : 'You\u2019re locked in. Waiting for the others.'}
                    </p>
                    {duel.isLocked && <div className="mt-4 short:mt-3"><UnlockButton /></div>}
                </div>
            </PageLayout>
        );
    }

    const backers = finalists.find((f) => f.id === winnerId)?.backers || [];
    const connected = players.filter((p) => p.connected).length;
    return (
        <PageLayout>
            <div className="w-full max-w-md animate-fade-in">
                {header}
                <Sides canBack={canBack} />

                <div className="space-y-3 short:space-y-2 mb-3">
                    {Array.from({ length: CARDS }, (_, spot) => {
                        const cardId = duel.revealedCards[spot];
                        const isNext = canReveal && spot === CARDS - 1 - revealed;
                        const card = cards[cardId];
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
                                    {cardId ? (forGuesser && card?.guessText) || card?.text : '???'}
                                </span>
                                {cardId && (
                                    <span className="flex flex-wrap justify-end gap-1.5 max-w-[45%]">
                                        {finalists.map((f) => (
                                            <GuessBadge key={f.id} position={f.spots[cardId]} actual={spot + 1} color={color(f.id)} />
                                        ))}
                                    </span>
                                )}
                            </div>
                        );
                    })}
                </div>

                {!isDone && (
                    <p className="text-center text-charcoal/65 font-medium">
                        {canReveal ? `Tap number ${CARDS - revealed} to reveal it` : `Waiting for ${name(duel.revealerId)} to reveal...`}
                    </p>
                )}

                {isDone && (
                    <>
                        {(winnerId === myPlayer.id || backers.includes(myPlayer.id)) && <Confetti />}
                        <div className="text-center mb-4 short:mb-2.5 animate-slide-up">
                            <p className="font-display text-2xl leading-tight text-brand-dark">
                                {winnerId === myPlayer.id ? 'You win!' : `${name(winnerId)} wins!`}
                            </p>
                            {duel.decidedBy !== 'points' && (
                                <p className="text-charcoal/65 text-sm font-medium">
                                    {duel.decidedBy === 'exact' ? `Tied again, but ${winnerId === myPlayer.id ? 'you' : name(winnerId)} had more exact spots` : `Tied again, but ${winnerId === myPlayer.id ? 'you' : name(winnerId)} locked in first`}
                                </p>
                            )}
                            {backers.length > 0 && (
                                <p className="text-charcoal/65 text-sm font-medium">
                                    {listNames([
                                        ...(backers.includes(myPlayer.id) ? ['You'] : []),
                                        ...backers.filter((id) => id !== myPlayer.id).map(name),
                                    ])} called it
                                </p>
                            )}
                        </div>
                        {duel.isReady ? (
                            <p className="text-center text-charcoal/65 text-sm font-medium">
                                Waiting for others... ({duel.readyCount}/{connected})
                            </p>
                        ) : (
                            <Button onClick={advanceRound}>See Final Results</Button>
                        )}
                    </>
                )}
            </div>
        </PageLayout>
    );
}
