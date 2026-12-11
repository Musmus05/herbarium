import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** Every key starts with this, so leaked keys are easy to recognise and scan for. */
export const TOKEN_PREFIX = "hbm_";

/** A new personal key: the full key is shown once; only its hash is stored. */
export function generateToken() {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: token.slice(0, 12) };
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Same shape the database accepts; anything else is rejected before a query. */
export function looksLikeToken(value: string) {
  return /^hbm_[A-Za-z0-9_-]{20,80}$/.test(value);
}
