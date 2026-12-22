import useGameState from '../../hooks/useGameState.js';
import { playerColor } from '../../utils/playerColors.js';

// The question as guessers see it, with the player's name in their badge color:
// "Where would Maya most want to live?"
export default function NamedPrompt({ assignment, playerId }) {
    const { room } = useGameState();
    const [before, after] = (assignment?.named || '').split('{name}');
    if (after === undefined) return assignment?.prompt;

    const index = Math.max(0, (room?.playerOrder || []).indexOf(playerId));
    return (
        <>
            {before}
            <span style={{ color: playerColor(index) }}>{room?.players[playerId]?.name || 'this player'}</span>
            {after}
        </>
    );
}
