import { teamName, type Picks } from '../lib/bracket';
import { comparePicks } from '../lib/compare';
import { flagDataUri } from '../lib/nations';

interface ComparisonProps {
  mine: Picks;
  theirs: Picks;
  friendName: string;
}

export function comparisonHeadline(mine: Picks, theirs: Picks, friendName: string): string {
  const [gold] = comparePicks(mine, theirs);
  return gold.shared.length > 0
    ? `You and ${friendName} both have ${teamName(gold.mine[0])}`
    : `You have ${teamName(gold.mine[0])}, ${friendName} has ${teamName(gold.theirs[0])}`;
}

function Teams({ codes, shared }: { codes: readonly string[]; shared: readonly string[] }) {
  return (
    <ul className="compare-teams">
      {codes.map((code) => (
        <li key={code} data-shared={shared.includes(code)}>
          <img src={flagDataUri(code)} alt="" width="30" height="20" />
          {teamName(code)}
        </li>
      ))}
    </ul>
  );
}

export function Comparison({ mine, theirs, friendName }: ComparisonProps) {
  return (
    <table className="compare" data-testid="comparison">
      <thead>
        <tr>
          <th scope="col">Pick</th>
          <th scope="col">You</th>
          <th scope="col">{friendName}</th>
        </tr>
      </thead>
      <tbody>
        {comparePicks(mine, theirs).map((row) => (
          <tr key={row.label}>
            <th scope="row">
              {row.label}
              <span className="compare-count">
                {row.mine.length > 1
                  ? `${row.shared.length} of ${row.mine.length} the same`
                  : row.shared.length > 0
                    ? 'Same'
                    : 'Different'}
              </span>
            </th>
            <td>
              <Teams codes={row.mine} shared={row.shared} />
            </td>
            <td>
              <Teams codes={row.theirs} shared={row.shared} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
