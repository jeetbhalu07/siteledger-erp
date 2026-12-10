/** Wizard steps, in order. Shared by the server (status) and the client (navigation). */
export const SETUP_STEPS = ["profile", "structure", "owners", "gst", "year", "money", "accounts", "history", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
