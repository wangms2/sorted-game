// Turns a guesser's question into sentence parts for the end-of-game awards.
//
//   named: "What does {name} overthink the most?"
//   topic: "what {name} overthinks the most"       (only used to make the fact)
//   fact:  "is what {name} overthinks the most"    ("A text they sent" ___)

// Questions the rules below can't reorder
const TOPIC_OVERRIDES = {
    being_wrong: "when it's hardest for {name} to admit being wrong",
    survive_longest: 'what {name} could survive the longest',
    group_job: 'what the group counts on {name} for most',
    who_to_call: 'which crisis the group should call {name} for first',
    unread_message: "why {name} most likely didn't text back",
    misunderstood: 'what people misunderstand most about {name}',
};

const FACT_OVERRIDES = {
    time_travel: 'is the time {name} would most want to visit',
    who_to_call: 'is the crisis the group should call {name} for first',
    life_lessons: 'is the life lesson that took {name} longest to learn',
};

// "most wish to be" -> "most wishes to be"
function thirdPerson(rest) {
    const words = rest.split(' ');
    const i = ['most', 'secretly'].includes(words[0]) ? 1 : 0;
    const verb = words[i];
    words[i] = verb === 'do' ? 'does' : /(s|sh|ch|x)$/.test(verb) ? `${verb}es` : `${verb}s`;
    return words.join(' ');
}

function past(rest) {
    return rest.replace(/^\w+/, (verb) => (verb.endsWith('e') ? `${verb}d` : `${verb}ed`));
}

export function toTopic(id, named) {
    if (TOPIC_OVERRIDES[id]) return TOPIC_OVERRIDES[id];
    const question = named[0].toLowerCase() + named.slice(1).replace(/\?$/, '');
    const inverted = question.match(/^(.+?) (would|could|is|does|did) \{name\} (.+)$/);
    if (!inverted) return question;
    const [, asked, helper, rest] = inverted;
    if (helper === 'does') return `${asked} {name} ${thirdPerson(rest)}`;
    if (helper === 'did') return `${asked} {name} ${past(rest)}`;
    return `${asked} {name} ${helper} ${rest}`;
}

export function toFact(id, topic) {
    if (FACT_OVERRIDES[id]) return FACT_OVERRIDES[id];
    // "what would make life feel..." -> "would make life feel..."
    if (topic.startsWith('what would ')) return topic.slice('what '.length);
    if (!topic.startsWith('which ')) return `is ${topic}`;
    // "which food {name} loves" -> "is the food {name} loves"
    // "which habit bugs {name}" -> "is the habit that bugs {name}"
    const rest = topic.slice('which '.length);
    const beforeName = rest.slice(0, rest.indexOf('{name}'));
    const verb = beforeName.match(/ (would|bugs|matters|fits|best fits|sounds|is|makes) /);
    return verb
        ? `is the ${rest.slice(0, verb.index)} that${rest.slice(verb.index)}`
        : `is the ${rest}`;
}
