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

/**
 * Codex refuses every request about `FIRST_MATE_WORDS`, the reply check on
 * the same sign-in included, and Claude's client is answered as usual.
 */
const refuseFirstMate: Scenario =
  () =>
  ({ body, anthropicMessages }) =>
    !anthropicMessages && body.includes(FIRST_MATE_WORDS) ? REFUSED : undefined;
export const refuseFirstMateSignIn: Scenario = Object.assign(refuseFirstMate, {
  answersReplyCheck: true as const,
});

/** Codex refuses every turn of the crewmate on `CREW_TITLE`, and Claude's client is answered as usual. */
export const refuseCrewSignIn: Scenario =
  () =>
  ({ body, isFirstmate, anthropicMessages }) =>
    !isFirstmate && !anthropicMessages && body.includes(CREW_TITLE) ? REFUSED : undefined;
