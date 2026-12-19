import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';

interface ImportGuideItem {
  id: 'apple' | 'google' | 'outlook';
  client: string;
  singleStep: string;
  bundleStep: string;
}

const IMPORT_GUIDES: readonly ImportGuideItem[] = [
  {
    id: 'apple',
    client: 'Apple Calendar',
    singleStep:
      'Open the downloaded .ics file on Mac, iPhone, or iPad, then choose the calendar to save it to.',
    bundleStep:
      'Multi-game .ics files add every selected puck drop and your reminder lead time in one step.',
  },
  {
    id: 'google',
    client: 'Google Calendar',
    singleStep:
      'Use the Google link on a game card for one game.',
    bundleStep:
      'For multi-game .ics files, open Google Calendar on desktop, open Settings, choose Import and export, and upload the file.',
  },
  {
    id: 'outlook',
    client: 'Outlook',
    singleStep:
      'Use the Outlook link on a game card to open Outlook Web directly.',
    bundleStep:
      'For multi-game .ics files, open Outlook Calendar, choose Add calendar, select Upload from file, and choose your .ics download.',
  },
];

export function CalendarImportHelpList({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={compact ? 'import-help-grid import-help-grid-compact' : 'import-help-grid'}
      data-testid={compact ? 'builder-import-help-list' : 'import-help-list'}
    >
      {IMPORT_GUIDES.map((guide) => (
        <div key={guide.id} className="import-help-card" data-client={guide.id}>
          <h4 className="import-help-client">{guide.client}</h4>
          <p className="import-help-copy">{guide.singleStep}</p>
          <p className="import-help-copy">{guide.bundleStep}</p>
        </div>
      ))}
    </div>
  );
}

interface CalendarImportHelpPanelProps {
  onClose: () => void;
  restoreFocusTo?: HTMLElement | null;
}

export function CalendarImportHelpPanel({
  onClose,
  restoreFocusTo,
}: CalendarImportHelpPanelProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  const restoreFocusToRef = useRef(restoreFocusTo);
  onCloseRef.current = onClose;
  restoreFocusToRef.current = restoreFocusTo;

  useEffect(() => {
    closeBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        restoreFocusToRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <motion.div
      id="calendar-import-help"
      className="import-help-panel"
      data-testid="calendar-import-help"
      role="region"
      aria-labelledby="calendar-import-help-title"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.14 }}
    >
      <div className="import-help-header">
        <div>
          <h3 id="calendar-import-help-title" className="import-help-title">
            Calendar Import Help
          </h3>
          <p className="import-help-subtitle">
            All .ics files use exact UTC puck drop times and convert automatically to your calendar timezone.
          </p>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          className="help-close-btn"
          data-testid="import-help-close"
          aria-label="Close calendar import help"
          onClick={() => {
            onClose();
            restoreFocusTo?.focus();
          }}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <CalendarImportHelpList />
    </motion.div>
  );
}
