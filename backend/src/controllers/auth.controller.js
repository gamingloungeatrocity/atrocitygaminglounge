import { authService } from "../services/auth.service.js";
import { extractBearerToken } from "../middleware/authenticate.js";

export const authController = {
  async login(req, res, next) {
    try {
      const data = await authService.login({ ...req.validatedBody, ipAddress: req.ip });
      return res.json({ success: true, data });
    } catch (err) {
      if (
        ["ACCOUNT_LOGIN_COOLDOWN", "ACCOUNT_LOGIN_IN_PROGRESS"].includes(err?.code) &&
        Number.isInteger(err.retryAfterSeconds)
      ) {
        res.set("Retry-After", String(Math.max(1, err.retryAfterSeconds)));
      }
      return next(err);
    }
  },

  async logout(req, res, next) {
    try {
      const token = extractBearerToken(req);
      const data = await authService.logout({ token, profile: req.staffProfile, ipAddress: req.ip });
      return res.json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  },

  async me(req, res, next) {
    try {
      const data = await authService.me({
        user: req.user,
        profile: req.staffProfile,
        settings: req.loungeSettings,
      });
      return res.json({ success: true, data });
    } catch (err) {
      return next(err);
    }
  },
};
