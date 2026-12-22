import './play.css';
import { DayRail } from './components/DayRail';
import { PlayHeader } from './components/PlayHeader';
import { PLAY_COPY } from './copy';
import { usePlaySession } from './lib/usePlaySession';

/** Bump when a seed or the duel payload changes: links from an older version open as a plain day. */
const GAME_VERSION = 1;

export default function PlayPage() {
  const session = usePlaySession(GAME_VERSION);
  return (
    <div className="play-shell">
      <PlayHeader
        title={PLAY_COPY.name}
        streak={session.streak}
        theme={session.theme}
        onToggleTheme={session.toggleTheme}
      />
      <DayRail
        activeDateKey={session.day.dateKey}
        record={session.record}
        onSelect={session.selectDay}
      />
      <main data-testid="play-main">{session.day.label}</main>
    </div>
  );
}
