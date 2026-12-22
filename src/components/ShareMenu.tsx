import { useEffect, useRef, useState } from 'react';
import { Check, Link2, ListOrdered, Share2 } from 'lucide-react';

type CopyResult = 'copied' | 'fallback';

interface ShareMenuProps {
  /** Games the text plan would list. With none, only the link is offered. */
  gameCount: number;
  onCopyLink: () => Promise<CopyResult>;
  onCopyPlan: () => Promise<CopyResult>;
}

const COPIED_DWELL_MS = 2200;

export function ShareMenu({ gameCount, onCopyLink, onCopyPlan }: ShareMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<'link' | 'plan' | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const focusLastRef = useRef(false);
  const resetTimerRef = useRef<number | undefined>(undefined);

  const getItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);

  useEffect(() => () => window.clearTimeout(resetTimerRef.current), []);

  useEffect(() => {
    if (!open) return;
    getItems()
      .at(focusLastRef.current ? -1 : 0)
      ?.focus();
    const handlePointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const openMenu = (focusLast = false) => {
    focusLastRef.current = focusLast;
    setOpen(true);
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const items = getItems();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[next]?.focus();
  };

  const handleCopy = async (kind: 'link' | 'plan') => {
    setOpen(false);
    triggerRef.current?.focus();
    const result = await (kind === 'link' ? onCopyLink() : onCopyPlan());
    window.clearTimeout(resetTimerRef.current);
    setCopied(result === 'copied' ? kind : null);
    resetTimerRef.current = window.setTimeout(() => setCopied(null), COPIED_DWELL_MS);
  };

  return (
    <div className="share-menu-anchor" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="ghost-action-btn"
        data-testid="share-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'share-menu' : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          openMenu(e.key === 'ArrowUp');
        }}
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Share2 size={14} aria-hidden="true" />}
        <span>{copied === 'link' ? 'Link copied' : copied === 'plan' ? 'Plan copied' : 'Share'}</span>
      </button>

      {open && (
        <div
          ref={menuRef}
          id="share-menu"
          className="share-menu"
          role="menu"
          aria-label="Share"
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="share-menu-item"
            data-testid="share-copy-link"
            aria-labelledby="share-link-label"
            aria-describedby="share-link-hint"
            onClick={() => handleCopy('link')}
          >
            <Link2 size={16} aria-hidden="true" />
            <span id="share-link-label">Copy link</span>
            <span id="share-link-hint" className="share-menu-hint">
              Opens this day and window
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="share-menu-item"
            data-testid="share-copy-plan"
            aria-labelledby="share-plan-label"
            aria-describedby="share-plan-hint"
            disabled={gameCount === 0}
            onClick={() => handleCopy('plan')}
          >
            <ListOrdered size={16} aria-hidden="true" />
            <span id="share-plan-label">Copy text plan</span>
            <span id="share-plan-hint" className="share-menu-hint">
              {gameCount === 0
                ? 'No games in this window yet'
                : `${gameCount} ${gameCount === 1 ? 'game' : 'games'} with times and venues`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
