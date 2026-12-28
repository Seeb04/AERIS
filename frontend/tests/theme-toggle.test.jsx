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
  it('defaults to the blue dark theme when nothing is stored', () => {
    render(<ThemeSelect />);
    expect(screen.getByRole('combobox', { name: 'Theme' })).toHaveValue('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.mode).toBe('dark');
    expect(
      [...screen.getByRole('combobox', { name: 'Theme' }).options].map((option) => option.text),
    ).toEqual(['Dark', 'Light', 'Dark mode (legacy)']);
  });

  it('switches between the three themes and remembers the choice', () => {
    const { unmount } = render(<ThemeSelect />);
    const select = screen.getByRole('combobox', { name: 'Theme' });

    fireEvent.change(select, { target: { value: 'light' } });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.mode).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    unmount();
    render(<ThemeSelect />);
    const restored = screen.getByRole('combobox', { name: 'Theme' });
    expect(restored).toHaveValue('light');

    fireEvent.change(restored, { target: { value: 'legacy' } });
    expect(document.documentElement.dataset.theme).toBe('legacy');
    expect(document.documentElement.dataset.mode).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('legacy');

    fireEvent.change(restored, { target: { value: 'dark' } });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});
