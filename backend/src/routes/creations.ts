import { Router } from "express";
import type { Request, Response } from "express";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import { generateImage } from "../providers/openaiImages";
import { getVideoJob, outputUrl, startVideo } from "../providers/replicateVideos";
import { asyncHandler, HttpError } from "../utils/http";
import multer from "multer";

export const creationsRouter = Router();
const uploadDirectory = path.resolve(process.cwd(), "uploads");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      callback(new HttpError(400, "Upload a JPEG, PNG, or WebP image."));
      return;
    }
    callback(null, true);
  }
});

const promptSchema = z.object({
  prompt: z.string().trim().min(3).max(2000),
  negativePrompt: z.string().trim().max(1000).optional(),
  style: z.string().trim().max(60).optional(),
  aspectRatio: z.enum(["1:1", "16:9", "9:16", "4:3"]).default("1:1"),
  count: z.coerce.number().int().min(1).max(4).default(1),
  durationSeconds: z.coerce.number().int().min(1).max(20).default(5)
});

function ownerFilter(userId: string) {
  return { userId };
}

function publicCreation<T extends { id: string; userId: string; mediaPath: string | null; mediaUrl: string | null }>(creation: T) {
  const { mediaPath, ...visible } = creation;
  if (!mediaPath) return visible;
  const accessToken = jwt.sign(
    { purpose: "media" },
    env.JWT_SECRET,
    { subject: `${creation.userId}:${creation.id}`, expiresIn: "7d" }
  );
  return { ...visible, mediaUrl: `/api/media/${creation.id}?token=${encodeURIComponent(accessToken)}` };
}

creationsRouter.use(requireAuth);

creationsRouter.post("/images/generate", asyncHandler(async (req, res) => {
  const data = promptSchema.parse(req.body);
  const results = await Promise.all(Array.from({ length: data.count }, async () => {
    const creation = await prisma.creation.create({
      data: {
        userId: req.user!.id,
        type: "IMAGE",
        prompt: data.prompt,
        negativePrompt: data.negativePrompt,
        style: data.style,
        aspectRatio: data.aspectRatio,
        status: "PROCESSING",
        providerModel: process.env.IMAGE_MODEL ?? "gpt-image-1"
      }
    });
    try {
      const providerResult = await generateImage(data);
      let mediaUrl: string | null = providerResult;
      let mediaPath: string | null = null;
      const imageData = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(providerResult);
      if (imageData?.[1]) {
        await mkdir(uploadDirectory, { recursive: true });
        mediaPath = `${creation.id}.png`;
        await writeFile(path.join(uploadDirectory, mediaPath), Buffer.from(imageData[1], "base64"), { flag: "wx" });
        mediaUrl = null;
      }
      const saved = await prisma.creation.update({
        where: { id: creation.id },
        data: { mediaUrl, mediaPath, status: "SUCCEEDED" }
      });
      return publicCreation(saved);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image generation failed.";
      await prisma.creation.update({ where: { id: creation.id }, data: { status: "FAILED", error: message } });
      throw error;
    }
  }));
  res.status(201).json({ creations: results });
}));

