'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import './select.css';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  lang?: string;
}

export function ModernSelect({
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  ariaLabel,
  id,
  icon,
  disabled = false,
  required = false,
  variant = 'default',
  inline = false,
  align = 'start',
  placement = 'auto',
  searchable,
  searchPlaceholder = 'Search…',
  className = '',
  compactLabel = false,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  icon?: ReactNode;
  disabled?: boolean;
  required?: boolean;
  variant?: 'default' | 'field' | 'pill';
  inline?: boolean;
  align?: 'start' | 'end';
  placement?: 'auto' | 'down' | 'up';
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
  compactLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [openUp, setOpenUp] = useState(placement === 'up');
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selected = options.find((o) => o.value === value);
  const showSearch = searchable ?? options.length > 9;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.hint && o.hint.toLowerCase().includes(q)) ||
        o.value.toLowerCase().includes(q),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    if (placement === 'auto' && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenUp(spaceBelow < 270 && spaceAbove > spaceBelow);
    } else {
      setOpenUp(placement === 'up');
    }

    const idx = options.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);

    if (showSearch) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }

    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, placement, showSearch, options, value]);

  function selectValue(next: string) {
    setOpen(false);
    if (next !== value) onChange(next);
    triggerRef.current?.focus();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        filtered.length ? (i <= 0 ? filtered.length - 1 : i - 1) : -1,
      );
    } else if (e.key === 'Enter') {
      if (activeIndex >= 0 && filtered[activeIndex]) {
        e.preventDefault();
        selectValue(filtered[activeIndex].value);
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  const classes = [
    'ui-select',
    variant === 'pill' ? 'pill-variant' : variant === 'field' ? 'field-variant' : '',
    inline ? 'inline-select' : '',
    open ? 'open' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={rootRef} className={classes}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        className="ui-select-trigger"
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
      >
        <span className="ui-select-leading">
          {icon}
          <span
            className={
              'ui-select-value' +
              (!selected ? ' placeholder' : '') +
              (compactLabel ? ' compact-hide-label' : '')
            }
          >
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown className="ui-select-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div
          className={
            'ui-select-menu' +
            (openUp ? ' up' : '') +
            (align === 'end' ? ' align-end' : '')
          }
        >
          {showSearch && (
            <div className="ui-select-search">
              <Search aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
              />
            </div>
          )}
          <div id={listId} role="listbox" className="ui-select-list">
            {filtered.length === 0 ? (
              <div className="ui-select-empty">No matches</div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={opt.value + '-' + idx}
                    type="button"
                    role="option"
                    lang={opt.lang}
                    aria-selected={isSelected}
                    className={
                      'ui-select-option' + (isHighlighted ? ' highlighted' : '')
                    }
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectValue(opt.value)}
                  >
                    <span className="ui-select-option-text">
                      <span>{opt.label}</span>
                      {opt.hint && <small>{opt.hint}</small>}
                    </span>
                    {isSelected && <Check className="ui-select-check" aria-hidden="true" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
