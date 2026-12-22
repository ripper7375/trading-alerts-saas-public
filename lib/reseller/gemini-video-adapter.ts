/**
 * The Gemini implementation of the video pre-screen (ADR-102): paid tier only, Files API upload,
 * Interactions API inference with `store: false`, high media resolution and an elevated frame rate,
 * and the uploaded file deleted in `finally`.
 *
 * The only place that reads `GEMINI_API_KEY`. Server only.
 */

import 'server-only';

import {
  AiReviewError,
  type VideoReviewModel,
  type VideoReviewRequest,
  type VideoReviewResponse,
} from './ai-video-model';
import { AI_REVIEW_VIDEO_FPS } from './evidence-config';

export const DEFAULT_AI_REVIEW_MODEL = 'gemini-4-hydrogen';

/** How long the uploaded file may take to become ACTIVE. */
const FILE_ACTIVE_TIMEOUT_MS = 90_000;
const POLL_MS = 3_000;
const HTTP_TIMEOUT_MS = 150_000;

/** Gemini names QuickTime `video/mov`. */
const PROVIDER_MIME: Record<string, 'video/mp4' | 'video/mov' | 'video/webm'> =
  {
    'video/mp4': 'video/mp4',
    'video/quicktime': 'video/mov',
    'video/webm': 'video/webm',
  };

export function createGeminiVideoModel(): VideoReviewModel {
  return {
    async analyze(request: VideoReviewRequest): Promise<VideoReviewResponse> {
      const apiKey = process.env['GEMINI_API_KEY'];
      if (!apiKey) throw new AiReviewError('AI_DISABLED');
      const model =
        process.env['RESELLER_AI_REVIEW_MODEL'] || DEFAULT_AI_REVIEW_MODEL;
      const mimeType = PROVIDER_MIME[request.mimeType];
      if (!mimeType) throw new AiReviewError('UNSUPPORTED_VIDEO_TYPE');

      // loaded on demand: no other route pays for the SDK
      const { GoogleGenAI, FileState } = await import('@google/genai');
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: HTTP_TIMEOUT_MS },
      });

      let file = await ai.files.upload({
        file: new Blob([new Uint8Array(request.bytes)], { type: mimeType }),
        config: { mimeType },
      });
      const name = file.name;
      if (!name) throw new AiReviewError('UPLOAD_FAILED');
      try {
        const deadline = Date.now() + FILE_ACTIVE_TIMEOUT_MS;
        while (file.state !== FileState.ACTIVE) {
          if (file.state === FileState.FAILED) {
            throw new AiReviewError('FILE_PROCESSING_FAILED');
          }
          if (Date.now() > deadline) {
            throw new AiReviewError('FILE_PROCESSING_TIMEOUT');
          }
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          file = await ai.files.get({ name });
        }
        if (!file.uri) throw new AiReviewError('UPLOAD_FAILED');

        const interaction = await ai.interactions.create({
          model,
          // nothing kept: no stored interaction, no server-side state
          store: false,
          system_instruction: request.systemInstruction,
          input: [
            {
              type: 'video',
              uri: file.uri,
              mime_type: mimeType,
              resolution: 'high',
              processing: { type: 'static', fps: AI_REVIEW_VIDEO_FPS },
            },
            { type: 'text', text: request.prompt },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: request.jsonSchema,
          },
        });
        const text = interaction.output_text;
        if (!text) throw new AiReviewError('EMPTY_MODEL_OUTPUT');
        return { text, modelName: model };
      } finally {
        // best effort: the Files API removes it after 48 hours anyway
        await ai.files.delete({ name }).catch(() => undefined);
      }
    },
  };
}
