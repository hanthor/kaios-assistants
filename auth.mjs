// Which phones may come in. A phone is paired once with an 8-digit code made on this computer.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "./config.mjs";

const file = join(dataDir, "phones.json");
const hash = (text) => createHash("sha256").update(text).digest("hex");
const MINUTES = 10;
const TRIES = 5;

// Read each time, because `npm run pair` changes the file while the server runs.
export function read() {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return { phones: [], pairing: null };
    throw error;
  }
}

export function write(state) {
  writeFileSync(`${file}.new`, JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

export function startPairing(person, code) {
  const digits = String(randomInt(1e8)).padStart(8, "0");
  write({ ...read(), pairing: { hash: hash(digits), person, code, until: Date.now() + MINUTES * 60_000, tries: TRIES } });
  return digits;
}

/** The phone's own secret, or null. A code works once, and not at all after five wrong tries. */
export function pair(digits) {
  const state = read();
  const { pairing } = state;
  if (!pairing) return null;
  const right = timingSafeEqual(Buffer.from(hash(String(digits))), Buffer.from(pairing.hash));
  if (pairing.until < Date.now() || (!right && --pairing.tries <= 0)) state.pairing = null;
  if (!right || !state.pairing) {
    write(state);
    return null;
  }
  const token = randomBytes(32).toString("base64url");
  state.pairing = null;
  state.phones.push({ hash: hash(token), person: pairing.person, code: pairing.code, paired: new Date().toISOString() });
  write(state);
  return token;
}

/** Who is calling, or null. */
export function phone(token) {
  return token ? read().phones.find((phone) => phone.hash === hash(token)) ?? null : null;
}
