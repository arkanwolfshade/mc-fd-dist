# Review instructions

Failure in this repository means a Family's personal details are stored or shown, a card or
weight is lost or counted wrongly, or a station stops working during a shift. Those are always
Important.

- A claim about behavior needs a file and a line as evidence.
- If a bug is part of a pattern, say so, so that every case gets fixed.
- Style and naming are a Nit. Report five of those at most.
- Skip `package-lock.json`, the pictures in `docs/guides/images/`, and anything CI already
  checks: formatting, lint, types, coverage, links and licenses.

## Always check

- A change to what is stored, logged, exported or sent adds no personal data without a new
  decision record. Families can see the wall display, so check what `server/display.ts` sends.
- A change to who may do something is made on the server, not only hidden on the screen.
- A write still works when it is sent twice, arrives late with an old `revision`, or waits in
  `client/src/outbox.ts` through a lost connection.
- A change to `MIGRATIONS` in `server/db.ts` only adds an entry, and it keeps the rows that a
  database in use already has.
- A change to deploying or restarting cannot interrupt a shift, and has a way back.
- A fix comes with a test that fails without it.
