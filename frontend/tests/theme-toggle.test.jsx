import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import ThemeSelect from '../src/shared/ThemeSelect.jsx';
import { THEME_STORAGE_KEY } from '../src/shared/theme.js';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.dataset.theme = 'light';
  document.documentElement.dataset.mode = 'light';
});

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.dataset.mode = 'dark';
});

describe('theme select', () => {
  it('defaults to the blue dark theme and opens a listbox of the three themes', () => {
    render(<ThemeSelect />);
    const trigger = screen.getByRole('button', { name: 'Theme' });
    expect(trigger).toHaveTextContent('Dark');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.mode).toBe('dark');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['Dark', 'Light', 'Dark mode (legacy)']);
    expect(screen.getByRole('option', { name: 'Dark' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('switches between the three themes and remembers the choice', () => {
    const { unmount } = render(<ThemeSelect />);
    const trigger = screen.getByRole('button', { name: 'Theme' });

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.mode).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    unmount();
    render(<ThemeSelect />);
    const restored = screen.getByRole('button', { name: 'Theme' });
    expect(restored).toHaveTextContent('Light');

    fireEvent.click(restored);
    fireEvent.click(screen.getByRole('option', { name: 'Dark mode (legacy)' }));
    expect(document.documentElement.dataset.theme).toBe('legacy');
    expect(document.documentElement.dataset.mode).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('legacy');

    fireEvent.click(restored);
    fireEvent.click(screen.getByRole('option', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('supports arrow keys and Escape', () => {
    render(<ThemeSelect />);
    const trigger = screen.getByRole('button', { name: 'Theme' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const listbox = screen.getByRole('listbox', { name: 'Theme' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Dark' }));
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Light' }));
    fireEvent.keyDown(listbox, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });
});
