import type { CSSProperties } from 'react';
import { teamName } from '../lib/bracket';
import { flagDataUri, NATION_LOOKS } from '../lib/nations';

interface TeamBandProps {
  code: string;
  /** Read out and shown under the name. */
  note?: string;
  /** Finishing place already given to this team. */
  place?: number;
  state?: 'open' | 'placed' | 'chosen' | 'passed';
  onPick: () => void;
}

/** One team as a full-bleed field of its own colors: the whole surface is the button. */
export function TeamBand({ code, note, place, state = 'open', onPick }: TeamBandProps) {
  const look = NATION_LOOKS[code];
  return (
    <button
      type="button"
      className="team-band"
      data-testid={`team-${code}`}
      data-state={state}
      aria-disabled={state === 'open' ? undefined : true}
      style={{ '--field': look.field, '--field-ink': look.ink, '--focus': look.focus } as CSSProperties}
      onClick={state === 'open' ? onPick : undefined}
    >
      <img className="team-band-flag" src={flagDataUri(code)} alt="" draggable={false} />
      {place !== undefined && <span className="team-band-place">{place}</span>}
      <span className="team-band-text">
        <span className="team-band-name">{teamName(code)}</span>
        {note && <span className="team-band-note">{note}</span>}
      </span>
    </button>
  );
}