async function createVideo(req: Request, res: Response, imageData?: string) {
  const data = promptSchema.parse(req.body);
  const creation = await prisma.creation.create({
    data: {
      userId: req.user!.id,
      type: "VIDEO",
      prompt: data.prompt,
      negativePrompt: data.negativePrompt,
      style: data.style,
      aspectRatio: data.aspectRatio,
      durationSeconds: data.durationSeconds,
      providerModel: imageData ? process.env.REPLICATE_IMAGE_VIDEO_MODEL : process.env.REPLICATE_TEXT_VIDEO_MODEL,
      status: "PROCESSING"
    }
  });

  try {
    const job = await startVideo({
      prompt: [
        data.prompt,
        data.style ? `Visual style: ${data.style}.` : "",
        data.negativePrompt ? `Avoid: ${data.negativePrompt}` : ""
      ].filter(Boolean).join("\n\n"),
      aspectRatio: data.aspectRatio,
      durationSeconds: data.durationSeconds,
      imageData
    });
    const updated = await prisma.creation.update({
      where: { id: creation.id },
      data: { providerJobId: job.id, providerModel: job.model }
    });
    const mediaUrl = outputUrl(job.prediction.output);
    if (job.prediction.status === "succeeded" && mediaUrl) {
      const completed = await prisma.creation.update({
        where: { id: creation.id },
        data: { mediaUrl, status: "SUCCEEDED" }
      });
      res.status(201).json(completed);
      return;
    }
    if (job.prediction.status === "failed" || job.prediction.status === "canceled") {
      throw new HttpError(502, job.prediction.error ?? "The video provider could not complete this request.");
    }
    res.status(202).json(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Video generation failed.";
    await prisma.creation.update({ where: { id: creation.id }, data: { status: "FAILED", error: message } });
    throw error;
  }
}

creationsRouter.post("/videos/generate", asyncHandler((req, res) => createVideo(req, res)));

creationsRouter.post("/image-to-video/generate", upload.single("image"), asyncHandler((req, res) => {
  const file = req.file;
  if (!file) throw new HttpError(400, "Choose an image before generating a video.");
  const imageData = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  return createVideo(req, res, imageData);
}));

async function listCreations(req: Request, res: Response, type?: "IMAGE" | "VIDEO") {
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 60);
  const creations = await prisma.creation.findMany({
    where: { ...ownerFilter(req.user!.id), ...(type ? { type } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {})
  });
  const hasMore = creations.length > limit;
  const page = hasMore ? creations.slice(0, limit) : creations;
  res.json({ creations: page.map(publicCreation), nextCursor: hasMore ? page[page.length - 1]?.id : null });
}

creationsRouter.get("/creations", asyncHandler(async (req, res) => {
  const type = req.query.type === "IMAGE" || req.query.type === "VIDEO" ? req.query.type : undefined;
  return listCreations(req, res, type);
}));
creationsRouter.get("/images", asyncHandler((req, res) => listCreations(req, res, "IMAGE")));
creationsRouter.get("/videos", asyncHandler((req, res) => listCreations(req, res, "VIDEO")));

creationsRouter.get("/videos/:id", asyncHandler(async (req, res) => {
  const id = req.params["id"];
  if (typeof id !== "string") throw new HttpError(400, "Invalid creation id.");
  const creation = await prisma.creation.findFirst({
    where: { id, userId: req.user!.id, type: "VIDEO" }
  });
  if (!creation) throw new HttpError(404, "Video creation not found.");
  if (creation.status === "PROCESSING" && creation.providerJobId) {
    const job = await getVideoJob(creation.providerJobId);
    const mediaUrl = outputUrl(job.output);
    if (job.status === "succeeded" && mediaUrl) {
      const updated = await prisma.creation.update({
        where: { id: creation.id },
        data: { status: "SUCCEEDED", mediaUrl, error: null }
      });
      res.json(publicCreation(updated));
      return;
    }
    if (job.status === "failed" || job.status === "canceled") {
      const updated = await prisma.creation.update({
        where: { id: creation.id },
        data: { status: "FAILED", error: job.error ?? "Video generation failed." }
      });
      res.json(updated);
      return;
    }
  }
  res.json(publicCreation(creation));
}));

creationsRouter.get("/images/:id", asyncHandler(async (req, res) => {
  const id = req.params["id"];
  if (typeof id !== "string") throw new HttpError(400, "Invalid creation id.");
  const creation = await prisma.creation.findFirst({
    where: { id, userId: req.user!.id, type: "IMAGE" }
  });
  if (!creation) throw new HttpError(404, "Image creation not found.");
  res.json(publicCreation(creation));
}));

creationsRouter.delete("/creations/:id", asyncHandler(async (req, res) => {
  const id = req.params["id"];
  if (typeof id !== "string") throw new HttpError(400, "Invalid creation id.");
  const creation = await prisma.creation.findFirst({
    where: { id, userId: req.user!.id },
    select: { mediaPath: true }
  });
  const result = await prisma.creation.deleteMany({
    where: { id, userId: req.user!.id }
  });
  if (!result.count) throw new HttpError(404, "Creation not found.");
  if (creation?.mediaPath) {
    await unlink(path.join(uploadDirectory, path.basename(creation.mediaPath))).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  res.status(204).end();
}));
