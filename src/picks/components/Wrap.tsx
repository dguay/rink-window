import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Link2, RotateCcw, Share2, Undo2 } from 'lucide-react';
import type { Picks } from '../lib/bracket';
import { buildPicksUrl, cleanName, MAX_NAME_LENGTH } from '../lib/code';
import type { FriendPicks } from '../lib/usePicks';
import { shareText } from '../lib/words';
import { Comparison } from './Comparison';
import { CopyButton } from './CopyButton';
import { Picture, usePicture } from './Picture';

interface WrapProps {
  picks: Picks;
  name: string;
  friend: FriendPicks | null;
  onName: (name: string) => void;
  onUndo: () => void;
  onReset: () => void;
}

const FILE_NAME = 'my-2027-world-juniors-picks.png';

/** The finish: the picture first, then every way to send it. */
export function Wrap({ picks, name, friend, onName, onUndo, onReset }: WrapProps) {
  const byline = cleanName(name);
  const picture = usePicture(picks, byline);
  const link = () => buildPicksUrl(window.location.origin, picks, byline);
  const [note, setNote] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  const copiedTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const file = picture && new File([picture.blob], FILE_NAME, { type: 'image/png' });
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));

  const share = async () => {
    try {
      await navigator.share({ files: [file!], text: `${shareText(picks)}\n${link()}` });
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') {
        setNote('Sharing did not work here. Save the picture or copy the link instead.');
      }
    }
  };
  const copyPicture = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture!.blob })]);
      setNote('Paste it in your chat.');
      setIsCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setIsCopied(false), 2400);
    } catch {
      setNote('Your browser blocked copying the picture. Press and hold it to copy, or save it.');
    }
  };

  return (
    <div className="wrap" data-testid="wrap">
      {friend && <Comparison mine={picks} theirs={friend.picks} friendName={friend.name} />}
      <Picture picture={picture} picks={picks} name={byline} />
      <div className="wrap-actions">
        <label className="wrap-name">
          <span>Your name on it (optional)</span>
          <input
            type="text"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="given-name"
            enterKeyHint="done"
            data-testid="picks-name"
            onChange={(event) => onName(event.target.value)}
          />
        </label>
        {canShare && (
          <button type="button" className="picks-btn" data-primary="true" data-testid="share-btn" onClick={share}>
            <Share2 size={18} aria-hidden="true" />
            {friend ? `Send mine to ${friend.name}` : 'Share my picks'}
          </button>
        )}
        <button
          type="button"
          className="picks-btn"
          data-primary={!canShare}
          data-testid="copy-picture"
          disabled={!picture}
          onClick={copyPicture}
        >
          {isCopied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
          {isCopied ? 'Picture copied' : 'Copy picture'}
        </button>
        <div className="wrap-pair">
          <CopyButton
            label="Copy link"
            icon={<Link2 size={18} aria-hidden="true" />}
            getText={() => `${shareText(picks)}\n${link()}`}
            testId="copy-link"
          />
          <a
            className="picks-btn"
            data-testid="save-picture"
            href={picture?.url}
            download={FILE_NAME}
            aria-disabled={!picture}
          >
            <Download size={18} aria-hidden="true" />
            Save picture
          </a>
        </div>
        <p className="wrap-note" role="status">
          {note}
        </p>
        <div className="wrap-pair">
          <button type="button" className="picks-btn" data-testid="undo" onClick={onUndo}>
            <Undo2 size={18} aria-hidden="true" />
            Undo last pick
          </button>
          <button type="button" className="picks-btn" data-testid="reset" onClick={onReset}>
            <RotateCcw size={18} aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
