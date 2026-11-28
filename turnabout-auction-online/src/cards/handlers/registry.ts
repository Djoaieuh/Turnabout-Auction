/**
 * One entry per card whose effect is implemented in code.
 * `textHash` is the hash of the English text + keyword the handler was written against
 * (run `npm run import-cards` and copy it from data/cards.json). When Joe edits the card,
 * the hash stops matching and the card is reported as outdated until the handler is updated.
 *
 * Empty for now: handlers arrive with milestone 2 (the sell calculator).
 */
export const handlerHashes: Record<string, string> = {};
