import { useEffect, useState } from 'react';
import type { Picks } from '../lib/bracket';
import { drawPicture, PICTURE_HEIGHT, PICTURE_WIDTH } from '../lib/picture';
import { describePicks, ownerTitle } from '../lib/words';

export interface DrawnPicture {
  blob: Blob;
  url: string;
}

/** Redraws the picture when the picks or the name change. Null while the first one is drawn. */
export function usePicture(picks: Picks, name: string): DrawnPicture | null {
  const [picture, setPicture] = useState<DrawnPicture | null>(null);
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      drawPicture(picks, name).then(
        (blob) => current && setPicture({ blob, url: URL.createObjectURL(blob) }),
        () => current && setPicture(null)
      );
    }, 120);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [picks, name]);
  useEffect(() => () => {
    if (picture) URL.revokeObjectURL(picture.url);
  }, [picture]);
  return picture;
}

interface PictureProps {
  picture: DrawnPicture | null;
  picks: Picks;
  name: string;
}

export function Picture({ picture, picks, name }: PictureProps) {
  return (
    <figure className="picks-picture">
      {picture ? (
        <img
          src={picture.url}
          width={PICTURE_WIDTH}
          height={PICTURE_HEIGHT}
          alt={ownerTitle(name)}
          data-testid="picks-picture"
        />
      ) : (
        <div className="picks-picture-wait" />
      )}
      <figcaption className="sr-only">
        <ul>
          {describePicks(picks).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
