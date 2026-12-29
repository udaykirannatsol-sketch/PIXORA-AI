import { Router } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../db";
import { asyncHandler, HttpError } from "../utils/http";

export const mediaRouter = Router();
const uploadDirectory = path.resolve(process.cwd(), "uploads");

mediaRouter.get("/:id", asyncHandler(async (req, res) => {
  const id = req.params["id"];
  const token = req.query.token;
  if (typeof id !== "string" || typeof token !== "string") {
    throw new HttpError(401, "A valid media link is required.");
  }

  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    throw new HttpError(401, "This media link has expired. Refresh your creations gallery.");
  }
  if (
    typeof payload === "string" ||
    payload.purpose !== "media" ||
    typeof payload.sub !== "string" ||
    !payload.sub.endsWith(`:${id}`)
  ) {
    throw new HttpError(401, "This media link is invalid.");
  }

  const userId = payload.sub.slice(0, -id.length - 1);
  const creation = await prisma.creation.findFirst({
    where: { id, userId, status: "SUCCEEDED", mediaPath: { not: null } },
    select: { mediaPath: true }
  });
  if (!creation?.mediaPath) throw new HttpError(404, "The requested media was not found.");

  try {
    const file = await readFile(path.join(uploadDirectory, path.basename(creation.mediaPath)));
    res.set("Cache-Control", "private, max-age=3600");
    res.type("png").send(file);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new HttpError(404, "The local media file is no longer available.");
    }
    throw error;
  }
}));
