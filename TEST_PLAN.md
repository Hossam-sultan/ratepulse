# Test plan

Run with `npm test`. The suite is `node:test`, no external runner, and every case starts from its own
in-memory shop on its own port, so no case can leak state into another.

Current state: **36 cases, all passing.**

## What the suite is protecting

| Area | The risk if it broke |
| --- | --- |
| Passwords and sessions | Someone signs in as another user, or a logged-out session keeps working |
| Roles | A viewer changes prices, or a manager reaches user management |
| Shop isolation | One customer reads or writes another customer's prices |
| Money | A price is stored rounded wrong and every margin after it is wrong |
| Captures and alerts | A price move is missed, or the alert centre fills with noise |
| Dashboard | The number the owner acts on does not match the stored captures |

## Unit cases (`tests/unit.test.js`)

1. A password hashes and verifies, and a wrong password does not.
2. The same password hashes differently every time, and both still verify (salted).
3. A malformed stored hash fails instead of throwing.
4. Roles carry the permissions they are meant to carry, and an unknown role carries none.
5. Money converts to piastres and back without drift, and rejects a third decimal and junk.
6. The median handles an odd list, an even list, an empty list and nulls.
7. Percent returns one decimal and refuses a zero whole instead of returning infinity.

## Authentication and permissions (`tests/auth-api.test.js`)

8. Health answers without a session.
9. Login rejects a wrong password and accepts the right one, and the payload never carries the hash.
10. An unknown email costs the same answer as a wrong password, so the endpoint does not confirm which emails exist.
11. Every shop route answers 401 without a session.
12. A product is created, listed, priced in piastres and patched, and margin follows the patch.
13. A duplicate SKU inside one shop is refused with 409.
14. A cost with three decimals is refused with a field name, and nothing is stored.
15. A viewer can read and cannot write, and the refusal names the missing permission.
16. One shop never sees another shop, even when it sends a valid id: the list is empty and the patch answers 404.
17. Logging out ends the session for real, and the old cookie stops working.
18. Eight failed logins lock the account, and the lockout answers 423.

## Watches, captures and the dashboard (`tests/watches.test.js`)

19. A watch needs a real product and a real competitor from this shop.
20. The same product and competitor cannot be watched twice.
21. A first capture stores history and raises no alert.
22. A lower price raises an urgent alert carrying both prices and the size of the move.
23. The same price again raises nothing.
24. Running out of stock raises one alert, not one per check.
25. A capture with neither a price nor an out-of-stock status is refused.
26. The dashboard compares our price to the median of the rivals and keeps the arithmetic visible: our 899 against a 870 median is a 29 difference and a 31% margin.
27. Marking an alert read takes it off the dashboard count but keeps it in the list.
28. One shop cannot capture against another shop's watch.

## Settings, people and history (`tests/settings-users.test.js`)

29. An owner changes the shop name, language and check interval, and they are stored.
30. A zero check interval and an unknown language are refused with a field name.
31. A manager cannot reach settings or the user list.
32. An owner adds a user who can sign in with the role given, and that viewer cannot write.
33. The same email cannot be added twice.
34. A role can be changed, and the last owner cannot be demoted or disabled.
35. One shop cannot change another shop's user.
36. The history endpoint answers with the stored captures newest first.

## Not covered yet

- The browser front end is exercised by `scripts/screenshots.js`, which drives the real screens against a seeded shop and fails on a page error. A full browser test suite is still to come.
- A scheduled checker that fetches competitor pages: the capture endpoint is the seam it will use, and
  it is tested directly.
- Backup and restore as a script: the README describes the manual route, and a script will get its own case.
