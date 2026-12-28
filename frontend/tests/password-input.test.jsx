import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import PasswordInput from '../src/shared/PasswordInput.jsx';

describe('PasswordInput', () => {
  it('reveals and hides the typed password without losing its value', () => {
    const onChange = vi.fn();
    render(<PasswordInput id="secret" value="hunter2" onChange={onChange} />);
    const input = document.getElementById('secret');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveValue('hunter2');

    const toggle = screen.getByRole('button', { name: 'Show characters' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);

    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('hunter2');
    expect(toggle).toHaveTextContent('Hide');
    expect(toggle).toHaveAttribute('aria-label', 'Hide characters');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveValue('hunter2');
  });
});
