// Startup file for DirectAdmin / cPanel "Setup Node.js App" (Phusion Passenger): starts the built Next.js app.
// Passenger gives the port; locally it falls back to 3000. Build first: npm run hosting-build
const { createServer } = require("node:http");
const next = require("next");

const port = Number(process.env.PORT) || 3000;
const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  createServer((req, res) => handle(req, res)).listen(port, () => console.log(`FIRST FLIGHT ready on port ${port}`));
});
