import useGameState from '../../hooks/useGameState.js';
import Timer from '../ui/Timer.jsx';
import PageLayout from '../ui/PageLayout.jsx';
import GuessBadge from '../ui/GuessBadge.jsx';
import { TEAMS } from '../../utils/teams.js';
import { playerColor } from '../../utils/playerColors.js';

export default function HotSeatWaitingScreen() {
    const { room, myPlayer, players, guessPreview } = useGameState();
    const hotSeat = room?.hotSeat;

    if (!room || !myPlayer || !hotSeat) return null;

    const myId = myPlayer.id;

    // Build card lookup from myPlayer's cards
    const cardMap = {};
    if (myPlayer.cards) {
        for (const card of myPlayer.cards) {
            cardMap[card.id] = card;
        }
    }

    // Cards in the spotlight player's ranked order
    const rankedCardIds = myPlayer.ranking || myPlayer.cards?.map((c) => c.id) || [];

    // Guessers: all connected non-hot-seat players, in playerOrder
    const people = (room.playerOrder || [])
        .map((id) => room.players[id])
        .filter((p) => p && p.id !== myId && p.connected && !p.pendingMidGameChoice);

    // In a team game, the player's own team is one guesser: its average order so far
    const team = room.teamGame ? TEAMS[myPlayer.team] : null;
    const teammates = people.filter((p) => p.team === myPlayer.team);
    const locked = teammates.filter((p) => p.hasGuessed).length;
    const guessers = !team ? people : [{
        id: `team_${myPlayer.team}`, name: `${team.name} ${locked}/${teammates.length} locked in`, hasGuessed: locked === teammates.length,
    }];

    // Assign colors by playerOrder index (consistent across screens)
    const guesserColors = {};
    (room.playerOrder || []).forEach((id, i) => {
        guesserColors[id] = playerColor(i);
    });
    if (team) guesserColors[guessers[0].id] = team.color;

    const totalGuessers = guessers.length;
    const useTwoRowLayout = totalGuessers >= 5;

    return (
        <PageLayout className="items-start">
            <div className="w-full max-w-md animate-fade-in">
                {/* Header */}
                <div className="text-center mb-4 short:mb-2">
                    <div className="mb-3 short:mb-1.5">
                        <Timer timerEndAt={room.timerEndAt} totalSeconds={room.settings?.guessingTimerSeconds} />
                    </div>
                    <h2 className="font-display text-2xl font-normal text-charcoal mb-1">{hotSeat.isDuel ? 'Sudden Death' : 'You\u2019re in the Spotlight!'}</h2>
                    <p className="text-charcoal/65 font-medium">{myPlayer.assignment?.prompt}</p>
                </div>

                {/* Player legend */}
                <div className="flex flex-wrap justify-center gap-1.5 mb-4 short:mb-2.5">
                    {guessers.map((g) => (
                        <span
                            // A new key replays the pulse each time this person moves a card
                            key={`${g.id}:${guessPreview?.[g.id]?.guess.join()}`}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium text-white animate-bump"
                            style={{ backgroundColor: guesserColors[g.id] }}
                        >
                            <span className={totalGuessers >= 7 ? 'max-w-20 truncate' : ''}>{g.name}</span>
                            {g.hasGuessed && <span>&#x2713;</span>}
                        </span>
                    ))}
                </div>

                {/* Ranked cards with guess badges */}
                <div className="bg-surface rounded-2xl p-3 mb-3">
                    <div className="space-y-3 short:space-y-2.5">
                        {rankedCardIds.map((cardId, index) => {
                            const card = cardMap[cardId];
                            const badges = guessers.map((g) => {
                                const draft = guessPreview?.[g.id];
                                // Hold the space, so card text doesn't re-wrap when guesses arrive
                                if (!draft) return <span key={g.id} className="w-6 h-6 shrink-0" />;
                                const guessPos = draft.guess.indexOf(cardId);
                                if (guessPos === -1) return null;
                                return (
                                    <GuessBadge
                                        key={g.id}
                                        position={guessPos + 1}
                                        actual={index + 1}
                                        color={guesserColors[g.id]}
                                        locked={draft.locked}
                                    />
                                );
                            });
                            return (
                                <div
                                    key={cardId}
                                    className="bg-card border-3 border-charcoal rounded-2xl shadow-chunky"
                                >
                                    <div className={`flex items-center gap-3 px-4 py-2.5 ${useTwoRowLayout ? 'short:pt-1.5' : ''}`}>
                                        {/* Rank badge */}
                                        <span className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full bg-brand text-charcoal font-display text-lg">
                                            {index + 1}
                                        </span>
                                        {/* Card text */}
                                        <span className="text-charcoal font-medium text-base flex-1 min-w-0">
                                            {card?.text || cardId}
                                        </span>
                                        {/* Inline badges for ≤4 guessers */}
                                        {!useTwoRowLayout && (
                                            <div className="flex flex-wrap gap-1 shrink-0">
                                                {badges}
                                            </div>
                                        )}
                                    </div>
                                    {/* Below-text badges for 5+ guessers */}
                                    {useTwoRowLayout && (
                                        <div className={`flex flex-wrap px-4 pb-2.5 -mt-1 short:pb-1.5 short:-mt-2.5 ml-11
                                            ${totalGuessers >= 8 ? 'gap-1 max-[389px]:ml-0' : 'gap-1.5'}`}>
                                            {badges}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                <p className="text-center text-charcoal/65 text-xs">
                    {room.teamGame ? 'Numbers show where your team puts that card. No hints!' : 'Numbers show where each person put that card'}
                </p>
            </div>
        </PageLayout>
    );
}
