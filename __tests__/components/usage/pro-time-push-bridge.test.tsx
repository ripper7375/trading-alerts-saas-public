import { render } from '@testing-library/react';

const mockUseRealtimeSocket = jest.fn();
jest.mock('@/hooks/use-realtime-socket', () => ({
  useRealtimeSocket: (...args: unknown[]) => mockUseRealtimeSocket(...args),
}));

import { ProTimePushBridge } from '@/components/usage/pro-time-push-bridge';

describe('ProTimePushBridge', () => {
  beforeEach(() => {
    mockUseRealtimeSocket.mockReset();
  });

  it('opens the realtime socket once, with a callback that calls onSignal', () => {
    const onSignal = jest.fn();
    render(<ProTimePushBridge onSignal={onSignal} />);

    expect(mockUseRealtimeSocket).toHaveBeenCalledTimes(1);
    const options = mockUseRealtimeSocket.mock.calls[0]?.[0] as {
      onProTimeChanged: () => void;
    };
    expect(onSignal).not.toHaveBeenCalled();
    options.onProTimeChanged();
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it('renders nothing', () => {
    const { container } = render(<ProTimePushBridge onSignal={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
