import "server-only";
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: process.env.SERVICE_NAME ?? "web" },
  redact: {
    paths: [
      "password", "*.password", "newPassword", "*.newPassword", "currentPassword",
      "code", "*.code", "token", "*.token", "secret", "*.secret", "totpSecret",
      "authorization", "*.authorization", "cookie", "*.cookie", "req.headers.cookie",
    ],
    censor: "[redacted]",
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
