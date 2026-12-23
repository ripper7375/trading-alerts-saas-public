/**
 * @jest-environment node
 *
 * What the e-mail service puts on the wire.
 *
 * The other e-mail tests mock `resend` as a whole, so they cannot see an option
 * that the SDK no longer reads. This file runs the real SDK against a stubbed
 * `fetch` and checks the request and the handling of the answers.
 */

type SendEmail = typeof import('@/lib/email/email').sendEmail;

const originalFetch = global.fetch;
const originalEnv = { ...process.env };

function answer(status: number, body: unknown): jest.Mock {
  const fetchMock = jest.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

/** A fresh sender: the module reads its sender and reply-to when it loads. */
function loadSender(): SendEmail {
  let sendEmail: SendEmail | undefined;
  jest.isolateModules(() => {
    ({ sendEmail } = require('@/lib/email/email'));
  });
  return sendEmail!;
}

function sentRequest(fetchMock: jest.Mock) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return {
    url,
    method: init.method,
    authorization: new Headers(init.headers).get('authorization'),
    body: JSON.parse(init.body as string),
  };
}

beforeEach(() => {
  process.env['RESEND_API_KEY'] = 're_test_key';
  process.env['RESEND_FROM_EMAIL'] = 'Sender <sender@example.test>';
  process.env['RESEND_REPLY_TO'] = 'support@example.test';
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = originalFetch;
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

describe('sendEmail through the Resend SDK', () => {
  it('posts the message with the configured reply-to', async () => {
    const fetchMock = answer(200, { id: 'msg-1' });

    const result = await loadSender()(
      'trader@example.test',
      'Subject line',
      '<p>Hello</p>'
    );

    expect(result).toEqual({ success: true, messageId: 'msg-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentRequest(fetchMock)).toEqual({
      url: 'https://api.resend.com/emails',
      method: 'POST',
      authorization: 'Bearer re_test_key',
      body: {
        from: 'Sender <sender@example.test>',
        to: 'trader@example.test',
        subject: 'Subject line',
        html: '<p>Hello</p>',
        reply_to: 'support@example.test',
      },
    });
  });

  it('posts the reply-to the caller gives instead of the configured one', async () => {
    const fetchMock = answer(200, { id: 'msg-2' });

    await loadSender()('support@example.test', 'Question', '<p>?</p>', {
      replyTo: 'trader@example.test',
    });

    expect(sentRequest(fetchMock).body.reply_to).toBe('trader@example.test');
  });

  it('reports a refusal from the API as a failed send', async () => {
    answer(422, {
      statusCode: 422,
      name: 'validation_error',
      message: 'The from address is not verified.',
    });

    const result = await loadSender()('a@example.test', 'S', '<p>x</p>');

    expect(result).toEqual({
      success: false,
      error: 'The from address is not verified.',
    });
  });

  it('reports a network failure as a failed send, without throwing', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new Error('network down')) as unknown as typeof fetch;

    const result = await loadSender()('a@example.test', 'S', '<p>x</p>');

    expect(result.success).toBe(false);
    expect(result.error).toEqual(expect.any(String));
  });
});
