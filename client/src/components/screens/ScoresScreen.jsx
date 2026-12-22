import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import CountUpNumber from '../ui/CountUpNumber.jsx';
import Leaderboard from '../ui/Leaderboard.jsx';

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
