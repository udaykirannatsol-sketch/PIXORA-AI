import { app } from "./app";
import { env } from "./config/env";
import { prisma } from "./db";

const server = app.listen(env.PORT, () => {
  console.info(`PIXORA AI API listening on http://localhost:${env.PORT}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
