import { createApp } from "./app";
import { config } from "./config";
import { prisma } from "./db";
import { logger } from "./logger";

const app = createApp(prisma);
const server = app.listen(config.port, () => {
  logger.info({ port: config.port }, "Intellectual Playground API listening");
});

async function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down API");
  server.close(async (error) => {
    if (error) logger.error({ err: error }, "HTTP server close failed");
    await prisma.$disconnect();
    process.exit(error ? 1 : 0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
