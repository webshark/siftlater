// Turns the settings in lib/config.ts into AI SDK model objects, one place per provider.
// The Vercel AI Gateway takes plain "provider/model" strings; the others go through their own package.
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { createOllama } from 'ollama-ai-provider-v2';
import { aiModel, aiProvider, embedSetup, speechSetup, type AiProvider } from './config.ts';

const key = (name: string) => (process.env[name] ?? '').trim().replace(/^["']|["']$/g, '') || undefined;

// ponytail: a provider object per call. They are cheap to make; cache them if that ever shows up in profiles.
const openai = () => createOpenAI({ apiKey: key('OPENAI_API_KEY') });
const anthropic = () => createAnthropic({ apiKey: key('ANTHROPIC_API_KEY') });
const openrouter = () => createOpenRouter({ apiKey: key('OPENROUTER_API_KEY') });
// Ollama runs on your own machine. A site hosted on Vercel can reach it only at a public address.
const ollama = () => createOllama({ baseURL: `${(key('OLLAMA_URL') ?? 'http://localhost:11434').replace(/\/$/, '')}/api` });

/** The chat model for a provider and model name. */
export function languageModel(provider: AiProvider = aiProvider(), model: string = aiModel()) {
  switch (provider) {
    case 'openai':
      return openai()(model);
    case 'anthropic':
      return anthropic()(model);
    case 'openrouter':
      return openrouter()(model);
    case 'ollama':
      return ollama()(model);
    default:
      return model; // the AI Gateway reads the "provider/model" string itself
  }
}

/** The embedding model for search by meaning, or null when search by meaning is off. */
export function embeddingModel() {
  const s = embedSetup();
  if (!s) return null;
  switch (s.provider) {
    case 'openai':
      return openai().embedding(s.model);
    case 'openrouter':
      return openrouter().textEmbeddingModel(s.model);
    case 'ollama':
      return ollama().embedding(s.model);
    default:
      return s.model;
  }
}

/** The voice for Listen in Telegram, or null when there is none. */
export function speechModel() {
  const s = speechSetup();
  if (!s) return null;
  return s.provider === 'openai' ? openai().speech(s.model) : s.model;
}

/** Which keys the chosen setup needs and does not have (for the Settings page and startup checks). */
export function missingKeys(): string[] {
  const need: Record<AiProvider, string | null> = {
    gateway: null, // uses the Vercel project's own credentials
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
    ollama: null,
  };
  const used = new Set<AiProvider>([aiProvider(), ...(embedSetup() ? [embedSetup()!.provider] : []), ...(speechSetup() ? [speechSetup()!.provider] : [])]);
  return [...used].map((p) => need[p]).filter((n): n is string => Boolean(n) && !key(n!));
}
