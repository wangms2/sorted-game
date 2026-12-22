// Bonus round questions. The five cards are players in the room, everyone ranks them,
// and you might be one of the five.
//
// Rules: funny or flattering at the top and harmless at the bottom. Nothing about
// looks, money, intelligence or who someone likes most.
export const FRIEND_QUESTIONS = Object.entries({
    zombies: 'Who would survive a zombie apocalypse longest?',
    dogs: "Who's most likely to befriend a stranger's dog?",
    heist: 'Who would make the best heist partner?',
    errand: "Who's most likely to turn a quick errand into an adventure?",
    phone: 'Who would last longest without their phone?',
    commercial: "Who's most likely to cry at a commercial?",
    game_show: 'Who would make the best game show host?',
    laughing: "Who's most likely to laugh at the worst moment?",
    reality_show: 'Who would win a reality show?',
    dance_floor: "Who's most likely to start a dance floor?",
    ticket: "Who's most likely to talk their way out of a ticket?",
    ghost: 'Who would be the best ghost to be haunted by?',
    legend: "Who's most likely to become a local legend?",
    board_game: 'Who would take a board game most seriously?',
    raccoon: "Who's most likely to adopt a raccoon?",
    birthday: 'Who would plan the best birthday?',
}).map(([id, prompt]) => ({ id: `friends_${id}`, prompt }));
