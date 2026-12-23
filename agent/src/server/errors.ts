// Errors the HTTP layer maps to status codes (see app.ts).

/** 409: the request conflicts with the current state, e.g. a second run while one is going. */
export class ConflictError extends Error {}

/** 404: no such scenario, incident or result file. */
export class NotFoundError extends Error {}
