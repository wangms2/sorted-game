import useGameState from '../../hooks/useGameState.js';
import { nameColor } from '../../utils/teams.js';

// The question as guessers see it, with the player's name in their badge color (their team's in a team game):
// "Where would Maya most want to live?"
export default function NamedPrompt({ assignment, playerId }) {
    const { room } = useGameState();
    const [before, after] = (assignment?.named || '').split('{name}');
    if (after === undefined) return assignment?.prompt;

    return (
        <>
            {before}
            <span style={{ color: nameColor(room, playerId) }}>{room?.players[playerId]?.name || 'this player'}</span>
            {after}
        </>
    );
}
