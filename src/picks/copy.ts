/**
 * Every word search engines, link previews and the no-JS page need about the picks page. Kept free
 * of React so the build plugin can import it. Limits: title 65, description 165 characters.
 */
export const PICKS_COPY = {
  /** The page's name; it must appear in the title and social title. */
  name: 'My Picks',
  title: 'My Picks: Predict the 2027 World Juniors, Then Share',
  description:
    'Pick the 2027 World Juniors in a minute: put each group in order, choose every playoff winner, and share your bracket. No account needed.',
  socialTitle: 'My Picks: Who Takes Gold at the 2027 World Juniors?',
  socialDescription:
    'Put the groups in order, pick every 2027 World Juniors playoff game, and share your bracket. Takes a minute.',
  navLabel: 'Make your picks and share them',
  heading: 'My picks for the 2027 World Juniors',
  intro:
    'Predict the whole tournament in about a minute. You choose, the page works out who meets whom, and you get a bracket to send to your friends.',
  howTo: [
    'Tap the five teams of each group in the order you think they finish.',
    'Pick the relegation game, the quarterfinals, the semifinals and both medal games, one at a time.',
    'Share the picture or the link. A friend can open it and compare their own picks with yours.',
  ] as readonly string[],
} as const;
