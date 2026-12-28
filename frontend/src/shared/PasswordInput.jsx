import { useState } from 'react';

export default function PasswordInput({ id, className = 'field', ...rest }) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-input">
      <input
        {...rest}
        id={id}
        className={className}
        type={visible ? 'text' : 'password'}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? 'Hide characters' : 'Show characters'}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </span>
  );
}
