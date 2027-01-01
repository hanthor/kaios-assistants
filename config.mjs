// Everything that can be set, read from .env next to this file or from the environment.
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = dirname(fileURLToPath(import.meta.url));
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const env = process.env;

export const port = Number(env.PORT || 8787);
export const dataDir = resolve(env.DATA_DIR || join(root, "data"));
mkdirSync(join(dataDir, "chats"), { recursive: true, mode: 0o700 });

export const code = {
  enabled: env.CLAUDE_CODE !== "off",
  // What Claude Code may do without asking on the phone: default, acceptEdits, plan or auto.
  permissionMode: env.CODE_PERMISSION_MODE || "default",
  // Folders offered for a new session, besides those of earlier sessions. Separated by commas.
  folders: (env.CODE_FOLDERS || "").split(",").map((folder) => folder.trim()).filter(Boolean).map((folder) => resolve(folder)),
};

export const assistants = {
  claude: {
    name: "Claude", key: env.CLAUDE_CHAT_API_KEY, keyName: "CLAUDE_CHAT_API_KEY",
    model: env.CLAUDE_MODEL || "claude-opus-5-6", baseURL: env.CLAUDE_BASE_URL,
    site: "https://claude.ai",
  },
  gemini: {
    name: "Gemini", key: env.GEMINI_API_KEY, keyName: "GEMINI_API_KEY",
    model: env.GEMINI_MODEL || "gemini-3.8-flash",
    baseURL: env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai",
    site: "https://gemini.google.com",
  },
  chatgpt: {
    name: "ChatGPT", key: env.OPENAI_API_KEY, keyName: "OPENAI_API_KEY",
    model: env.OPENAI_MODEL || "gpt-6.2-sol", baseURL: env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    site: "https://chatgpt.com",
  },
  grok: {
    name: "Grok", key: env.XAI_API_KEY, keyName: "XAI_API_KEY",
    model: env.XAI_MODEL || "grok-4.7", baseURL: env.XAI_BASE_URL || "https://api.grok.com/v1",
    site: "https://grok.com",
  },
  muse: {
    name: "Muse", key: env.MUSE_API_KEY, keyName: "MUSE_API_KEY",
    model: env.MUSE_MODEL || "muse-spark-1.3", baseURL: env.MUSE_BASE_URL || "https://api.meta.ai/v1",
    site: "https://meta.ai",
  },
};
