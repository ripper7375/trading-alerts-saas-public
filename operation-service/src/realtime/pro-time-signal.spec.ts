import {
  PRO_TIME_CHANGED_CHANNEL,
  PRO_TIME_CHANGED_EVENT,
  parseProTimeChanged,
  publishProTimeChanged,
} from './pro-time-signal';

describe('pro-time signal', () => {
  it('names the channel and the event', () => {
    expect(PRO_TIME_CHANGED_CHANNEL).toBe('pro-time:changed');
    expect(PRO_TIME_CHANGED_EVENT).toBe('pro_time_changed');
  });

  it('publishes exactly the user id on the channel', async () => {
    const redis = { publish: jest.fn().mockResolvedValue(1) };
    await publishProTimeChanged(redis, 'u1');
    expect(redis.publish).toHaveBeenCalledTimes(1);
    expect(redis.publish).toHaveBeenCalledWith(
      'pro-time:changed',
      '{"userId":"u1"}'
    );
  });

  describe('parseProTimeChanged', () => {
    it('accepts a good message and returns only the user id', () => {
      expect(parseProTimeChanged('{"userId":"u1"}')).toEqual({ userId: 'u1' });
      expect(parseProTimeChanged('{"userId":"u1","extra":true}')).toEqual({
        userId: 'u1',
      });
    });

    it.each([
      ['invalid JSON', 'nope'],
      ['null', 'null'],
      ['an array', '[]'],
      ['an empty object', '{}'],
      ['an empty user id', '{"userId":""}'],
      ['a numeric user id', '{"userId":42}'],
    ])('drops %s', (_name, raw) => {
      expect(parseProTimeChanged(raw)).toBeNull();
    });
  });
});
