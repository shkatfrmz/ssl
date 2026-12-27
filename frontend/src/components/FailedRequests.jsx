import { useState } from "react";
import { formatDate } from "../util.js";
import Email from "./Email.jsx";
import Names from "./Names.jsx";

const STEPS = {
  request: "Starting the request",
  check: "Checking the file or DNS record",
  issue: "The provider’s own check",
  renewal: "Automatic renewal",
  blocked: "Blocked website",
};

export default function FailedRequests({ failures }) {
  const [showAll, setShowAll] = useState(false);
  const unsolved = failures.filter((failure) => !failure.solved);
  const rows = showAll ? failures : unsolved;
  const solved = failures.length - unsolved.length;

  return (
    <section className="panel dash" aria-labelledby="failedTitle">
      <div className="dash-head">
        <div>
          <h2 className="small" id="failedTitle">Failed requests</h2>
          <p className="muted">Who got stuck in the last 90 days, and why.</p>
        </div>
        {solved > 0 && (
          <label className="check">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            <span>Include {solved} solved</span>
          </label>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="muted dash-empty">Nobody is stuck right now.</p>
      ) : (
        <table className="table dash-table failed-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">Website</th>
              <th role="columnheader" scope="col">Requested by</th>
              <th role="columnheader" scope="col">Last tried</th>
              <th role="columnheader" scope="col">What went wrong</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((failure) => (
              <tr role="row" key={failure.id}>
                <th role="rowheader" scope="row">
                  <Names domains={failure.domains} />
                  {failure.solved && <span className="tag good">Solved</span>}
                </th>
                <td role="cell" data-label="Person">
                  <span className="wrap">
                    {failure.owner ? <Email value={failure.owner.email} /> : "Account removed"}
                    {failure.owner?.name && <span className="hint">{failure.owner.name}</span>}
                  </span>
                </td>
                <td role="cell" data-label="Last tried">
                  <span>
                    {formatDate(failure.lastAt)}
                    <span className="hint">{failure.attempts === 1 ? "1 attempt" : `${failure.attempts} attempts`}</span>
                  </span>
                </td>
                <td role="cell" data-label="Problem">
                  <span className="wrap reason">
                    <strong>{STEPS[failure.step] || "Request"}</strong>
                    <span className="hint">{failure.step === "blocked" ? "It’s on your blocked list." : failure.message}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
