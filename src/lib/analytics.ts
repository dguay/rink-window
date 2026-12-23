import { PICKS_LANDING_PATH } from './landingRoutes';

/** A shared picks link carries a visitor's picks and name. Analytics only needs the page. */
export function withoutSharedPicks<T extends { url: string }>(event: T): T {
  const url = new URL(event.url);
  return url.pathname === PICKS_LANDING_PATH ? { ...event, url: `${url.origin}${url.pathname}` } : event;
}
