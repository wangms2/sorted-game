import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import CountUpNumber from '../ui/CountUpNumber.jsx';
import Leaderboard from '../ui/Leaderboard.jsx';
import PointsGained from '../ui/PointsGained.jsx';
import { TEAMS } from '../../utils/teams.js';

// Each team's total, with what it gained this round
function TeamTotals({ scores, scoresBefore }) {
    return (
        <Card className="mb-5 short:mb-4 space-y-3">
            {TEAMS.map((team, i) => (
                <div key={team.name} className="flex items-center gap-2 rounded-xl text-white font-display text-2xl px-4 py-2" style={{ backgroundColor: team.color }}>
                    <span className="flex-1">{team.name}</span>
                    <PointsGained points={scoresBefore[i] && scores[i] - scoresBefore[i]} className="text-white" />
                    <CountUpNumber from={scoresBefore[i]} value={scores[i]} />
                </div>
            ))}
        </Card>
    );
}

// Between rounds: how everyone is doing, until the host starts the next round
export default function ScoresScreen() {
    const { room, isHost, players, startRound } = useGameState();
    const { currentRoundNumber: round, totalRounds } = room;

    return (
        <PageLayout>
            <div className="w-full max-w-md animate-fade-in">
                <div className="text-center mb-5 short:mb-3">
                    <h2 className="font-display text-3xl font-normal text-charcoal">Round {round} Complete</h2>
                    <p className="text-charcoal/65 font-medium mt-1">
                        {totalRounds - round === 1 ? 'One round to go' : `${totalRounds - round} rounds to go`}
                    </p>
                </div>

                {room.mode === 'coop' ? (
                    <Card className="mb-5 short:mb-4 text-center">
                        <p className="text-charcoal/65 font-medium">Connection Score</p>
                        <p className="font-display text-4xl text-brand-dark">
                            <CountUpNumber value={players.reduce((sum, p) => sum + p.score, 0)} />
                        </p>
                    </Card>
                ) : room.teamGame ? (
                    <TeamTotals {...room.teamGame} />
                ) : (
                    <Leaderboard players={players} showMoves={round > 1} className="mb-5 short:mb-4" />
                )}

                {isHost ? (
                    <Button onClick={() => startRound(round + 1)}>Start Round {round + 1}</Button>
                ) : (
                    <p className="text-center text-charcoal/65 font-medium">
                        Waiting for {room.players[room.hostId]?.name || 'the host'} to start Round {round + 1}
                    </p>
                )}
            </div>
        </PageLayout>
    );
}
