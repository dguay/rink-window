import { useEffect, useId, useRef, useState } from 'react';
import { copyTextToClipboard } from '../../lib/share';

interface CopyButtonProps {
  label: string;
  /** Read at click time, so the text always matches the current result. */
  getText: () => string;
  testId: string;
  className?: string;
}

/** Copies text; when the browser refuses, shows the text selected and ready to copy by hand. */
export function CopyButton({ label, getText, testId, className = 'play-btn' }: CopyButtonProps) {
  const [state, setState] = useState<{ kind: 'idle' | 'copied' } | { kind: 'manual'; text: string }>({
    kind: 'idle',
  });
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();

  useEffect(() => {
    if (state.kind === 'manual') areaRef.current?.select();
    if (state.kind !== 'copied') return;
    const timer = window.setTimeout(() => setState({ kind: 'idle' }), 2400);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    const text = getText();
    const result = await copyTextToClipboard(text);
    setState(result === 'copied' ? { kind: 'copied' } : { kind: 'manual', text });
  };

  return (
    <>
      <button type="button" className={className} data-testid={testId} onClick={copy}>
        {state.kind === 'copied' ? 'Copied' : label}
      </button>
      <span className="skip-link" role="status">
        {state.kind === 'copied' ? 'Copied to the clipboard' : ''}
      </span>
      {state.kind === 'manual' && (
        <div className="play-manual-copy" data-testid={`${testId}-manual`}>
          <p id={hintId}>Your browser blocked copying. Select this text and copy it.</p>
          <textarea
            ref={areaRef}
            readOnly
            rows={Math.min(10, state.text.split('\n').length + 1)}
            aria-labelledby={hintId}
            value={state.text}
            onFocus={(event) => event.currentTarget.select()}
          />
          <button type="button" className="play-btn" onClick={() => setState({ kind: 'idle' })}>
            Close
          </button>
        </div>
      )}
    </>
  );
}
