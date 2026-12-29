// Flush Node's per-process V8 counters on the supervisor's normal stop signal.
process.once("SIGTERM", () => process.exit(0));
