// An error in a timer must not take the server down: every room lives in its memory
export const safely = (what, fn) => () => {
    try {
        fn();
    } catch (err) {
        console.error(`Error in ${what}:`, err);
    }
};
