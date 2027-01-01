import { TOURNAMENT_META } from '../data/schedule';
import { getGameMatchupDisplay, getGameMidnightCue } from '../lib/share';
import {
  formatArenaReference,
  type ClockFormat,
  type LocalTournamentDay,
} from '../lib/time';

interface PrintScheduleSheetProps {
  days: readonly LocalTournamentDay[];
  timeZone: string;
  friendlyTzName: string;
  tzAbbr: string;
  clockFormat: ClockFormat;
  selectedNation: string;
  selectedNationName: string;
}

export function PrintScheduleSheet({
  days,
  timeZone,
  friendlyTzName,
  tzAbbr,
  clockFormat,
  selectedNation,
  selectedNationName,
}: PrintScheduleSheetProps) {
  const showArenaTimeRef = timeZone !== TOURNAMENT_META.arenaTimeZone;

  const filteredDays = days
    .map((day) => ({
      ...day,
      games: selectedNation
        ? day.games.filter(
            (gv) =>
              gv.game.away.code === selectedNation ||
              gv.game.home.code === selectedNation
          )
        : day.games,
    }))
    .filter((day) => day.games.length > 0);

  const totalGames = filteredDays.reduce((sum, day) => sum + day.games.length, 0);
  const scopeLabel = selectedNation
    ? `${selectedNationName} Schedule (${totalGames} ${totalGames === 1 ? 'Game' : 'Games'})`
    : `Full Tournament Schedule (${totalGames} Games)`;

  return (
    <section
      className="print-schedule-sheet"
      data-testid="print-schedule-sheet"
      data-scope={selectedNation || 'all'}
      aria-label="Printable tournament schedule"
    >
      <header className="print-sheet-header">
        <div className="print-sheet-title-row">
          <h2 className="print-sheet-title">{TOURNAMENT_META.name}</h2>
          <span className="print-sheet-scope" data-testid="print-sheet-scope">
            {scopeLabel}
          </span>
        </div>
        <div className="print-sheet-meta">
          <span>
            Local times: {friendlyTzName} ({tzAbbr}), {clockFormat} clock
          </span>
          <span>
            Host venues: {TOURNAMENT_META.hostCities}, {TOURNAMENT_META.dateSpan}
          </span>
          {showArenaTimeRef && (
            <span>
              Arena reference times shown in Edmonton and Red Deer time (UTC-6)
            </span>
          )}
        </div>
        {selectedNation && (
          <p className="print-sheet-note">
            Confirmed schedule for {selectedNationName}. Unconfirmed playoff and medal
            matchups appear on the full tournament schedule once announced.
          </p>
        )}
      </header>

      <div className="print-days-list">
        {filteredDays.map((day) => (
          <div
            key={day.dateKey}
            className="print-day-group"
            data-print-day={day.dateKey}
          >
            <div className="print-day-header">
              <h3 className="print-day-title">{day.longLabel}</h3>
              <span className="print-day-count tabular">
                {day.games.length} {day.games.length === 1 ? 'game' : 'games'}
              </span>
            </div>

            <table className="print-day-table">
              <thead>
                <tr>
                  <th scope="col" className="print-col-time">
                    Local Time
                  </th>
                  <th scope="col" className="print-col-matchup">
                    Matchup
                  </th>
                  <th scope="col" className="print-col-stage">
                    Stage
                  </th>
                  <th scope="col" className="print-col-venue">
                    Venue
                  </th>
                </tr>
              </thead>
              <tbody>
                {day.games.map((gv) => {
                  const { headline, stage, bracketNote } = getGameMatchupDisplay(
                    gv.game
                  );
                  const midnightCue = getGameMidnightCue(gv);
                  return (
                    <tr
                      key={gv.game.id}
                      className="print-game-row"
                      data-print-game-id={gv.game.id}
                      data-medal={gv.game.isMedalGame ? 'true' : undefined}
                    >
                      <td className="print-col-time">
                        <div className="print-time-main tabular">
                          {gv.localTimeLabel} {gv.tzAbbr}
                        </div>
                        <div className="print-time-sub tabular">
                          Ends ~{gv.localEndTimeLabel}
                        </div>
                        {midnightCue && (
                          <div
                            className="print-midnight-cue"
                            data-testid={`print-midnight-${gv.game.id}`}
                          >
                            {midnightCue}
                          </div>
                        )}
                        {showArenaTimeRef && (
                          <div className="print-arena-ref tabular">
                            Arena: {formatArenaReference(gv.game, clockFormat)}
                          </div>
                        )}
                      </td>

                      <td className="print-col-matchup">
                        <div className="print-matchup-main">{headline}</div>
                        {bracketNote && (
                          <div className="print-matchup-note">{bracketNote}</div>
                        )}
                      </td>

                      <td className="print-col-stage">
                        <div className="print-stage-main">{stage}</div>
                        <div className="print-game-num tabular">
                          Game {gv.game.gameNumber} of 29
                        </div>
                      </td>

                      <td className="print-col-venue">
                        <div>{gv.game.venue.arena}</div>
                        <div className="print-venue-city">
                          {gv.game.venue.city}, {gv.game.venue.province}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <footer className="print-sheet-footer">
        <p className="print-sheet-attribution">
          {TOURNAMENT_META.sourceAttribution} No scores, no spoilers.
        </p>
        <div className="print-sheet-sources">
          <span>IIHF 2027 World Junior Championship: {TOURNAMENT_META.sourceUrl}</span>
          <span>Hockey Canada Schedule: {TOURNAMENT_META.hockeyCanadaUrl}</span>
        </div>
      </footer>
    </section>
  );
}
