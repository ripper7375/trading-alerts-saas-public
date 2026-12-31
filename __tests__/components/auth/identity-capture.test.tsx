/**
 * Order UB-5a: the sign-up and sign-in pages send the browser digest, and only while the setting is
 * on. With the setting off there is no script on the page and so no call.
 *
 * @module __tests__/components/auth/identity-capture.test
 */

import { render, waitFor } from '@testing-library/react';

const mockDigest = jest.fn();
jest.mock('@/lib/sample-code/device-traits-client', () => ({
  deviceTraitsDigest: () => mockDigest(),
}));

const mockOn = jest.fn();
jest.mock('@/lib/identity/setting', () => ({
  isIdentityCaptureOn: () => mockOn(),
}));

jest.mock('next/server', () => ({
  connection: jest.fn(async () => undefined),
}));

import LoginLayout from '@/app/(auth)/login/layout';
import RegisterLayout from '@/app/(auth)/register/layout';
import { IdentityCapture } from '@/components/auth/identity-capture';
import { IdentityCaptureGate } from '@/components/auth/identity-capture-gate';

const DIGEST = 'ef'.repeat(32);
const mockFetch = jest.fn();

beforeEach(() => {
  mockDigest.mockReset().mockResolvedValue(DIGEST);
  mockFetch.mockReset().mockResolvedValue({ ok: true, status: 204 });
  global.fetch = mockFetch as never;
});

const sent = (): unknown => JSON.parse(mockFetch.mock.calls[0][1].body);

describe('IdentityCapture', () => {
  it('sends the digest to the device route and draws nothing', async () => {
    const { container } = render(<IdentityCapture />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/auth/device',
      expect.objectContaining({ method: 'POST', keepalive: true })
    );
    expect(sent()).toEqual({ digest: DIGEST });
    expect(container).toBeEmptyDOMElement();
  });

  it('still asks for the cookie when the browser cannot hash', async () => {
    mockDigest.mockResolvedValue(null);

    render(<IdentityCapture />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual({});
  });

  it('keeps a failure to itself', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));

    render(<IdentityCapture />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  });
});

describe('IdentityCaptureGate', () => {
  it('puts the script on the page while the setting is on', async () => {
    mockOn.mockResolvedValue(true);

    const element = await IdentityCaptureGate();

    expect(element?.type).toBe(IdentityCapture);
  });

  it('puts nothing on the page while the setting is off', async () => {
    mockOn.mockResolvedValue(false);

    await expect(IdentityCaptureGate()).resolves.toBeNull();
  });
});

describe.each([
  ['sign-in', LoginLayout],
  ['sign-up', RegisterLayout],
])('the %s page', (_name, Layout) => {
  it('carries the gate next to the page, without holding the page back', () => {
    const element = Layout({ children: <p>page</p> });
    const [children, suspense] = element.props.children;

    expect(children.props.children).toBe('page');
    expect(suspense.props.fallback).toBeNull();
    expect(suspense.props.children.type).toBe(IdentityCaptureGate);
  });
});
