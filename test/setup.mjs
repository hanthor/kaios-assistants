// Starts the server on its own folder and home, with the fakes behind it.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakes, seen } from "./fakes.mjs";

await new Promise((resolve) => fakes.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${fakes.address().port}`;
export const dir = mkdtempSync(join(tmpdir(), "flip-"));
export const project = join(dir, "garden-site");
mkdirSync(project);
for (const name of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC|CCR_)/.test(name)) delete process.env[name];
Object.assign(process.env, {
  HOME: dir, DATA_DIR: join(dir, "data"), PORT: process.env.TEST_PORT ?? "8799", CODE_FOLDERS: project,
  ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: "test-code", NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  CLAUDE_CHAT_API_KEY: "test-claude", CLAUDE_BASE_URL: base,
  GEMINI_API_KEY: "test-gemini", GEMINI_BASE_URL: `${base}/gemini`,
  OPENAI_API_KEY: "test-openai", OPENAI_BASE_URL: `${base}/openai`,
  XAI_API_KEY: "test-xai", XAI_BASE_URL: `${base}/xai`, XAI_MODEL: process.env.TEST_PHONE ? "grok-4.7" : "broken",
  MUSE_API_KEY: "test-muse", MUSE_BASE_URL: `${base}/muse`,
});
export const { server } = await import("../server.mjs");
export const { startPairing } = await import("../auth.mjs");
export const origin = `http://127.0.0.1:${process.env.PORT}`;
export { seen, fakes };
