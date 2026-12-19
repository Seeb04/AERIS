import { useEffect, useState } from 'react';

import { api } from './api.js';

export function useHealth() {
  const [state, setState] = useState({ status: 'checking', database: null });

  useEffect(() => {
    let active = true;
    const check = () =>
      api
        .health()
        .then((data) => {
          if (active) {
            setState({ status: 'online', database: data.database });
          }
        })
        .catch(() => {
          if (active) {
            setState({ status: 'offline', database: null });
          }
        });
    check();
    const timer = setInterval(check, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return state;
}
