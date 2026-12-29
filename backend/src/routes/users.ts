import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, HttpError } from "../utils/http";

export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get("/profile", asyncHandler(async (req, res) => {
  const [user, images, videos] = await Promise.all([
    prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, email: true, username: true, role: true, createdAt: true }
    }),
    prisma.creation.count({ where: { userId: req.user!.id, type: "IMAGE", status: "SUCCEEDED" } }),
    prisma.creation.count({ where: { userId: req.user!.id, type: "VIDEO", status: "SUCCEEDED" } })
  ]);
  if (!user) throw new HttpError(404, "Profile not found.");
  res.json({ ...user, totalImages: images, totalVideos: videos });
}));

usersRouter.put("/profile", asyncHandler(async (req, res) => {
  const data = z.object({ username: z.string().trim().min(2).max(40) }).parse(req.body);
  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data,
    select: { id: true, email: true, username: true, role: true }
  });
  res.json(user);
}));
