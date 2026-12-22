/**
 * Every word search engines, link previews and the no-JS page need about the game. Kept free of
 * React so the build plugin can import it. Limits: title 65, description 165 characters.
 */
export const PLAY_COPY = {
  /** The game's name; it must appear in the title and social title. */
  name: 'Mini-Game',
  title: 'Mini-Game: 2027 World Juniors Daily Challenge',
  description:
    'A new 2027 World Juniors challenge for every tournament day. No account, no spoilers, and a link to dare a friend.',
  socialTitle: 'Mini-Game: 2027 World Juniors Daily Challenge',
  socialDescription:
    'A new 2027 World Juniors challenge for every tournament day. No account, no spoilers.',
  navLabel: 'Play the daily mini-game',
  heading: '2027 World Juniors mini-game',
  intro: 'One short challenge for each tournament day, the same for everyone.',
  howTo: ['Pick a day.', 'Play.', 'Send the link to a friend.'] as readonly string[],
} as const;
