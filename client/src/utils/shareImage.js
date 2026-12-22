// Draws the end-of-game image people share. Everything is laid out at 1080 pixels wide;
// the height follows the content.
import { placeOf } from './medal.js';

const WIDTH = 1080;
const SIDE = 72;
const GAP = 26;
const LINE = 7;
const DROP = 9; // the dark edge under each card
const INK = '#1C1C1E';
const BROWN = '#8F4E12';
const ORANGE = '#F2A65A';
const TOP_PLAYERS = 3;
const TOP_AWARDS = 3;

const title = (size) => `400 ${size}px Jua, Outfit, sans-serif`;
const body = (size, weight = 600) => `${weight} ${size}px Outfit, sans-serif`;

function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    const letters = [...text];
    while (letters.length && ctx.measureText(`${letters.join('')}...`).width > maxWidth) letters.pop();
    return `${letters.join('').trimEnd()}...`;
}

// Fewest lines that fit, with the lines kept close to the same length
function wrapText(ctx, text, maxWidth) {
    const wrapAt = (width) => text.split(' ').reduce((lines, word) => {
        const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
        if (lines.length && ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
        else lines.push(word);
        return lines;
    }, []);
    const lines = wrapAt(maxWidth);
    let width = maxWidth;
    while (width > 100 && wrapAt(width - 10).length === lines.length
        && wrapAt(width - 10).every((l) => ctx.measureText(l).width <= maxWidth)) width -= 10;
    return wrapAt(width).map((line) => fitText(ctx, line, maxWidth));
}

function drawBox(ctx, x, y, width, height, radius, fill) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(x, y + DROP, width, height, radius);
    ctx.roundRect(x, y, width, height, radius);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x + LINE, y + LINE, width - LINE * 2, height - LINE * 2, radius - LINE);
    ctx.fill();
}

function drawText(ctx, text, x, y, font, color, align = 'center') {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
}

// Each block has a height and draws itself at a given y
function playerRow({ place, name, score, isWinner }) {
    const height = 100;
    return {
        height: height + DROP + 20,
        draw(ctx, y) {
            const middle = y + height / 2;
            drawBox(ctx, SIDE, y, WIDTH - SIDE * 2, height, 32, isWinner ? '#FFE8CC' : '#FFFFFF');
            if (place) {
                ctx.fillStyle = ORANGE;
                ctx.beginPath();
                ctx.arc(SIDE + 77, middle, 36, 0, Math.PI * 2);
                ctx.fill();
                drawText(ctx, place, SIDE + 77, middle + 2, title(44), INK);
            }
            ctx.font = body(46);
            drawText(ctx, fitText(ctx, name, 640), SIDE + (place ? 141 : 44), middle + 2, body(46), INK, 'left');
            drawText(ctx, score, WIDTH - SIDE - 41, middle + 2, body(46), BROWN, 'right');
        },
    };
}

function awardCard(ctx, award, width) {
    const inner = width - 60;
    ctx.font = body(42);
    const winner = wrapText(ctx, award.winner, inner);
    ctx.font = body(31, 400);
    const reason = wrapText(ctx, award.reason, inner);
    const header = 72;
    const text = winner.length * 50 + 6 + reason.length * 40;
    return {
        height: header + text + 44,
        draw(x, y, height) {
            drawBox(ctx, x, y, width, height, 28, '#FFFFFF');
            ctx.fillStyle = award.color;
            ctx.beginPath();
            ctx.roundRect(x + LINE, y + LINE, width - LINE * 2, header - LINE, [21, 21, 0, 0]);
            ctx.fill();
            ctx.fillStyle = INK;
            ctx.fillRect(x, y + header, width, LINE);
            const center = x + width / 2;
            drawText(ctx, award.label, center, y + 41, title(36), '#FFFFFF');
            let lineY = y + header + LINE + (height - header - LINE * 2 - text) / 2 + 25;
            for (const line of winner) { drawText(ctx, line, center, lineY, body(42), INK); lineY += 50; }
            lineY += 1;
            for (const line of reason) { drawText(ctx, line, center, lineY, body(31, 400), '#555555'); lineY += 40; }
        },
    };
}

function heading(text, size, color, height) {
    return {
        height,
        draw(ctx, y) {
            ctx.font = title(size);
            drawText(ctx, fitText(ctx, text, WIDTH - SIDE * 2), WIDTH / 2, y + height / 2, title(size), color);
        },
    };
}

// Two awards side by side, and an odd one out across the full width
function awardRows(ctx, awards) {
    const rows = [];
    for (let i = 0; i < awards.length; i += 2) {
        const row = awards.slice(i, i + 2);
        const width = (WIDTH - SIDE * 2 - GAP * (row.length - 1)) / row.length;
        const cards = row.map((award) => awardCard(ctx, award, width));
        const height = Math.max(...cards.map((c) => c.height));
        rows.push({
            height: height + DROP + 22,
            draw: (_, y) => cards.forEach((card, n) => card.draw(SIDE + n * (width + GAP), y, height)),
        });
    }
    return rows;
}

// headline: "Priya wins". rows: [{ place, name, score, isWinner }], best first. awards: from pickAwards
export async function drawShareImage({ headline, rows, awards }) {
    // Load the letters this image needs. Without them it still draws, in a plain font.
    const text = [headline, ...rows.map((r) => r.name), ...awards.flatMap((a) => [a.label, a.winner, a.reason]), 'Sorted! Awards Night 0123456789'].join(' ');
    await Promise.race([
        Promise.allSettled([title(44), body(44), body(44, 400)].map((font) => document.fonts.load(font, text))),
        new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const blocks = [
        heading('Sorted!', 108, INK, 118),
        heading(headline, 50, BROWN, 82),
        ...rows.map(playerRow),
        ...(awards.length ? [heading('Awards Night', 50, INK, 84), ...awardRows(ctx, awards)] : []),
        {
            height: 64,
            draw: (_, y) => drawText(ctx, 'sorted.peanutbuilds.com', WIDTH / 2, y + 34, body(38), BROWN),
        },
    ];
    canvas.width = WIDTH;
    canvas.height = Math.ceil(blocks.reduce((sum, b) => sum + b.height, 64));

    ctx.fillStyle = '#FFF8EF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = 'middle';
    let y = 36;
    for (const block of blocks) {
        block.draw(ctx, y);
        y += block.height;
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return new File([blob], 'sorted-results.png', { type: 'image/png' });
}

// What goes on the image. Awards about personal questions stay off it, since it leaves the group.
export function shareDetails({ headline, leaderboard, rankScore, awards, showPlaces }) {
    const scores = leaderboard.map(rankScore);
    return {
        headline,
        rows: leaderboard.slice(0, TOP_PLAYERS).map((p) => ({
            place: showPlaces ? placeOf(rankScore(p), scores) : null,
            name: p.name,
            score: p.score,
            isWinner: showPlaces && rankScore(p) === scores[0],
        })),
        awards: awards.filter((a) => !a.isPersonal).slice(0, TOP_AWARDS).map(({ label, winner, reason, color }) => ({ label, winner, reason, color })),
    };
}
