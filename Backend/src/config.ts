import "dotenv/config";

if (!process.env.DATABASE_URL) process.env.DATABASE_URL = "file:./dev.db";

export const config = {
  port: Number(process.env.PORT ?? 3001),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  logLevel: process.env.LOG_LEVEL ?? "info",
  openAiApiKey: process.env.OPENAI_API_KEY,
  openAiBaseUrl: (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
  openAiModel: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
};
