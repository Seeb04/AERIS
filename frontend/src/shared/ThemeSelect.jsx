import { useEffect, useId, useRef, useState } from 'react';

import { THEMES, useTheme } from './theme.js';

function ChevronIcon() {
  return (
    <svg className="theme-select-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6.5 9.5 12 15l5.5-5.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="theme-select-check" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="m5 12.5 4.3 4.3L19 7" />
    </svg>
  );
}

export default function ThemeSelect({ className = '' }) {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const listId = useId();
  const current = THEMES.find((option) => option.id === theme) ?? THEMES[0];

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    menuRef.current?.querySelector('[aria-selected="true"]')?.focus();
    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const choose = (id) => {
    setTheme(id);
    close();
  };

  const handleMenuKeyDown = (event) => {
    const options = [...(menuRef.current?.querySelectorAll('[role="option"]') ?? [])];
    const index = options.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    let next = null;
    if (event.key === 'ArrowDown') {
      next = index < 0 ? 0 : (index + 1) % options.length;
    } else if (event.key === 'ArrowUp') {
      next = index <= 0 ? options.length - 1 : index - 1;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = options.length - 1;
    }
    if (next !== null) {
      event.preventDefault();
      options[next]?.focus();
    }
  };

  return (
    <div className={`theme-select ${className}`.trim()} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="theme-select-trigger"
        aria-label="Theme"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      >
        <span>{current.label}</span>
        <ChevronIcon />
      </button>
      <div
        id={listId}
        ref={menuRef}
        className={`theme-select-menu${open ? ' is-open' : ''}`}
        role="listbox"
        aria-label="Theme"
        onKeyDown={handleMenuKeyDown}
      >
        {THEMES.map((option) => (
          <button
            key={option.id}
            type="button"
            role="option"
            aria-selected={option.id === theme}
            className={`theme-select-option${option.id === theme ? ' is-selected' : ''}`}
            tabIndex={-1}
            onClick={() => choose(option.id)}
          >
            <span>{option.label}</span>
            {option.id === theme ? <CheckIcon /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}
