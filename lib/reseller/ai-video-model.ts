/**
 * What the AI pre-screen needs from a model (View Bonus v2 M2): one video, one instruction, one
 * JSON answer. The Gemini implementation is `gemini-video-adapter.ts`; tests pass their own.
 */

export interface VideoReviewRequest {
  bytes: Uint8Array;
  /** The stored, magic-byte-derived type: `video/mp4`, `video/quicktime` or `video/webm`. */
  mimeType: string;
  systemInstruction: string;
  prompt: string;
  /** JSON Schema the answer must follow. */
  jsonSchema: Record<string, unknown>;
}

export interface VideoReviewResponse {
  /** The model's JSON text, not yet parsed or trusted. */
  text: string;
  modelName: string;
}

export interface VideoReviewModel {
  analyze(request: VideoReviewRequest): Promise<VideoReviewResponse>;
}

/** A failure with a short code that is safe to store and show (never provider text). */
export class AiReviewError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AiReviewError';
  }
}
