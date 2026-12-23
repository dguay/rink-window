import { NAME_PARAM, PICKS_PARAM } from './landingRoutes';

/**
 * A shared picks link carries a visitor's picks and name. They are dropped from every address, not
 * only `/picks`: a retyped or mistyped path still reaches the site with them attached.
 */
export function withoutSharedPicks<T extends { url: string }>(event: T): T {
  const url = new URL(event.url);
  const names = [...url.searchParams.keys()];
  if (!names.includes(PICKS_PARAM) && !names.includes(NAME_PARAM)) return event;
  url.searchParams.delete(PICKS_PARAM);
  url.searchParams.delete(NAME_PARAM);
  return { ...event, url: url.toString() };
}
