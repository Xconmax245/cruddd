/* Home vs progress stats unification — decision prompt.

Observed split
- Home screen (src/components/screens/home-screen.tsx) shows device-local-only stats:
  streak, cards studied, accuracy %, due-for-review count, computed from current
  useApp().attempts / runs / review.
- Progress screen (src/components/screens/progress-screen.tsx) shows server-backed
  stats when signed in (scoreboard, streak, topics via useRemote of three server
  routes) with a guest fallback. Those numbers can differ after sign-in because the
  home screen is not wired to the same server-backed shape.

Requested outcome
- For the same signed-in account, the same numbers should appear in both places,
  with one source of truth.

Two viable paths
- Path A: new server route
  - Add one small route, e.g. /api/progress/account-stats, returning the same shape
    the progress page already surfaces as its signed-in stats, with a guest fallback
    to local-only numbers.
  - Then both the home screen and the progress page read from that one route when
    signed in, and from the same local fallback when guest.
  - This keeps both screens identical, adds one route, and is the cleanest single
    source-of-truth path.
- Path B: reuse the existing three server routes on the home screen
  - No new route. When signed in, the home screen fetches /api/progress/scoreboard
    and /api/progress/streak (and topics if wanted) the way the progress page already
    does, and renders the same labeled values.
  - This avoids a new route but leaves three fetches on the home screen instead of
    one, and duplicates the “which source wins” logic that progress page already has.

Which do you want me to implement? Path A is the smallest single-source-of-truth change.
Path B is the smallest API surface change (no new route).
*/
