import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useResource } from '../src/shared/useResource.js';

function Probe({ fetcher }) {
  const { status, data } = useResource(fetcher, [fetcher]);
  return <div>{status === 'loading' && !data ? 'loading' : `data:${data}`}</div>;
}

describe('useResource', () => {
  it('silently refetches on focus without clearing the loaded data', async () => {
    let calls = 0;
    const fetcher = vi.fn(async () => {
      calls += 1;
      return `v${calls}`;
    });

    render(<Probe fetcher={fetcher} />);
    expect(await screen.findByText('data:v1')).toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Focus right after a load is throttled.
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    const baseNow = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(baseNow + 6000);
    try {
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(await screen.findByText('data:v2')).toBeTruthy();
      expect(screen.queryByText('loading')).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });
});
