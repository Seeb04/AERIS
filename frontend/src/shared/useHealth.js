import { useEffect, useState } from 'react';

import { api } from './api.js';

export function useHealth() {
  const [state, setState] = useState({ status: 'checking', database: null });

  useEffect(() => {
    let active = true;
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
    return () => {
      active = false;
    };
  }, []);

  return state;
}
