import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import ThemeToggle from '../src/shared/ThemeToggle.jsx';
import { THEME_STORAGE_KEY } from '../src/shared/theme.js';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.dataset.theme = 'light';
});

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.dataset.theme = 'light';
});

describe('theme toggle', () => {
  it('switches between light and dark and remembers the choice', () => {
    const { unmount } = render(<ThemeToggle />);

    expect(screen.getByText('Light')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByText('Dark')).toBeInTheDocument();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    unmount();
    render(<ThemeToggle />);
    expect(screen.getByText('Dark')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
