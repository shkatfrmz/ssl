import { useState } from "react";
import { formatDate } from "../util.js";
import Email from "./Email.jsx";

const DAY = 86_400_000;
const SHOWN = 10;

function startOfToday() {
  return new Date().setHours(0, 0, 0, 0);
}

function lastActive(value) {
  if (!value) return "Not yet";
  const today = startOfToday();
  if (value >= today) return "Today";
  if (value >= today - DAY) return "Yesterday";
  return formatDate(value);
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export default function People({ people, onShow }) {
  const [all, setAll] = useState(false);
  const today = startOfToday();
  // "Past 7 days" means today and the six days before it.
  const periods = [
    ["Today", today],
    ["Past 7 days", today - 6 * DAY],
    ["Past 30 days", today - 29 * DAY],
  ].map(([label, since]) => ({
    label,
    active: people.filter((person) => person.lastActiveAt >= since).length,
    signIns: people.reduce((sum, person) => sum + person.signIns.filter((at) => at >= since).length, 0),
  }));
  const sorted = [...people].sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
  const rows = all ? sorted : sorted.slice(0, SHOWN);

  return (
    <section className="panel dash" aria-labelledby="peopleTitle">
      <div className="dash-head">
        <div>
          <h2 className="small" id="peopleTitle">People using the site</h2>
          <p className="muted">
            {plural(people.length, "account")}. People stay signed in for 30 days, so visits can outnumber sign-ins.
          </p>
        </div>
        <a className="btn quiet" href="#accounts">Manage accounts</a>
      </div>
      <dl className="periods">
        {periods.map(({ label, active, signIns }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <strong>{active}</strong> {active === 1 ? "person" : "people"}
              <span className="hint">{plural(signIns, "sign-in")}</span>
            </dd>
          </div>
        ))}
      </dl>
      <table className="table dash-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">Person</th>
            <th role="columnheader" scope="col">Joined</th>
            <th role="columnheader" scope="col">Last active</th>
            <th role="columnheader" scope="col">Sign-ins, 30 days</th>
            <th role="columnheader" scope="col">Certificates</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((person) => (
            <tr role="row" key={person.id}>
              <th role="rowheader" scope="row">
                <Email value={person.email} />
                <span className="hint">{[person.name, person.admin && "Administrator"].filter(Boolean).join(" · ")}</span>
              </th>
              <td role="cell" data-label="Joined"><span>{formatDate(person.createdAt)}</span></td>
              <td role="cell" data-label="Last active"><span>{lastActive(person.lastActiveAt)}</span></td>
              <td role="cell" data-label="Sign-ins">
                <span>{person.signIns.filter((at) => at >= today - 29 * DAY).length}</span>
              </td>
              <td role="cell" data-label="Certificates">
                {person.certificates > 0 ? (
                  <button
                    className="text-link"
                    type="button"
                    aria-label={`Show the ${plural(person.certificates, "certificate")} of ${person.email}`}
                    onClick={() => onShow(person.email)}
                  >
                    {person.certificates}
                  </button>
                ) : (
                  <span>0</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {people.length > SHOWN && (
        <p className="dash-empty">
          <button className="btn quiet" type="button" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${people.length}`}
          </button>
        </p>
      )}
    </section>
  );
}
