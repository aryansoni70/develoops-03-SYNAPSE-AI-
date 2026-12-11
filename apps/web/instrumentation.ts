/** Runs once when the server starts: connect the write paths to the agent's event triggers (docs/05). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { registerEventTriggers } = await import("./lib/server/events");
  registerEventTriggers();
}
