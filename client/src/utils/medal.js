const MEDALS = ['\u{1F947}', '\u{1F948}', '\u{1F949}'];

export const placeOf = (score, allScores) => 1 + allScores.filter((s) => s > score).length;

// Equal scores share a place, so two players tied for first both get gold
export function medalFor(score, allScores) {
    const place = placeOf(score, allScores);
    return MEDALS[place - 1] || `${place}.`;
}
