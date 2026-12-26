---
name: verify
description: Run the real app and check that a change works for the people at a station. Use after changing the server, a screen, or how stations sync, and before saying that such a change works.
---

# Verify a change in the running app

Drive the change through the real server and built client with a throwaway browser test. The
fixtures in `e2e/fixtures.ts` give each test its own server, an in-memory database and
accounts, so nothing touches `data/` and no port is fixed.

If `node_modules` is missing, run `npm ci` (on Windows, add `--ignore-scripts` if
better-sqlite3 fails to build). If the browser is missing, run
`npx playwright install chromium webkit`.

1. Write `e2e/scratch.spec.ts`. Use the helpers in `e2e/fixtures.ts`, and sign in as
   `front-desk`, `distribution` or `pat` (the admin):

   ```ts
   import { addCard, callBack, expect, openShift, queueCard, test } from "./fixtures.js";

   test("the change, as a volunteer sees it", async ({ signIn }) => {
     const frontDesk = await signIn("front-desk");
     const distribution = await signIn("distribution");
     await openShift(frontDesk);
     // Do what the change is about, then look at every station it reaches. For example:
     await addCard(frontDesk, { familySize: 3, method: "Walk" });
     await callBack(frontDesk);
     await expect(queueCard(distribution, 1)).toBeVisible();
     await frontDesk.screenshot({ path: "test-results/verify-front-desk.png" });
   });
   ```

2. Exercise the part that changed, then one input that should be refused. If the change
   touches saving or live updates, also try it with the connection lost (`muteLive`, or
   `context().setOffline(true)`).

3. Build and run it. Without the build, the test sees the old screens:

   ```sh
   npx vite build && npx playwright test e2e/scratch.spec.ts --project=desktop
   ```

4. Open the screenshots and look at them. A passing test does not show overlapping or
   cut-off text.

5. Delete `e2e/scratch.spec.ts`. If it covers something people do across stations or screens,
   move it into a real test file instead.

Report what you did, what you saw at each station, and what you did not try. If the app would
not start, say so; do not replace the check with unit tests.
