import type { Request } from "express";
import { z } from "zod";
import { AppError } from "./errors";

export const idSchema = z.string().min(1).max(64);
export const nodeTypeSchema = z.enum([
  "lecture_chunk",
  "task_microstep",
  "schedule_block",
  "voice_note",
  "concept",
]);
export const energySchema = z.enum(["low", "medium", "high"]);
export const statusSchema = z.enum(["unprocessed", "active", "completed", "parked"]);

export function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(400, "Request validation failed", result.error.flatten());
  return result.data;
}

export function requestBody<S extends z.ZodTypeAny>(req: Request, schema: S): z.output<S> {
  return parse(schema, req.body);
}
