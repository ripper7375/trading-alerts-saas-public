/**
 * Server-renders a tree with React's real renderer, then hydrates its
 * <Suspense> content AFTER the rest of the page has mounted and run its
 * effects, as happens to a boundary whose HTML or code arrives late.
 */
import React, { use } from 'react';
import { act } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
// The `.node` build: jsdom's default (browser) build needs MessageChannel.
import { renderToString } from 'react-dom/server.node';

/** Holds the boundary dehydrated on the client until `wait` resolves. */
function Gate({ wait }: { wait?: Promise<void> }): null {
  if (wait) use(wait);
  return null;
}

export interface LateHydration {
  container: HTMLDivElement;
  serverHtml: string;
  /** Hydration mismatches and the like, as React reports them. */
  errors: string[];
  unmount: () => void;
}

/** `page` must place `gate` inside the <Suspense> boundary under test. */
export async function serverThenLateHydrate(
  page: (gate: React.ReactElement) => React.ReactElement
): Promise<LateHydration> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  container.innerHTML = renderToString(page(<Gate />));
  const serverHtml = container.innerHTML;

  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const errors: string[] = [];
  let root!: Root;

  await act(async () => {
    root = hydrateRoot(container, page(<Gate wait={wait} />), {
      onRecoverableError: (error) => errors.push(String(error)),
    });
  });
  // The page's effects have run; the boundary has not hydrated yet.
  await act(async () => {
    release();
    await wait;
  });

  return {
    container,
    serverHtml,
    errors,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}
