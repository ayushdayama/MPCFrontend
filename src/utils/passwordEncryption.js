import { API_BASE_URL } from "./constants";

const HKDF_INFO = new TextEncoder().encode("cycle-sense-password-payload-v1");
const RETRYABLE_CHALLENGE_STATUSES = new Set([429, 502, 503, 504]);
const CHALLENGE_RETRY_WINDOW_MS = 600_000;
const MAX_RETRY_DELAY_MS = 30_000;

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createApiError(name, message) {
  const error = new Error(message);
  error.name = name;
  return error;
}

function getRetryAfterMs(response, fallbackMs) {
  const retryAfter = response.headers.get("Retry-After");
  if (!retryAfter) return fallbackMs;

  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;

  const retryAt = Date.parse(retryAfter);
  return Number.isNaN(retryAt) ? fallbackMs : Math.max(0, retryAt - Date.now());
}

function waitForRetry(delayMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The request was cancelled.", "AbortError"));
      return;
    }

    const timeoutId = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timeoutId);
      signal.removeEventListener("abort", onAbort);
      reject(new DOMException("The request was cancelled.", "AbortError"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchEncryptionChallenge(onRetry, signal) {
  const deadline = Date.now() + CHALLENGE_RETRY_WINDOW_MS;
  let fallbackDelayMs = 1_000;

  while (true) {
    let response;
    try {
      response = await fetch(`${API_BASE_URL}/auth/encryption-challenge`, {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw createApiError(
        "ApiConnectionError",
        `Could not reach API at ${API_BASE_URL}. Check that the backend is running.`,
      );
    }

    if (response.ok) return response;
    if (!RETRYABLE_CHALLENGE_STATUSES.has(response.status)) {
      throw createApiError(
        "ApiResponseError",
        `The server could not prepare secure sign-in (HTTP ${response.status}).`,
      );
    }

    const retryDelayMs = Math.max(
      fallbackDelayMs,
      getRetryAfterMs(response, fallbackDelayMs),
    );
    if (Date.now() + retryDelayMs > deadline) {
      throw createApiError(
        "ApiUnavailableError",
        "The server is taking too long to wake up. Please try again in a moment.",
      );
    }

    onRetry?.();
    await waitForRetry(retryDelayMs, signal);
    fallbackDelayMs = Math.min(fallbackDelayMs * 2, MAX_RETRY_DELAY_MS);
  }
}

export async function encryptCredentialPayload(secretFields, { onRetry, signal } = {}) {
  const challengeResponse = await fetchEncryptionChallenge(onRetry, signal);

  const challenge = await challengeResponse.json();
  const clientKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const serverPublicKey = await crypto.subtle.importKey(
    "jwk",
    challenge.public_key,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: "ECDH", public: serverPublicKey },
    clientKeys.privateKey,
    256,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const hkdfKey = await crypto.subtle.importKey("raw", sharedSecret, "HKDF", false, ["deriveKey"]);
  const encryptionKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: HKDF_INFO },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const publicKey = await crypto.subtle.exportKey("jwk", clientKeys.publicKey);
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode(challenge.challenge),
    },
    encryptionKey,
    new TextEncoder().encode(JSON.stringify(secretFields)),
  );

  return {
    expiresAt: challenge.expires_at * 1000,
    payload: {
      challenge: challenge.challenge,
      ephemeral_public_key: publicKey,
      salt: encodeBase64Url(salt),
      iv: encodeBase64Url(iv),
      ciphertext: encodeBase64Url(new Uint8Array(ciphertext)),
    },
  };
}
