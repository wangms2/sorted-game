const MEDALS = ['\u{1F947}', '\u{1F948}', '\u{1F949}'];

// Equal scores share a place, so two players tied for first both get gold
export function medalFor(score, allScores) {
    const place = allScores.filter((s) => s > score).length;
    return MEDALS[place] || `${place + 1}.`;
}
