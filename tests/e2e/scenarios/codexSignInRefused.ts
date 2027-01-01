import type { Scenario } from "../mockProvider";

/** ChatGPT's 401 for a sign-in it no longer accepts: only its status and code say so in a machine's terms. */
const REFUSED = {
  refusal: {
    status: 401,
    error: {
      type: "invalid_request_error",
      code: "token_invalidated",
      message: "Your authentication token has been invalidated. Please try signing in again.",
    },
  },
};

export const FIRST_MATE_WORDS = "sound the channel";
export const CREW_TITLE = "Count the spare rivets";

/** The first mate's turn on `FIRST_MATE_WORDS` meets the refusal. */
export const refuseFirstMateSignIn: Scenario =
  () =>
  ({ isFirstmate, latestUserTail }) =>
    isFirstmate && latestUserTail.includes(FIRST_MATE_WORDS) ? REFUSED : undefined;

/** Every turn of the crewmate on `CREW_TITLE` meets it, and the first mate's do not. */
export const refuseCrewSignIn: Scenario =
  () =>
  ({ body, isFirstmate }) =>
    !isFirstmate && body.includes(CREW_TITLE) ? REFUSED : undefined;
