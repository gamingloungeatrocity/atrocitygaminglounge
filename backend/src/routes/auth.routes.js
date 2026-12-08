import { Router } from "express";
import { z } from "zod";
import { authController } from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { validateBody } from "../middleware/validateRequest.js";

const router = Router();

const authLimiter = createRateLimiter({
  name: "login",
  windowMs: 15 * 60 * 1000,
  max: 20,
});

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(6, "Password must be at least 6 characters."),
  portal: z.enum(["admin", "staff"]).optional(),
});

router.post("/login", authLimiter, validateBody(loginSchema), authController.login);
router.post("/logout", authenticate, authController.logout);
router.get("/me", authenticate, authController.me);

export default router;
