/**
 * The example videos on the public `/reseller/clip` page: episode 1 in five languages, uploaded to
 * DavinTrade's YouTube channel as Unlisted. Paste each video's link (watch, youtu.be or shorts) into
 * `youtubeUrl`. A language without a link is left out, and until one has a link `/reseller` does not
 * offer the page.
 *
 * @module lib/reseller/example-clips
 */

import { extractYouTubeVideoId } from '@/lib/tutorials/youtube';

export interface ExampleClipSource {
  language: string;
  /** The language's own name, so it is never translated. */
  label: string;
  youtubeUrl: string;
}

export interface ExampleClip {
  language: string;
  label: string;
  videoId: string;
}

export const EXAMPLE_CLIPS: ExampleClipSource[] = [
  { language: 'en', label: 'English', youtubeUrl: '' },
  { language: 'ar', label: 'العربية', youtubeUrl: '' },
  { language: 'ms-MY', label: 'Bahasa Melayu', youtubeUrl: '' },
  { language: 'th', label: 'ไทย', youtubeUrl: '' },
  { language: 'vi', label: 'Tiếng Việt', youtubeUrl: '' },
];

export function availableClips(
  sources: ExampleClipSource[] = EXAMPLE_CLIPS
): ExampleClip[] {
  return sources.flatMap(({ language, label, youtubeUrl }) => {
    const videoId = extractYouTubeVideoId(youtubeUrl);
    return videoId ? [{ language, label, videoId }] : [];
  });
}

/** The visitor's language if there is a clip in it, else English, else the first clip. */
export function clipFor(
  clips: ExampleClip[],
  language: string
): ExampleClip | undefined {
  return (
    clips.find((clip) => clip.language === language) ??
    clips.find((clip) => clip.language === 'en') ??
    clips[0]
  );
}
