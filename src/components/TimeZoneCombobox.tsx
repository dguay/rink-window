import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import {
  createTimeZoneOption,
  getTimeZoneCatalog,
  searchTimeZones,
  type TimeZoneGroup,
  type TimeZoneOption,
} from '../lib/time';

interface TimeZoneComboboxProps {
  value: string;
  detectedTimeZone: string;
  onChange: (nextTimeZone: string) => void;
}

interface OptionSection {
  id: string;
  label: string;
  options: TimeZoneOption[];
}

const CURATED_GROUP_ORDER: readonly TimeZoneGroup[] = [
  'North America',
  'Europe',
  'Global',
];

function toOptionDomId(baseId: string, tzId: string): string {
  const safe = tzId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${baseId}-opt-${safe}`;
}

function shouldShowAbbrBadge(option: TimeZoneOption): boolean {
  if (!option.abbr) return false;
  if (/^(GMT|UTC)[+-]/.test(option.abbr)) return false;
  return true;
}

export function TimeZoneCombobox({
  value,
  detectedTimeZone,
  onChange,
}: TimeZoneComboboxProps) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const catalog = useMemo(() => getTimeZoneCatalog(), []);

  const allOptions = useMemo(() => {
    const known = new Set(catalog.map((opt) => opt.id));
    const extras: TimeZoneOption[] = [];
    if (value && !known.has(value)) {
      known.add(value);
      extras.push(createTimeZoneOption(value));
    }
    if (detectedTimeZone && !known.has(detectedTimeZone)) {
      known.add(detectedTimeZone);
      extras.push(createTimeZoneOption(detectedTimeZone));
    }
    return extras.length > 0 ? [...extras, ...catalog] : catalog;
  }, [catalog, detectedTimeZone, value]);

  const optionById = useMemo(() => {
    const map = new Map<string, TimeZoneOption>();
    for (const opt of allOptions) {
      map.set(opt.id, opt);
    }
    return map;
  }, [allOptions]);

  const selectedOption = useMemo(
    () => optionById.get(value) ?? createTimeZoneOption(value),
    [optionById, value]
  );

  const displayValue = useMemo(() => {
    if (selectedOption.isCurated) {
      return selectedOption.label;
    }
    return `${selectedOption.city} (${selectedOption.compactOffsetLabel})`;
  }, [selectedOption]);

  const trimmedQuery = query.trim();

  const sections = useMemo<OptionSection[]>(() => {
    if (trimmedQuery.length > 0) {
      const matches = searchTimeZones(allOptions, trimmedQuery);
      if (matches.length === 0) return [];
      return [
        {
          id: 'search-results',
          label: 'Search results',
          options: matches,
        },
      ];
    }

    const result: OptionSection[] = [];
    const seen = new Set<string>();

    const detectedItems: TimeZoneOption[] = [];
    const selectedOpt = optionById.get(value);
    if (selectedOpt && !selectedOpt.isCurated) {
      detectedItems.push(selectedOpt);
      seen.add(selectedOpt.id);
    }
    const detectedOpt = optionById.get(detectedTimeZone);
    if (detectedOpt && !detectedOpt.isCurated && !seen.has(detectedOpt.id)) {
      detectedItems.push(detectedOpt);
      seen.add(detectedOpt.id);
    }
    if (detectedItems.length > 0) {
      result.push({
        id: 'detected',
        label: 'Detected and current',
        options: detectedItems,
      });
    }

    for (const group of CURATED_GROUP_ORDER) {
      const groupOpts = allOptions.filter(
        (opt) => opt.isCurated && opt.group === group && !seen.has(opt.id)
      );
      if (groupOpts.length > 0) {
        for (const opt of groupOpts) seen.add(opt.id);
        result.push({
          id: `curated-${group.toLowerCase().replace(/\s+/g, '-')}`,
          label: group,
          options: groupOpts,
        });
      }
    }

    const remaining = allOptions.filter((opt) => !seen.has(opt.id));
    if (remaining.length > 0) {
      result.push({
        id: 'all-iana',
        label: `All IANA timezones (${remaining.length})`,
        options: remaining,
      });
    }

    return result;
  }, [allOptions, detectedTimeZone, optionById, trimmedQuery, value]);

  const flatOptions = useMemo(
    () => sections.flatMap((section) => section.options),
    [sections]
  );

  const clampedActiveIndex =
    flatOptions.length === 0
      ? -1
      : Math.max(0, Math.min(activeIndex, flatOptions.length - 1));
  const activeOption =
    clampedActiveIndex >= 0 ? flatOptions[clampedActiveIndex] : null;
  const activeOptionDomId =
    isOpen && activeOption ? toOptionDomId(baseId, activeOption.id) : undefined;

  const openCombobox = useCallback(
    (initialQuery = '') => {
      setIsOpen(true);
      setQuery(initialQuery);
      if (initialQuery === '') {
        const selectedIdx = flatOptions.findIndex((opt) => opt.id === value);
        setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
      } else {
        setActiveIndex(0);
      }
    },
    [flatOptions, value]
  );

  const closeCombobox = useCallback(() => {
    setIsOpen(false);
    setQuery('');
  }, []);

  const selectOption = useCallback(
    (tzId: string) => {
      onChange(tzId);
      setIsOpen(false);
      setQuery('');
      inputRef.current?.focus();
    },
    [onChange]
  );

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        closeCombobox();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [closeCombobox, isOpen]);

  useEffect(() => {
    if (!isOpen || !activeOptionDomId) return;
    const activeEl = document.getElementById(activeOptionDomId);
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeOptionDomId, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        const selectedIdx = flatOptions.findIndex((opt) => opt.id === value);
        setIsOpen(true);
        setQuery('');
        setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
        return;
      }
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        const selectedIdx = flatOptions.findIndex((opt) => opt.id === value);
        setIsOpen(true);
        setQuery('');
        setActiveIndex(
          selectedIdx >= 0 ? selectedIdx : Math.max(0, flatOptions.length - 1)
        );
        return;
      }
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + flatOptions.length) % flatOptions.length);
      }
      return;
    }

    if (e.key === 'Enter') {
      if (isOpen) {
        e.preventDefault();
        if (activeOption) {
          selectOption(activeOption.id);
        }
      } else {
        e.preventDefault();
        openCombobox('');
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeCombobox();
      }
      return;
    }

    if (e.key === 'Tab') {
      if (isOpen) {
        closeCombobox();
      }
      return;
    }

    if (!isOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'Backspace') {
        e.preventDefault();
        openCombobox('');
      } else if (e.key.length === 1) {
        e.preventDefault();
        openCombobox(e.key);
      }
    }
  };

  let runningIndex = 0;

  return (
    <div
      ref={containerRef}
      className="tz-picker tz-combobox"
      data-open={isOpen ? 'true' : 'false'}
    >
      {isOpen ? (
        <Search size={15} className="tz-globe" aria-hidden="true" />
      ) : (
        <Globe size={15} className="tz-globe" aria-hidden="true" />
      )}
      <input
        ref={inputRef}
        type="text"
        className="tz-select tz-combobox-input"
        data-testid="timezone-combobox"
        data-value={value}
        role="combobox"
        aria-label="Local timezone"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={activeOptionDomId}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={isOpen ? query : displayValue}
        placeholder={isOpen ? 'Search timezone or offset' : undefined}
        onClick={() => {
          if (!isOpen) {
            openCombobox('');
          }
        }}
        onChange={(e) => {
          const nextQuery = e.target.value;
          if (!isOpen) {
            setIsOpen(true);
          }
          setQuery(nextQuery);
          setActiveIndex(0);
        }}
        onKeyDown={handleKeyDown}
      />

      {isOpen && query.length > 0 && (
        <button
          type="button"
          className="tz-clear-btn"
          data-testid="timezone-search-clear"
          tabIndex={-1}
          aria-label="Clear timezone search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuery('');
            setActiveIndex(0);
            inputRef.current?.focus();
          }}
        >
          <X size={13} aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        className="tz-toggle-btn"
        data-testid="timezone-toggle-btn"
        tabIndex={-1}
        aria-label={isOpen ? 'Close timezone list' : 'Open timezone list'}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (isOpen) {
            closeCombobox();
          } else {
            openCombobox('');
            inputRef.current?.focus();
          }
        }}
      >
        <ChevronDown
          size={14}
          className="tz-chevron"
          data-open={isOpen ? 'true' : 'false'}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          className="tz-listbox-popover"
          data-testid="timezone-popover"
        >
          <div className="tz-popover-meta">
            <span>
              {trimmedQuery
                ? `${flatOptions.length} ${flatOptions.length === 1 ? 'result' : 'results'}`
                : `12 pinned presets, ${allOptions.length} total zones`}
            </span>
            <span className="tz-popover-hint">Arrow keys and Enter</span>
          </div>

          <div
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            aria-label="Available timezones"
            className="tz-listbox"
            data-testid="timezone-listbox"
          >
            {sections.length === 0 ? (
              <div className="tz-empty-state" data-testid="timezone-empty-state">
                No matching timezones found. Try a city, region, abbreviation, or UTC offset.
              </div>
            ) : (
              sections.map((section) => {
                const headingId = `${baseId}-group-${section.id}`;
                return (
                  <div
                    key={section.id}
                    role="group"
                    aria-labelledby={headingId}
                    className="tz-group"
                  >
                    <div
                      id={headingId}
                      className="tz-group-heading"
                      role="presentation"
                    >
                      {section.label}
                    </div>
                    {section.options.map((opt) => {
                      const idx = runningIndex;
                      runningIndex += 1;
                      const isActive = idx === clampedActiveIndex;
                      const isSelected = opt.id === value;
                      const isLocal = opt.id === detectedTimeZone && !opt.isCurated;
                      const showAbbr = shouldShowAbbrBadge(opt);
                      const hasDescriptiveLongName =
                        Boolean(opt.longName) && !/^(GMT|UTC)[+-]/.test(opt.longName);
                      const secondaryText = hasDescriptiveLongName
                        ? `${opt.id} (${opt.longName})`
                        : opt.id;

                      return (
                        <div
                          key={opt.id}
                          id={toOptionDomId(baseId, opt.id)}
                          role="option"
                          aria-selected={isSelected}
                          data-active={isActive ? 'true' : 'false'}
                          data-selected={isSelected ? 'true' : 'false'}
                          data-tz-id={opt.id}
                          className="tz-option"
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => selectOption(opt.id)}
                        >
                          <span className="tz-option-main">
                            <span className="tz-option-title-row">
                              <span className="tz-option-label">
                                {isLocal ? `Local (${opt.city})` : opt.label}
                              </span>
                              {isSelected && (
                                <Check
                                  size={13}
                                  className="tz-option-check"
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                            <span className="tz-option-sub">{secondaryText}</span>
                          </span>
                          <span className="tz-option-badges tabular">
                            {showAbbr && (
                              <span className="tz-option-abbr">{opt.abbr}</span>
                            )}
                            <span className="tz-option-offset">{opt.offsetLabel}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
