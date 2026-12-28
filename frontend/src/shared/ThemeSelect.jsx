import { THEMES, useTheme } from './theme.js';

export default function ThemeSelect({ className = '' }) {
  const { theme, setTheme } = useTheme();

  return (
    <select
      className={`theme-select ${className}`.trim()}
      aria-label="Theme"
      value={theme}
      onChange={(event) => setTheme(event.target.value)}
    >
      {THEMES.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
