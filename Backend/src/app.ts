import express from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import type { PrismaClient } from "@prisma/client";
import { config } from "./config";
import { logger } from "./logger";
import { errorHandler } from "./errors";
import { createApiRouter } from "./routes";

export function createApp(db: PrismaClient) {
  const app = express();
  const origins = config.corsOrigin.split(",").map((origin) => origin.trim()).filter(Boolean);

  app.disable("x-powered-by");
  app.use(cors({ origin: origins }));
  app.use(express.json({ limit: "1mb" }));
  app.use(pinoHttp({ logger }));
  app.use("/api/v1", createApiRouter(db));
  app.use((_req, res) => res.status(404).json({ error: "Route not found" }));
  app.use(errorHandler);
  return app;
}
