import { Fragment, type ReactNode } from 'react';

/**
 * A translated sentence marks the part to stress with `**…**`; `render` draws
 * that part. The markers sit inside each translation, so word order stays the
 * translator's.
 */
export function MarkedText({
  text,
  render,
}: {
  text: string;
  render: (part: string) => ReactNode;
}): React.ReactElement {
  return (
    <>
      {text.split('**').map((part, index) => (
        <Fragment key={index}>{index % 2 === 1 ? render(part) : part}</Fragment>
      ))}
    </>
  );
}
