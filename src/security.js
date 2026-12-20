import { createHmac, timingSafeEqual } from "node:crypto";

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

// Twilio signs each webhook: HMAC-SHA1 of the full URL followed by the POST
// parameters sorted by name (name + value, no separators), keyed with the auth token.
export function computeTwilioSignature(authToken, url, params = {}) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function validateTwilioSignature({ authToken, url, params, signature }) {
  if (!authToken || !signature) return false;
  return safeEqual(computeTwilioSignature(authToken, url, params), signature);
}

// /twiml hands Conversation Relay a short-lived token bound to the call.
// /ws refuses any connection without a valid one, so nobody can reach the
// model (and spend the API budget) by connecting to the WebSocket directly.
export const WS_TOKEN_TTL_SECONDS = 120;

export function createWsToken(secret, callSid, { ttlSeconds = WS_TOKEN_TTL_SECONDS, now = Date.now() } = {}) {
  const expires = Math.floor(now / 1000) + ttlSeconds;
  const payload = `${callSid}.${expires}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyWsToken(secret, token, { now = Date.now() } = {}) {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [callSid, expires, sig] = parts;
  const expected = createHmac("sha256", secret).update(`${callSid}.${expires}`).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  if (Number(expires) < Math.floor(now / 1000)) return null;
  return callSid;
}

// Another website must not be able to open a WebSocket from the user's browser.
export function sameOrigin(request) {
  try {
    return new URL(request.headers.origin).host === request.headers.host;
  } catch {
    return false;
  }
}

// Refuse a WebSocket: send the close frame, then drop the connection if the
// client never completes the close handshake.
export function rejectSocket(socket) {
  socket.close(1008, "Unauthorised");
  setTimeout(() => socket.terminate(), 1000).unref();
}
