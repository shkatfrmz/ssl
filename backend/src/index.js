// Long-running server for local or VPS use. On Vercel, api/index.js exports the
// same handler and a daily cron replaces the timers.
import { createServer } from "node:http";
import { ACME_MODE, clientFor, handler, housekeeping } from "./app.js";
import { startMaintenance } from "./renew.js";

const PORT = Number(process.env.PORT || 3001);

const tidy = () => housekeeping().catch((err) => console.error("housekeeping", err));
tidy();
setInterval(tidy, 6 * 60 * 60 * 1000);
startMaintenance({ clientFor, acmMode: ACME_MODE });

createServer(handler).listen(PORT, "0.0.0.0", () => {
  console.log(`SSLgenro API listening on ${PORT} (ACME ${ACME_MODE})`);
});
