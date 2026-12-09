import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, Env } from '../../config/env';

/** One part of a Gemini message: text, a function call from the model, or our answer to it. */
export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  [other: string]: unknown; // e.g. thoughtSignature, echoed back untouched
}
export interface GeminiContent { role: 'user' | 'model'; parts: GeminiPart[] }

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: { type: 'OBJECT'; properties: Record<string, { type: string; description: string; enum?: string[] }>; required?: string[] };
}

export interface GenerateRequest {
  system: string;
  contents: GeminiContent[];
  tools?: FunctionDeclaration[];
  timeoutMs: number;
}

export class GeminiUnavailable extends Error {}

/**
 * Minimal REST client for the Gemini generateContent API (no SDK: one HTTPS call, easy to stub in tests).
 * The key travels in a header, never in the URL, so it cannot leak into access logs.
 */
@Injectable()
export class GeminiClient {
  private readonly log = new Logger('Gemini');
  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled(): boolean { return !!this.env.GEMINI_API_KEY; }
  get model(): string { return this.env.GEMINI_MODEL; }

  async generate(req: GenerateRequest): Promise<GeminiContent> {
    if (!this.env.GEMINI_API_KEY) throw new GeminiUnavailable('not configured');
    const url = `${this.env.GEMINI_API_BASE.replace(/\/+$/, '')}/v1beta/models/${this.env.GEMINI_MODEL}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.contents,
      ...(req.tools?.length ? { tools: [{ functionDeclarations: req.tools }] } : {}),
      // low temperature: answers must follow the facts, not improvise
      generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
    };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), req.timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.env.GEMINI_API_KEY },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as { candidates?: { content?: GeminiContent; finishReason?: string }[]; error?: { message?: string; status?: string } } | null;
      if (!res.ok) {
        this.log.warn(`Gemini HTTP ${res.status}: ${json?.error?.status ?? ''} ${json?.error?.message?.slice(0, 200) ?? ''}`);
        throw new GeminiUnavailable(`HTTP ${res.status}`);
      }
      const content = json?.candidates?.[0]?.content;
      if (!content?.parts?.length) throw new GeminiUnavailable(`empty answer (${json?.candidates?.[0]?.finishReason ?? 'no candidate'})`);
      return { role: 'model', parts: content.parts };
    } catch (e) {
      if (e instanceof GeminiUnavailable) throw e;
      this.log.warn(`Gemini call failed: ${(e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message}`);
      throw new GeminiUnavailable('unreachable');
    } finally {
      clearTimeout(timer);
    }
  }
}
