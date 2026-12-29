import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, HttpError } from "../utils/http";

export const authRouter = Router();

const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128)
});

function issueToken(user: { id: string; email: string; role: string }) {
  return jwt.sign({ role: user.role }, env.JWT_SECRET, { subject: user.id, expiresIn: "7d" });
}

authRouter.post("/register", asyncHandler(async (req, res) => {
  const data = credentialsSchema.extend({ username: z.string().trim().min(2).max(40).optional() }).parse(req.body);
  const email = data.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw new HttpError(409, "An account with this email already exists.");
  const user = await prisma.user.create({
    data: {
      email,
      username: data.username || email.split("@")[0] || "creator",
      passwordHash: await bcrypt.hash(data.password, 12),
      ...(env.ADMIN_EMAIL?.toLowerCase() === email ? { role: "ADMIN" } : {})
    },
    select: { id: true, email: true, username: true, role: true }
  });
  res.status(201).json({ token: issueToken(user), user });
}));

authRouter.post("/login", asyncHandler(async (req, res) => {
  const data = credentialsSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) {
    throw new HttpError(401, "Email or password is incorrect.");
  }
  res.json({
    token: issueToken(user),
    user: { id: user.id, email: user.email, username: user.username, role: user.role }
  });
}));

authRouter.post("/logout", requireAuth, (_req, res) => res.json({ message: "Signed out." }));
