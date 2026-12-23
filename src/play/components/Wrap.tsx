import { useEffect, useRef, useState } from 'react';
import { Copy, Download, Link2, Share2 } from 'lucide-react';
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
  onStartOver: () => void;
}

const FILE_NAME = 'my-2027-world-juniors-picks.png';

/** The finish: the picture first, then every way to send it. */
export function Wrap({ picks, name, friend, onName, onStartOver }: WrapProps) {
  const byline = cleanName(name);
  const picture = usePicture(picks, byline);
  const link = () => buildPicksUrl(window.location.origin, picks, byline);
  const [note, setNote] = useState('');
  const [isClearing, setIsClearing] = useState(false);
  const clearTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  const file = picture && new File([picture.blob], FILE_NAME, { type: 'image/png' });
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));
  const canCopyPicture = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);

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
      setNote('Picture copied. Paste it in your chat.');
    } catch {
      setNote('Your browser blocked copying the picture. Save it instead.');
    }
  };
  const clear = () => {
    if (isClearing) return onStartOver();
    setIsClearing(true);
    clearTimer.current = window.setTimeout(() => setIsClearing(false), 4000);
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
          <button type="button" className="play-btn" data-primary="true" data-testid="share-btn" onClick={share}>
            <Share2 size={18} aria-hidden="true" />
            {friend ? `Send mine to ${friend.name}` : 'Share my picks'}
          </button>
        )}
        <CopyButton
          label="Copy link"
          icon={<Link2 size={18} aria-hidden="true" />}
          getText={() => `${shareText(picks)}\n${link()}`}
          testId="copy-link"
          isPrimary={!canShare}
        />
        <div className="wrap-pair">
          {canCopyPicture && (
            <button type="button" className="play-btn" data-testid="copy-picture" disabled={!picture} onClick={copyPicture}>
              <Copy size={18} aria-hidden="true" />
              Copy picture
            </button>
          )}
          <a
            className="play-btn"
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
        <button type="button" className="play-text-btn" data-testid="start-over" onClick={clear}>
          {isClearing ? 'Tap again to clear my picks' : 'Start over'}
        </button>
      </div>
    </div>
  );
}
