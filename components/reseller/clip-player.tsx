'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { clipFor, type ExampleClip } from '@/lib/reseller/example-clips';
import { getYouTubeEmbedUrl } from '@/lib/tutorials/youtube';

interface ClipPlayerProps {
  clips: ExampleClip[];
  language: string;
  title: string;
  languageLabel: string;
}

/** One vertical YouTube player with a button for each language the clip exists in. */
export function ClipPlayer({
  clips,
  language,
  title,
  languageLabel,
}: ClipPlayerProps): React.ReactElement | null {
  const [chosen, setChosen] = useState(
    () => clipFor(clips, language)?.language
  );
  const current = clips.find((clip) => clip.language === chosen);

  if (!current) return null;

  return (
    <div className="flex flex-col items-center gap-6">
      <div
        role="group"
        aria-label={languageLabel}
        className="flex flex-wrap justify-center gap-2"
      >
        {clips.map((clip) => {
          const active = clip.language === current.language;
          return (
            <Button
              key={clip.language}
              type="button"
              variant="outline"
              lang={clip.language}
              aria-pressed={active}
              onClick={() => setChosen(clip.language)}
              className={
                active
                  ? 'border-amber-500 bg-amber-500 font-bold text-slate-950 hover:bg-amber-400 hover:text-slate-950 dark:border-amber-500 dark:bg-amber-500 dark:hover:bg-amber-400'
                  : 'font-semibold'
              }
            >
              {clip.label}
            </Button>
          );
        })}
      </div>

      {/* Remounted per clip: changing `src` in place would add a browser history entry. */}
      <iframe
        key={current.videoId}
        src={`${getYouTubeEmbedUrl(current.videoId)}?rel=0&playsinline=1`}
        title={title}
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        // Sized by the screen height too, so the whole vertical video fits on it.
        className="aspect-[9/16] w-full max-w-[clamp(16rem,42dvh,24rem)] rounded-2xl border border-border bg-black"
      />
    </div>
  );
}
