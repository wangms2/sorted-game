import useGameState from '../../hooks/useGameState.js';
import { playerColor } from '../../utils/playerColors.js';

// What a card says. On friend questions the card is a player, so their name is in their badge color.
// forGuesser: use the "their" wording instead of "your".
export default function CardText({ card, forGuesser = false }) {
    const { room } = useGameState();
    if (!card) return null;
    if (!card.isPlayer) return (forGuesser && card.guessText) || card.text;

    // Matched by name (unique in a room), because ids change when someone reconnects.
    // Someone who left has no color, so their name stays dark.
    const index = (room?.playerOrder || []).findIndex((id) => room.players[id]?.name === card.text);
    return <span className="font-bold" style={index >= 0 ? { color: playerColor(index) } : undefined}>{card.text}</span>;
}
