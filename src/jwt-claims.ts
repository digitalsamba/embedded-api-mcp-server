/**
 * Read the claims of a JWT without verifying it. The result must never grant
 * access; it is for logging, and for ending a session early. Returns undefined
 * for anything that is not a JWT (developer keys are UUIDs).
 */
export function jwtClaims(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return claims && typeof claims === "object" ? claims : undefined;
  } catch {
    return undefined;
  }
}
