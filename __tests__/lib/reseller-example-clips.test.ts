import {
  EXAMPLE_CLIPS,
  availableClips,
  clipFor,
} from '@/lib/reseller/example-clips';

const published = [
  { language: 'en', label: 'English', videoId: 'aaaaaaaaaaa' },
  { language: 'th', label: 'ไทย', videoId: 'bbbbbbbbbbb' },
];

describe('reseller example clips', () => {
  it('lists the five languages of episode 1', () => {
    expect(EXAMPLE_CLIPS.map((clip) => clip.language)).toEqual([
      'en',
      'ar',
      'ms-MY',
      'th',
      'vi',
    ]);
  });

  it('keeps only the clips with a recognisable YouTube link', () => {
    expect(
      availableClips([
        {
          language: 'en',
          label: 'English',
          youtubeUrl: 'https://youtube.com/shorts/aaaaaaaaaaa?feature=share',
        },
        {
          language: 'th',
          label: 'ไทย',
          youtubeUrl: 'https://youtu.be/bbbbbbbbbbb',
        },
        { language: 'vi', label: 'Tiếng Việt', youtubeUrl: '' },
        { language: 'ar', label: 'العربية', youtubeUrl: 'https://example.com' },
      ])
    ).toEqual(published);
  });

  it("picks the visitor's language, then English, then the first clip", () => {
    expect(clipFor(published, 'th')?.videoId).toBe('bbbbbbbbbbb');
    expect(clipFor(published, 'de')?.videoId).toBe('aaaaaaaaaaa');
    expect(clipFor(published.slice(1), 'de')?.videoId).toBe('bbbbbbbbbbb');
    expect(clipFor([], 'th')).toBeUndefined();
  });
});
