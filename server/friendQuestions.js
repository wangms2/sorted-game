// Questions where the five cards are other players in the room.
//
// Rules: funny or flattering at the top and harmless at the bottom. Nothing about
// looks, money, intelligence or who someone likes most.

// Each finishes "Who ..."
const PHRASES = {
    zombies: 'would survive a zombie apocalypse longest',
    dogs: "is most likely to befriend a stranger's dog",
    errand: 'is most likely to turn a quick errand into an adventure',
    phone: 'would last longest without their phone',
    commercial: 'is most likely to cry at a commercial',
    game_show: 'would make the best game show host',
    laughing: 'is most likely to laugh at the worst moment',
    reality_show: 'would win a reality show',
    dance_floor: 'is most likely to start a dance floor',
    ticket: 'is most likely to talk their way out of a ticket',
    ghost: 'would be the best ghost to be haunted by',
    legend: 'is most likely to become a local legend',
    board_game: 'would take a board game most seriously',
    raccoon: 'is most likely to adopt a raccoon',
};

// The whole list, for awards: "Wasn't even close ranking Maya's picks for ..."
const PICKS = {
    zombies: 'surviving a zombie apocalypse',
    dogs: "befriending a stranger's dog",
    errand: 'turning an errand into an adventure',
    phone: 'lasting without a phone',
    commercial: 'crying at a commercial',
    game_show: 'game show host',
    laughing: 'laughing at the worst moment',
    reality_show: 'winning a reality show',
    dance_floor: 'starting a dance floor',
    ticket: 'talking their way out of a ticket',
    ghost: 'best ghost to be haunted by',
    legend: 'local legend',
    board_game: 'taking a board game seriously',
    raccoon: 'adopting a raccoon',
    heist: 'heist partner',
    birthday: 'birthday planner',
};

const entry = (id, prompt, named, topic) => ({
    id: `friends_${id}`, label: 'Friends', prompt, named, topic, fact: `is ${topic}`, list: `{name}'s picks for ${PICKS[id]}`, tier: 'light',
});

export const FRIEND_QUESTIONS = [
    ...Object.entries(PHRASES).map(([id, phrase]) => entry(
        id,
        `Who ${phrase}?`.replace('Who is ', "Who's "),
        `Who does {name} think ${phrase}?`,
        `who {name} thinks ${phrase}`,
    )),
    entry('heist', 'Who would you want most as a heist partner?', 'Who would {name} want most as a heist partner?', 'who {name} would want most as a heist partner'),
    entry('birthday', 'Who would you want most to plan your birthday?', 'Who would {name} want most as a birthday planner?', 'who {name} would want most as a birthday planner'),
];
