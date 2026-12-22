// Muted name tag colors, by player order. All readable with white text, and none
// are orange, so a guess badge is never mistaken for the orange rank badge.
const PLAYER_COLORS = [
    '#56699B', '#8F5377', '#3A766F', '#A04F4B', '#6B6F3C',
    '#6F5B9A', '#7F5C38', '#466B82', '#5C7A4A', '#5F5F66',
];

export function playerColor(index) {
    return PLAYER_COLORS[index % PLAYER_COLORS.length];
}
