import { Router } from "express";
import { prisma } from "../db";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { asyncHandler } from "../utils/http";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

adminRouter.get("/dashboard", asyncHandler(async (_req, res) => {
  const [users, images, videos, failures, processing] = await Promise.all([
    prisma.user.count(),
    prisma.creation.count({ where: { type: "IMAGE", status: "SUCCEEDED" } }),
    prisma.creation.count({ where: { type: "VIDEO", status: "SUCCEEDED" } }),
    prisma.creation.count({ where: { status: "FAILED" } }),
    prisma.creation.count({ where: { status: "PROCESSING" } })
  ]);
  res.json({
    users,
    images,
    videos,
    creations: images + videos,
    failures,
    processing,
    providers: {
      images: Boolean(process.env.OPENAI_API_KEY),
      textToVideo: Boolean(process.env.REPLICATE_API_TOKEN && process.env.REPLICATE_TEXT_VIDEO_MODEL),
      imageToVideo: Boolean(process.env.REPLICATE_API_TOKEN && process.env.REPLICATE_IMAGE_VIDEO_MODEL)
    }
  });
}));

adminRouter.get("/analytics", asyncHandler(async (_req, res) => {
  const [images, videos, failures] = await Promise.all([
    prisma.creation.count({ where: { type: "IMAGE", status: "SUCCEEDED" } }),
    prisma.creation.count({ where: { type: "VIDEO", status: "SUCCEEDED" } }),
    prisma.creation.count({ where: { status: "FAILED" } })
  ]);
  res.json({ images, videos, failures });
}));

adminRouter.get("/failures", asyncHandler(async (_req, res) => {
  const failures = await prisma.creation.findMany({
    where: { status: "FAILED" },
    orderBy: { updatedAt: "desc" },
    take: 25,
    select: {
      id: true,
      type: true,
      prompt: true,
      error: true,
      updatedAt: true,
      user: { select: { email: true, username: true } }
    }
  });
  res.json({ failures });
}));

adminRouter.get("/users", asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        createdAt: true,
        _count: { select: { creations: true } }
      }
    }),
    prisma.user.count()
  ]);
  res.json({ users, total, page, limit });
}));
