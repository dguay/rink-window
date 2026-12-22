import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { LucideIcon } from 'lucide-react';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Current value or scope, shown quietly at the end of the item. */
  hint?: string;
  /** Opens in a new tab. Without it the item is a button. */
  href?: string;
  disabled?: boolean;
  testId?: string;
  onSelect: () => void;
}

interface ActionMenuProps {
  /** Accessible name of the trigger and its menu; it must start with the visible label. */
  name: string;
  items: readonly ActionMenuItem[];
  className: string;
  align?: 'start' | 'end';
  testId?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  confirmed?: boolean;
  children: ReactNode;
}

const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 4;

/**
 * Button with a popup menu. The menu is portaled to `<body>` and placed against the viewport,
 * so neither the next row nor a screen edge can clip it.
 */
export function ActionMenu({
  name,
  items,
  className,
  align = 'start',
  testId,
  triggerRef,
  confirmed,
  children,
}: ActionMenuProps) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  /** Which item takes focus, or `null` while closed. */
  const [openAt, setOpenAt] = useState<'first' | 'last' | null>(null);
  const isOpen = openAt !== null;

  const getItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  const closeToTrigger = () => {
    flushSync(() => setOpenAt(null));
    buttonRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!openAt) return;
    const place = () => {
      const button = buttonRef.current;
      const menu = menuRef.current;
      if (!button || !menu) return;
      const anchor = button.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;
      if (anchor.bottom < 0 || anchor.top > viewportHeight) {
        setOpenAt(null);
        return;
      }
      const { offsetWidth: width, offsetHeight: height } = menu;
      const left = align === 'end' ? anchor.right - width : anchor.left;
      const below = anchor.bottom + TRIGGER_GAP;
      const fitsBelow = below + height + VIEWPORT_MARGIN <= viewportHeight;
      const top = fitsBelow ? below : anchor.top - TRIGGER_GAP - height;
      const clamp = (value: number, max: number) =>
        Math.max(VIEWPORT_MARGIN, Math.min(value, max - VIEWPORT_MARGIN));
      menu.style.left = `${clamp(left, viewportWidth - width)}px`;
      menu.style.top = `${clamp(top, viewportHeight - height)}px`;
    };
    place();
    getItems().at(openAt === 'first' ? 0 : -1)?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [openAt, align]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpenAt(null);
      // Focus stays with whatever was clicked, or comes back here if that takes no focus.
      window.requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          buttonRef.current?.focus({ preventScroll: true });
        }
      });
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  const handleMenuKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Tab') {
      // Tab continues from the trigger, as if the menu had never taken focus.
      closeToTrigger();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeToTrigger();
      return;
    }
    if (e.key === ' ' && document.activeElement instanceof HTMLAnchorElement) {
      e.preventDefault();
      document.activeElement.click();
      return;
    }
    const options = getItems();
    const index = options.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (e.key === 'ArrowDown') next = (index + 1) % options.length;
    else if (e.key === 'ArrowUp') next = index <= 0 ? options.length - 1 : index - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    else return;
    e.preventDefault();
    options[next].focus();
  };

  return (
    <>
      <button
        ref={(el) => {
          buttonRef.current = el;
          if (typeof triggerRef === 'function') triggerRef(el);
          else if (triggerRef) triggerRef.current = el;
        }}
        type="button"
        className={className}
        data-testid={testId}
        data-confirmed={confirmed}
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setOpenAt(isOpen ? null : 'first')}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          setOpenAt(e.key === 'ArrowDown' ? 'first' : 'last');
        }}
      >
        {children}
      </button>
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            className="action-menu"
            role="menu"
            aria-label={name}
            onKeyDown={handleMenuKeyDown}
          >
            {items.map(({ id, label, icon: Icon, hint, href, disabled, testId, onSelect }) => {
              const content = (
                <>
                  <Icon size={16} aria-hidden="true" />
                  <span>{label}</span>
                  {hint && <span className="action-menu-hint tabular">{hint}</span>}
                </>
              );
              const shared = {
                className: 'action-menu-item',
                role: 'menuitem',
                tabIndex: -1,
                'data-testid': testId,
              };
              return href ? (
                <a
                  key={id}
                  {...shared}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    onSelect();
                    // The link must still be in the page when the browser follows it.
                    window.setTimeout(closeToTrigger, 0);
                  }}
                >
                  {content}
                </a>
              ) : (
                <button
                  key={id}
                  {...shared}
                  type="button"
                  aria-disabled={disabled || undefined}
                  onClick={() => {
                    if (disabled) return;
                    closeToTrigger();
                    onSelect();
                  }}
                >
                  {content}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
