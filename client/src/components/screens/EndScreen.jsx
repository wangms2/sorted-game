import { useMemo, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import Confetti from '../ui/Confetti.jsx';
import CountUpNumber from '../ui/CountUpNumber.jsx';
import Leaderboard from '../ui/Leaderboard.jsx';
import ShareButton from '../ui/ShareButton.jsx';
import { shareDetails } from '../../utils/shareImage.js';
import { TEAMS, winningTeam } from '../../utils/teams.js';
import { pickAwards } from '../../utils/awards.js';

const SETTLE_MS = 1000; // a tap this soon was meant for the button on the last screen

export default function EndScreen({ onFeedback }) {
    const { room, players, isHost, playAgain, leaveRoom } = useGameState();
    const openedAt = useRef(0);
    useEffect(() => { openedAt.current = Date.now(); }, []);
    const ignoreEarlyTaps = (e) => { if (Date.now() - openedAt.current < SETTLE_MS) e.stopPropagation(); };

    if (!room) return null;

    const isCoop = room.mode === 'coop';
    // Whoever won Sudden Death counts as half a point ahead, for the order only
    const rankScore = (p) => p.score + (p.id === room.tiebreakWinnerId ? 0.5 : 0);
    const leaderboard = [...players].sort((a, b) => rankScore(b) - rankScore(a));
    const winner = leaderboard[0];
    const isTie = leaderboard.length > 1 && rankScore(leaderboard[0]) === rankScore(leaderboard[1]);
    const wonTiebreak = winner?.id === room.tiebreakWinnerId;

    // Coop: calculate connection percentage
    // Each player guesses the other's 5 cards: max 5×2 = 10 points per turn
    // Two turns per round (each guesses the other) = 20 max per round
    const maxPerRound = 20;
    const totalRounds = room.totalRounds || 1;
    const maxScore = maxPerRound * totalRounds;
    const combinedScore = players.reduce((sum, p) => sum + p.score, 0);
    const connectionPct = Math.min(100, Math.round((combinedScore / maxScore) * 100));

    function getConnectionLabel(pct) {
        if (pct >= 90) return { emoji: '💕', label: 'Soulmates' };
        if (pct >= 70) return { emoji: '🤝', label: 'Best Friends' };
        if (pct >= 50) return { emoji: '😊', label: 'Getting There' };
        if (pct >= 25) return { emoji: '🌱', label: 'Room to Grow' };
        return { emoji: '🔮', label: 'Full of Surprises' };
    }

    const connection = getConnectionLabel(connectionPct);
    const coopStats = room.coopStats || { exact: 0, offByOne: 0, missed: 0 };
    const totalCards = coopStats.exact + coopStats.offByOne + coopStats.missed;

    // Team games: the winning team first
    const { teamGame } = room;
    const topTeam = teamGame ? winningTeam(teamGame) : null;
    const teamInDuel = teamGame?.winner != null;
    const teamRows = teamGame && [0, 1].map((i) => ({
        ...TEAMS[i],
        id: i,
        score: teamGame.scores[i],
        members: players.filter((p) => p.team === i && !p.pendingMidGameChoice).map((p) => p.name),
    })).sort((a, b) => (b.id === topTeam) - (a.id === topTeam));
    const teamRank = (row) => row.score + (row.id === teamGame.winner ? 0.5 : 0);

    const awards = useMemo(
        () => (isCoop ? [] : pickAwards(room.gameHistory, room.players, {
            tiebreakWinnerId: room.tiebreakWinnerId, isTeamGame: !!teamGame, winningTeam: topTeam,
        })),
        [isCoop, room.gameHistory, room.players, room.tiebreakWinnerId, teamGame, topTeam]
    );

    const headline = isCoop ? `${connection.label}: ${connectionPct}% connection`
        : teamGame ? (topTeam === null ? 'It\u2019s a tie!' : `${TEAMS[topTeam].name} wins${teamInDuel ? ' in Sudden Death' : ''}`)
        : isTie ? 'It\u2019s a tie!'
        : `${winner?.name} wins${wonTiebreak ? ' in Sudden Death' : ''}`;

    return (
        <PageLayout>
            {(!isCoop || connectionPct >= 70) && <Confetti />}
            <div className="w-full max-w-md animate-fade-in">
                {isCoop ? (
                    <>
                        {/* Coop result */}
                        <div className="text-center mb-6 short:mb-3">
                            <div className="text-6xl mb-3 short:text-5xl short:mb-1">{connection.emoji}</div>
                            <h2 className="font-display text-3xl font-normal text-charcoal mb-2 short:mb-0.5">{connection.label}</h2>
                            <p className="text-charcoal/65 text-lg font-medium">
                                Connection Score: <span className="font-display text-brand-dark font-normal">{combinedScore}</span>
                            </p>
                            <p className="text-charcoal/65 text-sm mt-1">{connectionPct}% connection</p>
                        </div>

                        <Card className="mb-6 short:mb-4">
                            <h3 className="text-charcoal/65 text-sm uppercase tracking-wide mb-3 short:mb-1.5 text-center font-medium">
                                Breakdown
                            </h3>
                            {totalCards > 0 && (
                                <div className="flex justify-center gap-6 mb-4">
                                    <div className="text-center">
                                        <span className="text-brand-dark font-bold text-2xl">
                                            <CountUpNumber value={coopStats.exact} />
                                        </span>
                                        <p className="text-charcoal/65 text-xs font-medium">Exact (+2)</p>
                                    </div>
                                    <div className="text-center">
                                        <span className="text-brand-dark/60 font-bold text-2xl">
                                            <CountUpNumber value={coopStats.offByOne} />
                                        </span>
                                        <p className="text-charcoal/65 text-xs font-medium">Off by 1 (+1)</p>
                                    </div>
                                    <div className="text-center">
                                        <span className="text-charcoal/65 font-bold text-2xl">
                                            <CountUpNumber value={coopStats.missed} />
                                        </span>
                                        <p className="text-charcoal/65 text-xs font-medium">Missed (+0)</p>
                                    </div>
                                </div>
                            )}
                            <div className="space-y-3 short:space-y-1">
                                {players.map((player) => (
                                    <div key={player.id} className="flex items-center gap-3 px-3 py-2">
                                        <span className="text-charcoal flex-1 font-medium">{player.name}</span>
                                        <span className="text-brand-dark font-bold text-lg">
                                            <CountUpNumber value={player.score} />
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    </>
                ) : (
                    <>
                        {/* Competitive result */}
                        <div className="text-center mb-6 short:mb-3">
                            <div className="text-6xl mb-3 short:text-5xl short:mb-1">&#x1F3C6;</div>
                            <h2 className="font-display text-3xl font-normal text-charcoal mb-2 short:mb-0.5">Game Over!</h2>
                            {teamGame && topTeam !== null ? (
                                <p className="text-charcoal/65 text-lg font-medium">
                                    <span className="font-display font-normal" style={{ color: TEAMS[topTeam].color }}>{TEAMS[topTeam].name}</span> {teamInDuel ? 'wins in Sudden Death!' : `wins with ${teamGame.scores[topTeam]} points!`}
                                </p>
                            ) : teamGame || isTie ? (
                                <p className="text-charcoal/65 text-lg font-medium">It&apos;s a tie!</p>
                            ) : (
                                <p className="text-charcoal/65 text-lg font-medium">
                                    <span className="font-display text-brand-dark font-normal">{winner?.name}</span> {wonTiebreak ? 'wins in Sudden Death!' : `wins with ${winner?.score} points!`}
                                </p>
                            )}
                        </div>

                        {teamGame ? (
                            <div className="space-y-3 mb-6 short:mb-4">
                                {teamRows.map((row) => (
                                    <div key={row.name} className="bg-card border-3 border-charcoal rounded-2xl overflow-hidden shadow-chunky">
                                        <div className="flex items-center justify-between px-4 py-1 text-white font-display text-xl" style={{ backgroundColor: row.color }}>
                                            {row.name}
                                            <CountUpNumber value={row.score} />
                                        </div>
                                        <p className="px-4 py-2 text-charcoal font-medium text-sm">{row.members.join(', ')}</p>
                                    </div>
                                ))}
                            </div>
                        ) : (
                        <Leaderboard players={leaderboard} rankScore={rankScore} className="mb-6 short:mb-4" />
                        )}

                        {awards.length > 0 && (
                            <section className="mb-6 short:mb-4">
                                <h3 className="font-display text-xl text-charcoal font-normal mb-3 short:mb-2 text-center">
                                    Awards Night
                                </h3>
                                <ul className="grid grid-cols-2 gap-3 short:gap-2">
                                    {awards.map((award) => (
                                        <li
                                            key={award.label}
                                            className="flex flex-col min-w-0 overflow-hidden bg-card border-3 border-charcoal rounded-xl shadow-chunky text-center last:odd:col-span-2"
                                        >
                                            <p
                                                className="font-display text-sm text-white px-2 py-1 short:py-0.5 border-b-3 border-charcoal"
                                                style={{ backgroundColor: award.color }}
                                            >
                                                {award.label}
                                            </p>
                                            <div className="flex-1 flex flex-col justify-center px-2 py-2 short:py-1.5">
                                                <p className="font-bold text-charcoal leading-tight break-words">{award.winner}</p>
                                                <p className="text-xs text-charcoal/70 leading-snug mt-0.5 break-words text-balance">{award.reason}</p>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}
                    </>
                )}

                {/* Action buttons */}
                <div onClickCapture={ignoreEarlyTaps}>
                    <div className="space-y-3 short:space-y-1">
                        {!isHost && (
                            <p className="text-center text-charcoal/65 font-medium">
                                {room.players[room.hostId]?.name || 'The host'} can start the next game
                            </p>
                        )}
                        <div className={`grid gap-3 ${isHost ? 'grid-cols-2' : ''}`}>
                            {isHost && (
                                <Button onClick={playAgain}>Play Again</Button>
                            )}
                            <ShareButton details={shareDetails({ headline, leaderboard: teamRows || leaderboard, rankScore: teamGame ? teamRank : rankScore, awards, showPlaces: !isCoop })} />
                        </div>
                        <Button variant="ghost" onClick={leaveRoom}>
                            Leave Room
                        </Button>
                    </div>
                    <button onClick={onFeedback} className="block mx-auto mt-1 px-3 py-2 text-sm font-medium text-brand-dark underline cursor-pointer">
                        How was your game?
                    </button>
                </div>
            </div>
        </PageLayout>
    );
}
