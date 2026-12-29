import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { ZodError } from "zod";
import { env } from "./config/env";
import { adminRouter } from "./routes/admin";
import { authRouter } from "./routes/auth";
import { creationsRouter } from "./routes/creations";
import { mediaRouter } from "./routes/media";
import { usersRouter } from "./routes/users";
import { HttpError } from "./utils/http";

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use((req, _res, next) => {
  console.info(`${new Date().toISOString()} ${req.method} ${req.path}`);
  next();
});
app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false
}));
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRouter);
app.use("/api/media", mediaRouter);
app.use("/api", creationsRouter);
app.use("/api/users", usersRouter);
app.use("/api/admin", adminRouter);

app.use((_req, _res, next) => next(new HttpError(404, "The requested endpoint was not found.")));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).json({ error: "Request body contains invalid JSON." });
    return;
  }
  if (error instanceof ZodError) {
    const issues = error.issues;
    res.status(400).json({ error: issues[0]?.message ?? "Request data is invalid.", details: issues });
    return;
  }
  if (error instanceof Error && error.name === "MulterError") {
    res.status(400).json({ error: error.message === "File too large" ? "Image must be 10 MB or smaller." : error.message });
    return;
  }
  console.error("Unhandled request error:", error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});
