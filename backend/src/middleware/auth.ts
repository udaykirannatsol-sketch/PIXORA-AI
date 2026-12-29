import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../db";
import { HttpError } from "../utils/http";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: "USER" | "ADMIN"; email: string };
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authorization = req.header("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) throw new HttpError(401, "Please sign in to continue.");

    const payload = jwt.verify(token, env.JWT_SECRET);
    if (typeof payload !== "object" || typeof payload.sub !== "string") {
      throw new HttpError(401, "Your session is invalid. Please sign in again.");
    }
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, email: true }
    });
    if (!user) throw new HttpError(401, "Your session is no longer valid. Please sign in again.");
    req.user = user;
    next();
  } catch (error) {
    next(error instanceof HttpError ? error : new HttpError(401, "Your session is invalid. Please sign in again."));
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== "ADMIN") {
    next(new HttpError(403, "Administrator access is required."));
    return;
  }
  next();
}
