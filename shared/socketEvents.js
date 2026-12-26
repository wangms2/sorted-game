export const EVENTS = {
    // Client → Server
    CREATE_ROOM: 'create_room',
    JOIN_ROOM: 'join_room',
    RECONNECT: 'reconnect',
    REJOIN_AS: 'rejoin_as',
    JOIN_AS_GUESSER: 'join_as_guesser',
    SET_TEAM: 'set_team',
    SHUFFLE_TEAMS: 'shuffle_teams',
    START_GAME: 'start_game',
    UPDATE_SETTINGS: 'update_settings',
    SUBMIT_RANKING: 'submit_ranking',
    SYNC_RANKING: 'sync_ranking',
    SUBMIT_GUESS: 'submit_guess',
    SYNC_GUESS: 'sync_guess',
    UNLOCK: 'unlock',
    REVEAL_NEXT: 'reveal_next',
    ADVANCE_ROUND: 'advance_round',
    PLAY_AGAIN: 'play_again',
    BACK_FINALIST: 'back_finalist',
    KICK_PLAYER: 'kick_player',
    PAUSE_GAME: 'pause_game',
    RESUME_GAME: 'resume_game',
    END_GAME: 'end_game',
    SEND_FEEDBACK: 'send_feedback', // replies with { ok }

    // Server → Client
    ROOM_UPDATED: 'room_updated',
    GUESS_PREVIEW: 'guess_preview',
    TIMER_SYNC: 'timer_sync',
    ERROR: 'error',
};

// Longest name a player can have. Longer ones get cut off in the lobby and leaderboard.
export const MAX_NAME = 12;

// Longest feedback message
export const MAX_FEEDBACK = 500;
