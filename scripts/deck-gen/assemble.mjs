#!/usr/bin/env node
/**
 * Assembles shared/deck.json from deck-specs.mjs (labels/prompts/tiers)
 * plus decks-*.mjs card modules (25 card texts per deck id).
 *
 * Enforces the prompt style guide and card constraints. Exits non-zero on any
 * violation so this doubles as the deck validator.
 */
import { writeFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { cardForGuessers, overriddenCards } from './voice.mjs';
import { toFact, toTopic } from './statement.mjs';
import { LISTS } from './lists.mjs';
import { DECK_SPECS } from './deck-specs.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, '..', '..', 'shared', 'deck.json');

const MAX_CARD_CHARS = 40;
const MAX_PROMPT_CHARS = 60;
const CARDS_PER_DECK = 25;
const MIN_DECKS = 150;
const MIN_PERSONAL_DECKS = 40; // Close Friends deals only these
const TIERS = new Set(['deep', 'mid', 'light']);

const normalize = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

async function loadCards() {
    const files = readdirSync(__dirname)
        .filter((f) => /^decks-.*\.mjs$/.test(f))
        .sort();
    const cardsByDeck = new Map();
    const errors = [];
    for (const f of files) {
        const mod = await import(`./${f}`);
        const entries = mod.default;
        if (!entries || typeof entries !== 'object') {
            errors.push(`${f}: default export must be an object keyed by deck id`);
            continue;
        }
        for (const [deckId, cards] of Object.entries(entries)) {
            if (cardsByDeck.has(deckId)) {
                errors.push(`${f}: deck "${deckId}" already defined in another module`);
                continue;
            }
            cardsByDeck.set(deckId, cards);
        }
    }
    return { cardsByDeck, errors, files };
}

function validatePrompt(spec, errors) {
    const { id, prompt, label, tier } = spec;
    if (!label) errors.push(`${id}: missing label`);
    if (!TIERS.has(tier)) errors.push(`${id}: tier must be deep|mid|light, got "${tier}"`);
    if (!prompt) {
        errors.push(`${id}: missing prompt`);
        return;
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
        errors.push(`${id}: prompt is ${prompt.length} chars (max ${MAX_PROMPT_CHARS})`);
    }
    if (/^rank\b/i.test(prompt)) {
        errors.push(`${id}: prompt must ask a question, not start with "Rank": "${prompt}"`);
    }
    if (!/\b(you|your|yourself)\b/i.test(prompt)) {
        errors.push(`${id}: prompt must be second person: "${prompt}"`);
    }
    if (!/[.?]$/.test(prompt)) {
        errors.push(`${id}: prompt must end in a period or question mark: "${prompt}"`);
    }
    // Single sentence: no internal sentence-ending punctuation, no em-dash splices.
    if (/[.?!]\s/.test(prompt) || prompt.includes('—') || prompt.includes(';')) {
        errors.push(`${id}: prompt must be a single sentence with no em dash: "${prompt}"`);
    }
}

// The question guessers see, with {name} standing in for the player's name.
function validateNamed({ id, named }, errors) {
    if (!named) {
        errors.push(`${id}: missing named prompt`);
        return;
    }
    if (named.split('{name}').length !== 2) errors.push(`${id}: named prompt needs {name} exactly once: "${named}"`);
    if (/\b(you|your|yourself|he|she|his|her|him)\b/i.test(named)) {
        errors.push(`${id}: named prompt must not say you, he or she: "${named}"`);
    }
    if (!named.endsWith('?')) errors.push(`${id}: named prompt must end in a question mark: "${named}"`);
    if (named.length > MAX_PROMPT_CHARS + 5) errors.push(`${id}: named prompt is too long: "${named}"`);
}

// Turns a deck's card texts into { id, text, guessText? } cards, recording any violations.
function buildCards({ id }, texts, errors) {
    if (!Array.isArray(texts)) {
        errors.push(`${id}: no cards defined`);
        return [];
    }
    if (texts.length !== CARDS_PER_DECK) {
        errors.push(`${id}: has ${texts.length} cards (need ${CARDS_PER_DECK})`);
    }
    const seenText = new Set();
    return texts.map((text, i) => {
        if (typeof text !== 'string' || !text.trim()) {
            errors.push(`${id}: card ${i + 1} is not text`);
            return { id: '', text: '' };
        }
        if (text.length > MAX_CARD_CHARS) {
            errors.push(`${id}: card is ${text.length} chars (max ${MAX_CARD_CHARS}): "${text}"`);
        }
        const norm = normalize(text);
        if (seenText.has(norm)) errors.push(`${id}: duplicate card text "${text}"`);
        seenText.add(norm);
        const card = { id: `${id}_${String(i + 1).padStart(2, '0')}`, text };
        // Guessers see "their" instead of "your". Only stored when it differs.
        const guessText = cardForGuessers(id, text);
        if (guessText.length > MAX_CARD_CHARS) {
            errors.push(`${id}: guesser card is ${guessText.length} chars (max ${MAX_CARD_CHARS}): "${guessText}"`);
        }
        if (guessText !== text) card.guessText = guessText;
        return card;
    });
}

async function main() {
    const { cardsByDeck, errors, files } = await loadCards();
    console.log(`Loaded ${files.length} card modules covering ${cardsByDeck.size} decks.`);

    const seenDeckIds = new Set();
    const decks = [];
    let totalCards = 0;

    for (const spec of DECK_SPECS) {
        if (seenDeckIds.has(spec.id)) errors.push(`duplicate deck id ${spec.id}`);
        seenDeckIds.add(spec.id);
        validatePrompt(spec, errors);
        validateNamed(spec, errors);
        const { id, label, prompt, named, tier, personal = false } = spec;
        const cards = buildCards(spec, cardsByDeck.get(id), errors);
        totalCards += cards.length;
        const topic = named ? toTopic(id, named) : '';
        const fact = toFact(id, topic);
        for (const text of named ? [topic, fact] : []) {
            if (text.split('{name}').length !== 2 || text.includes('?')) errors.push(`${id}: add an override in statement.mjs for "${text}"`);
        }
        const list = LISTS[id] || '';
        if (list.split('{name}').length !== 2) errors.push(`${id}: add wording with {name} to lists.mjs`);
        decks.push({ id, label, prompt, named, topic, fact, list, tier, personal, cards });
    }

    for (const deckId of cardsByDeck.keys()) {
        if (!seenDeckIds.has(deckId)) errors.push(`cards defined for unknown deck "${deckId}"`);
    }

    const allTexts = new Set(decks.flatMap((d) => d.cards.map((c) => c.text)));
    for (const text of overriddenCards) {
        if (!allTexts.has(text)) errors.push(`voice.mjs rewrites a card that no longer exists: "${text}"`);
    }

    if (decks.length < MIN_DECKS) errors.push(`only ${decks.length} decks (need at least ${MIN_DECKS})`);
    const personalCount = decks.filter((d) => d.personal).length;
    if (personalCount < MIN_PERSONAL_DECKS) {
        errors.push(`only ${personalCount} personal decks (need at least ${MIN_PERSONAL_DECKS})`);
    }

    // Cross-deck duplicate card text (same phrase reused in many decks reads as filler).
    const textToDecks = new Map();
    for (const deck of decks) {
        for (const card of deck.cards) {
            const norm = normalize(card.text);
            if (!textToDecks.has(norm)) textToDecks.set(norm, []);
            textToDecks.get(norm).push(deck.id);
        }
    }
    const collisions = [...textToDecks.entries()].filter(([, ds]) => ds.length > 2);
    for (const [text, ds] of collisions) {
        errors.push(`card text repeated in ${ds.length} decks (${ds.join(', ')}): "${text}"`);
    }

    const tierCounts = decks.reduce((acc, d) => ({ ...acc, [d.tier]: (acc[d.tier] || 0) + 1 }), {});

    if (errors.length > 0) {
        console.error(`\n${errors.length} validation errors:`);
        errors.slice(0, 80).forEach((e) => console.error(`  - ${e}`));
        if (errors.length > 80) console.error(`  ... and ${errors.length - 80} more`);
        process.exit(1);
    }

    writeFileSync(OUT, `${JSON.stringify({ decks }, null, 2)}\n`);
    console.log(`\nWrote ${OUT}`);
    console.log(`   ${decks.length} decks, ${totalCards} cards`);
    console.log(`   tiers: ${JSON.stringify(tierCounts)}, personal: ${personalCount}`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
