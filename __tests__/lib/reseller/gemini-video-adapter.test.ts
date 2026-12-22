/**
 * @jest-environment node
 */

/**
 * The Gemini adapter (ADR-102), with the SDK mocked: nothing is stored (`store: false`), the video
 * goes at high resolution and an elevated frame rate, and the uploaded file is deleted whatever
 * happens.
 */

jest.mock('server-only', () => ({}));

const mockFiles = { upload: jest.fn(), get: jest.fn(), delete: jest.fn() };
const mockCreate = jest.fn();
const mockCtor = jest.fn();
jest.mock('@google/genai', () => ({
  FileState: { ACTIVE: 'ACTIVE', FAILED: 'FAILED', PROCESSING: 'PROCESSING' },
  GoogleGenAI: jest.fn().mockImplementation((options: unknown) => {
    mockCtor(options);
    return { files: mockFiles, interactions: { create: mockCreate } };
  }),
}));

import { createGeminiVideoModel } from '@/lib/reseller/gemini-video-adapter';

const request = {
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'video/quicktime',
  systemInstruction: 'sys',
  prompt: 'prompt',
  jsonSchema: { type: 'object' },
};
const saved = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...saved, GEMINI_API_KEY: 'test-key' };
  delete process.env['RESELLER_AI_REVIEW_MODEL'];
  mockFiles.upload.mockResolvedValue({
    name: 'files/abc',
    uri: 'https://files.example/abc',
    state: 'ACTIVE',
  });
  mockFiles.delete.mockResolvedValue({});
  mockCreate.mockResolvedValue({ output_text: '{"ok":true}' });
});
afterAll(() => {
  process.env = saved;
});

describe('createGeminiVideoModel', () => {
  it('uploads, infers with store: false at high resolution, and deletes the file', async () => {
    const answer = await createGeminiVideoModel().analyze(request);

    expect(answer).toEqual({
      text: '{"ok":true}',
      modelName: 'gemini-4-hydrogen',
    });
    expect(mockFiles.upload.mock.calls[0]?.[0].config).toEqual({
      mimeType: 'video/mov',
    });
    const call = mockCreate.mock.calls[0]?.[0];
    expect(call.store).toBe(false);
    expect(call.system_instruction).toBe('sys');
    expect(call.input[0]).toMatchObject({
      type: 'video',
      uri: 'https://files.example/abc',
      mime_type: 'video/mov',
      resolution: 'high',
      processing: { type: 'static', fps: 4 },
    });
    expect(call.response_format).toMatchObject({
      mime_type: 'application/json',
      schema: { type: 'object' },
    });
    expect(mockFiles.delete).toHaveBeenCalledWith({ name: 'files/abc' });
  });

  it.each([
    ['the inference fails', () => mockCreate.mockRejectedValue(new Error('x'))],
    [
      'the file fails to process',
      () =>
        mockFiles.upload.mockResolvedValue({
          name: 'files/abc',
          state: 'FAILED',
        }),
    ],
    ['the answer is empty', () => mockCreate.mockResolvedValue({})],
  ])('deletes the uploaded file when %s', async (_name, arrange) => {
    arrange();
    await expect(createGeminiVideoModel().analyze(request)).rejects.toThrow();
    expect(mockFiles.delete).toHaveBeenCalledWith({ name: 'files/abc' });
  });

  it('uploads nothing without a key or with an unknown type', async () => {
    delete process.env['GEMINI_API_KEY'];
    await expect(createGeminiVideoModel().analyze(request)).rejects.toThrow(
      'AI_DISABLED'
    );
    process.env['GEMINI_API_KEY'] = 'test-key';
    await expect(
      createGeminiVideoModel().analyze({ ...request, mimeType: 'video/x-flv' })
    ).rejects.toThrow('UNSUPPORTED_VIDEO_TYPE');
    expect(mockFiles.upload).not.toHaveBeenCalled();
  });
});
