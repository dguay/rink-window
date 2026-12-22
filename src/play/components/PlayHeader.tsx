import { ArrowLeft, Moon, Sun } from 'lucide-react';
import type { PlayTheme } from '../lib/usePlaySession';

interface PlayHeaderProps {
  title: string;
  streak: number;
  theme: PlayTheme;
  onToggleTheme: () => void;
}

export function PlayHeader({ title, streak, theme, onToggleTheme }: PlayHeaderProps) {
  return (
    <header className="play-header">
      <a className="play-back" href="/" aria-label="Back to the schedule">
        <ArrowLeft size={20} aria-hidden="true" />
      </a>
      <h1 className="play-title">{title}</h1>
      <span className="play-streak tabular" data-testid="play-streak">
        {streak > 0 ? `${streak} day streak` : 'No streak yet'}
      </span>
      <button
        type="button"
        className="theme-btn"
        data-testid="theme-toggle"
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        onClick={onToggleTheme}
      >
        {theme === 'dark' ? (
          <Sun size={20} aria-hidden="true" />
        ) : (
          <Moon size={20} aria-hidden="true" />
        )}
      </button>
    </header>
  );
}
