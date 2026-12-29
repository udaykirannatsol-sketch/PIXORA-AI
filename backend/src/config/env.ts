import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().default("file:./dev.db"),
  JWT_SECRET: z.string().min(24, "JWT_SECRET must be at least 24 characters"),
  FRONTEND_ORIGIN: z.string().url().default("http://localhost:5173"),
  OPENAI_API_KEY: z.string().optional(),
  IMAGE_MODEL: z.string().default("gpt-image-1"),
  REPLICATE_API_TOKEN: z.string().optional(),
  REPLICATE_TEXT_VIDEO_MODEL: z.string().optional(),
  REPLICATE_IMAGE_VIDEO_MODEL: z.string().optional(),
  REPLICATE_IMAGE_INPUT_FIELD: z.string().default("first_frame_image"),
  ADMIN_EMAIL: z.string().email().optional()
});

export const env = envSchema.parse(process.env);
