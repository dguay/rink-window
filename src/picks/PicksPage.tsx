import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Moon, RotateCcw, Sun, Undo2 } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import './picks.css';
import { comparisonHeadline } from './components/Comparison';
import { Picture, usePicture } from './components/Picture';
import { GameStep, GroupStep } from './components/Steps';
import { Wrap } from './components/Wrap';
import { currentStep, pickSide, placeTeam, STEP_COUNT, stepsDone } from './lib/bracket';
import { usePicks, useTheme, type FriendPicks } from './lib/usePicks';
import { gameQuestion, gameTitle, ownerTitle, PLACE_QUESTIONS } from './lib/words';

function FriendView({ friend, hasStarted, onStart }: { friend: FriendPicks; hasStarted: boolean; onStart: () => void }) {
  const picture = usePicture(friend.picks, friend.name);
  return (
    <div className="wrap" data-testid="friend-view">
      <Picture picture={picture} picks={friend.picks} name={friend.name} />
      <div className="wrap-actions">
        <button type="button" className="picks-btn" data-primary="true" data-testid="make-mine" onClick={onStart}>
          {hasStarted ? 'Finish my picks' : 'Make my picks'}
        </button>
        <p className="wrap-note">Takes about a minute. Then you see where you two disagree.</p>
      </div>
    </div>
  );
}

export default function PicksPage() {
  const { picks, name, friend, wasReset, setPicks, setName, reset, undoLast } = usePicks();
  const [theme, toggleTheme] = useTheme();
  const step = currentStep(picks);
  const done = stepsDone(picks);
  const hasStarted = picks.order.A.length > 0;
  const canUndo = hasStarted || wasReset;
  const [showsFriend, setShowsFriend] = useState(friend !== null && step.kind !== 'done');

  let title: string;
  let question = '';
  if (showsFriend) {
    title = ownerTitle(friend!.name);
  } else if (step.kind === 'group') {
    title = `Group ${step.group}`;
    question = PLACE_QUESTIONS[picks.order[step.group].length];
    if (wasReset) question = `Cleared. ${question}`;
  } else if (step.kind === 'game') {
    title = gameTitle(step.game);
    question = gameQuestion(step.game);
  } else {
    title = friend ? comparisonHeadline(picks, friend.picks, friend.name) : 'Your picks are in';
  }

  // A new screen takes focus on its title, so keyboard and screen reader users start at the top.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const screen = `${title}${wasReset}`;
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    titleRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [screen]);

  const isPicking = !showsFriend && step.kind !== 'done';
  return (
    <div className="picks-page" data-picking={isPicking}>
      <header className="picks-bar">
        <a
          className="picks-brand"
          href="/"
          aria-label="2027 World Juniors, back to the schedule"
          data-testid="back"
        >
          <BrandMark className="picks-brand-mark" />
          <span className="picks-brand-copy">
            <span className="picks-brand-title">2027 World Juniors</span>
            <span className="picks-brand-back">
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Schedule</span>
            </span>
          </span>
        </a>
        <div className="picks-heading">
          <h1 ref={titleRef} tabIndex={-1} data-testid="picks-title">
            {title}
          </h1>
          {question && (
            <p role="status" data-testid="picks-question">
              {question}
            </p>
          )}
        </div>
        <button
          type="button"
          className="picks-icon-btn"
          data-testid="theme-toggle"
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
        </button>
        {isPicking && (
          <progress className="picks-progress" value={done} max={STEP_COUNT} aria-label="Picks made" />
        )}
      </header>
      <main className="picks-main">
        {showsFriend ? (
          <FriendView friend={friend!} hasStarted={hasStarted} onStart={() => setShowsFriend(false)} />
        ) : step.kind === 'group' ? (
          <GroupStep
            key={step.group}
            group={step.group}
            order={picks.order[step.group]}
            onPlace={(code) => setPicks((p) => placeTeam(p, step.group, code))}
          />
        ) : step.kind === 'game' ? (
          <GameStep
            key={step.index}
            game={step.game}
            matchup={step.matchup}
            picks={picks}
            onPick={(side) => setPicks((p) => pickSide(p, side))}
          />
        ) : (
          <Wrap picks={picks} name={name} friend={friend} onName={setName} onUndo={undoLast} onReset={reset} />
        )}
      </main>
      {isPicking && (
        // aria-disabled, not disabled: undoing the first pick keeps keyboard focus on the button.
        <div className="picks-tools">
          <button
            type="button"
            className="picks-tool"
            data-testid="undo"
            aria-disabled={!canUndo}
            onClick={canUndo ? undoLast : undefined}
          >
            <Undo2 size={18} aria-hidden="true" />
            {wasReset ? 'Undo reset' : 'Undo'}
          </button>
          <button
            type="button"
            className="picks-tool"
            data-testid="reset"
            aria-disabled={!hasStarted}
            onClick={hasStarted ? reset : undefined}
          >
            <RotateCcw size={18} aria-hidden="true" />
            Reset
          </button>
        </div>
      )}
      {!isPicking && (
        <footer className="picks-footer">
          <a href="/">See when the games are on</a>
        </footer>
      )}
    </div>
  );
}
