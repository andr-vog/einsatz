---
name: run-einsatz
description: Run, start, drive and screenshot the einsatz Lageführung web app (Next.js). Use when asked to launch einsatz, log in, open a Rahmeneinsatz, look at the Lagekarte or ETB, check a UI change in the real browser (desktop or mobile viewport), or run its tests.
---

Start (or reuse) the Next dev server on :3000, then drive it with the
headless-Chromium REPL `.claude/skills/run-einsatz/driver.mjs` (Playwright).
All paths are relative to `einsatz/`.

## Setup (once)

```bash
docker compose up -d db              # dev Postgres on 127.0.0.1:5436
npm install
npm run db:migrate                   # "Migrationen angewandt."
npm run dev:seed                     # test accounts + Rahmeneinsatz „Übung Dev“ (idempotent)
npm install --prefix .claude/skills/run-einsatz   # playwright-core 1.63.0 for the driver
```

`.env` (copy from `.env.example`) must hold `DATABASE_URL` (pointing at
localhost, 127.0.0.1 or ::1, otherwise `dev:seed` refuses). `DEV_SEED_PASSWORD`
and `DEV_SEED_TOTP_SECRET` are optional; the driver and the scripts share the
same defaults.

## Test accounts

`npm run dev:seed` creates (or resets to role, password, active, unlocked):

| account | role | second factor |
|---|---|---|
| `admin@dev.local` | Admin | TOTP |
| `fuehrung@dev.local` | Führung | TOTP |
| `DEVMiaMitarbeit` | Helfer (OV Dev), Führungsassistenz in „Übung Dev“ | – |

plus the Rahmeneinsatz „Übung Dev“ with 3 deployed vehicles and one Einsatz
each unerledigt (E 1), laufend (E 2, one vehicle assigned) and abgeschlossen
(E 3). An open „Übung Dev“ is left as it is; close it and rerun `dev:seed` for
fresh data. `npm run -s dev:totp [admin|fuehrung]` prints only the TOTP code the
login accepts right now (it waits if the current and next codes are used up).

**Always sign in through the login page with these accounts** (the driver's
`login` does that). Never insert sessions, users or TOTP secrets directly into
the database and never work around the second factor: the Systemprotokoll
should read as in real use.
playwright-core 1.63.0 expects Chromium revision 1243 in `~/.cache/ms-playwright`,
which is already installed on this machine.

## Dev server

Only **one** `next dev` can run per checkout (see Gotchas), so first check
whether the user already has one running:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/login   # 200 → reuse it
```

If nothing is listening, start it in the background: `npm run dev`, then poll
`/login` until you get a 200. Only stop a server you started yourself. Stop
it from `einsatz/` by killing the listening `next-server`, but only if it runs
from this checkout. `next dev` and `npm` then exit on their own:

```bash
pid=$(ss -ltnpH 'sport = :3000' | grep -oP 'pid=\K[0-9]+')
[ "$(readlink /proc/$pid/cwd)" = "$PWD" ] && kill "$pid"
```

## Run (agent path): the driver

Each command prints `ok <cmd> → result` or `ERR <cmd>: …`. Screenshots go to
`/tmp/einsatz-shots/NN-<name>.png` (`SHOTS_DIR` overrides this; `BASE_URL`
defaults to `http://localhost:3000`). Always open the PNGs and check them.
`TOUCH=1 node --env-file=.env …driver.mjs` starts a phone context instead
(390×844, touch events, mobile behaviour); the touch commands need it.
Everything below writes to the dev DB. A Rahmeneinsatz cannot be deleted, so close
every Rahmeneinsatz you create. For looking at existing data, prefer
„Übung Dev“ over creating a new one; `login helfer` checks the view of a Führungsassistenz (starts at „Mein Dienst“ `/h`).

### Step by step: `--serve` plus a blocking `curl`

Use this when you want to look at each result before choosing the next step.
It needs no tmux, no `sleep` and no wait loop. Start the driver once as a
**background** Bash task:

```bash
node --env-file=.env .claude/skills/run-einsatz/driver.mjs --serve   # run_in_background
```

Then send commands in the **foreground**, one or more lines per call:

```bash
curl -sS --fail-with-body --retry 60 --retry-delay 1 --retry-connrefused \
  --data-binary @- localhost:9223 <<'CMDS'
login
click role=button[name="Neuer Rahmeneinsatz"]
CMDS
```

- `curl` returns only after the last command has finished, and prints the
  results. That's all the waiting you need. The retry flags make the first
  call wait until the driver is listening.
- If any command fails, the reply is HTTP 422 and `curl` exits 22. The
  remaining lines of that call still run.
- Put the commands in a quoted heredoc (`<<'CMDS'`), so selectors need no
  shell quoting.
- The background task's output is a transcript of every command and result.
- Agents running in parallel each need their own port (`DRIVER_PORT=9224`).

**Shut down** by sending `quit`. It replies `ok quit`, closes the browser,
and the background task ends by itself with exit 0. If the driver hangs, stop
**that task by its ID** (TaskStop). Never use `pkill`, `killall` or
`kill $(pgrep …)`: those patterns also match your own background shells
(`… driver.mjs`, `tail …`) and kill them (exit 144).

### Whole script: stdin

In stdin mode the driver reads one command per line. Write the script to a
file and redirect it in. This verified flow creates a Rahmeneinsatz, checks the
Lagekarte and the ETB (desktop and mobile), then closes it again:

```bash
cat > "${TMPDIR:-/tmp}/einsatz-cmds.txt" <<'EOF'
login
click role=button[name="Neuer Rahmeneinsatz"]
fill label=Bezeichnung Smoke-Test
click role=button[name="Rahmeneinsatz eröffnen"]
wait-url **/rahmeneinsaetze/*
wait-tiles
ss lagekarte
click role=button[name="ETB"]
fill 'label=Neuer Eintrag' Lage erkundet
press Control+Enter
wait-for text=#2
wait-fn document.querySelector('textarea[aria-label="Neuer Eintrag"]').value === ''
ss etb
viewport 390x844
ss etb-mobile
errors
viewport 1280x800
nav /rahmeneinsaetze
click '.mantine-Card-root:has-text("Smoke-Test") [aria-label="Rahmeneinsatz-Aktionen"]'
click role=menuitem[name="Abschließen"]
click role=dialog >> role=button[name="Abschließen"]
wait-fn !document.querySelector('[role=dialog]')
quit
EOF
timeout 300 node --env-file=.env .claude/skills/run-einsatz/driver.mjs < "${TMPDIR:-/tmp}/einsatz-cmds.txt"
```

| command | what it does |
|---|---|
| `login [admin\|fuehrung\|mitarbeit]` | drops cookies, logs in as `<account>@dev.local` (default `admin`), enters the TOTP code from `npm run -s dev:totp` when asked, waits for the start page `/` |
| `nav <path>` | goes to the path, relative to `BASE_URL` |
| `click <sel>` / `wait-for <sel>` | acts on or waits for the first match (30 s timeout) |
| `fill <sel> <text>` | fills an input. Quote the selector as `'…'` if it contains spaces |
| `click-xy <x> <y>` | clicks at viewport coordinates, e.g. on the map |
| `box <sel>` | prints the first match's bounding box as JSON `{x, y, width, height, cx, cy}`, to find coordinates for the `-xy`/drag commands |
| `mouse-drag <x1> <y1> <x2> <y2>` | drags with the left button held, in 15 steps |
| `mouse-down <x> <y>` / `mouse-move <x> <y>` / `mouse-up` | the same drag split up, so you can `ss` while the button is held |
| `tap <sel>` / `tap-xy <x> <y>` | taps an element or a point. Needs `TOUCH=1` |
| `touch-drag <x1> <y1> <x2> <y2>` | drags one finger. Needs `TOUCH=1` |
| `pinch <cx> <cy> <from> <to>` | two fingers around `cx,cy` move from `from` to `to` px apart (`to > from` zooms in). Needs `TOUCH=1` |
| `upload <sel> <path>` | sets the file on an `<input type=file>`, e.g. `upload 'label=Bild-Overlay einbinden' /abs/plan.png` (panel "Ebenen") |
| `press <key>` | presses a key, e.g. `press Control+Enter` (submits the ETB draft) |
| `wait-url <glob>` | waits for navigation |
| `wait-fn <js>` | waits until the JS expression is truthy |
| `wait-tiles` | waits until every Leaflet tile has loaded |
| `ss [name]` | takes a full-viewport screenshot |
| `viewport WxH` | resizes the viewport, e.g. `390x844` for phone layout, then waits for the AppShell animation |
| `text [sel]` / `eval <js>` / `url` | inspects the page |
| `errors` | prints and clears browser console errors and page errors |
| `requests [substring]` | prints and clears the request log (status or `FAILED(…)`, method, URL), e.g. to prove a file is never fetched |
| `offline on\|off` | cuts the browser's network, so the next server action throws in the client (the "unexpected failure" path) |
| `hold-actions on\|off` / `release-actions` | keeps server actions (POSTs with a `Next-Action` header) pending until released, to look at the page while an action runs |
| `clear-cookies` | drops the session cookie; the next action behaves as with an expired session (redirect to `/login`) |
| `quit` | closes the browser |

Selectors: anything `page.locator()` accepts (`text=…`, `role=button[name="…"]`,
CSS with `:has-text()`), plus `label=<label substring>` for Mantine form fields.

## Provoking failures

- **A real panel error without mocks:** "Per URL einbinden" with a private
  address (`http://10.0.0.1/x.kml`) answers "Diese Adresse ist nicht erlaubt.";
  a text file named `.png` as Bild-Overlay answers "Der Inhalt der Datei ist
  kein PDF oder PNG."
- **A thrown action:** `offline on`, trigger it, `offline off`. Shows
  "Das hat nicht geklappt. Bitte erneut versuchen."
- **Recording a message that only flashes:** before the action, `eval` a
  `MutationObserver` that appends each `.mantine-Alert-root` text to
  `sessionStorage`; it survives the redirect to `/login`.
- **`[role=alert]` also matches Next's hidden route announcer** (Playwright
  pierces its shadow root), so `wait-for [role=alert]` returns at once. Wait
  for `.mantine-Alert-root` instead.
- **On a phone viewport the Lagekarte opens on the ETB tab;** click
  `role=button[name="Lagekarte"] >> nth=0` before the map controls.
- Overlay files live under `data/uploads/<operation id>/`; deleting the
  Rahmeneinsatz removes only files still in the DB.

## Test

```bash
docker compose -f compose.test.yaml up -d          # throwaway Postgres on :5437
npm run check                                      # tsc + biome + vitest (~2.5 min)
```

## Gotchas

- **`lsof -i:3000` finds nothing here,** even while `next-server` is
  listening, so `lsof … | xargs kill` silently leaves the server running.
  Use `ss -ltnp` as shown under Dev server.
- **A second `next dev` refuses to start.** It prints `Ready`, then
  `⨯ Another next dev server is already running … PID … Run kill <pid>`, even
  on another port (`-p 3100`). The lock lives in `.next/dev/`. If the user's
  server is up, reuse it rather than killing it.
- **`text=` also matches the ETB draft textarea.** `wait-for text=Lage erkundet`
  succeeds as soon as you've typed it, before anything is saved. Wait for the
  entry number instead (`wait-for text=#2`).
- **The ETB draft clears after the entry appears.** The entry arrives over
  SSE before the server action returns, and the textarea empties only when
  the action returns. Wait for `value === ''` before screenshotting.
- **An unquoted `fill label=Neuer Eintrag Lage erkundet` goes wrong silently.**
  The selector becomes `label=Neuer` and the text becomes "Eintrag Lage erkundet".
  Quote selectors that contain spaces.
- **Map tiles load after `domcontentloaded`,** and the SSE stream means
  `networkidle` never settles. Use `wait-tiles`, otherwise the map is grey
  or only partly drawn.
- **Clicks right after page load hit un-hydrated HTML and do nothing.**
  The Mantine menu never opened after `nav /rahmeneinsaetze` while `nav` waited
  only for `domcontentloaded`. `nav` now waits for `load`. If a click
  "succeeds" but nothing happens, wait for something client-rendered first.
- **`text=ETB` misses the main-view bar** (Lagekarte | ETB). Use
  `role=button[name="ETB"]`. It matches a substring, so it also works when
  the label reads "ETB 2 neue Einträge".
- **Each card on `/rahmeneinsaetze` has its own `Rahmeneinsatz-Aktionen` button.** Scope
  it with `.mantine-Card-root:has-text("<name>")`. `text=Abschließen`
  didn't reliably hit the menu item, but `role=menuitem[name=…]` does.
- **No Rahmeneinsatz can be deleted,** not even by an Admin and not in the database.
  Test Einsätze pile up in the dev DB; give them a name that says so.
- **Screenshots right after a resize can catch the AppShell mid-transition**
  (header and footer animate across the 48 em switch). `viewport` waits 500 ms
  for this.
- The Next dev-indicator bubble ("N", bottom left) overlaps the mobile footer
  nav in screenshots. That's dev-only.

## Troubleshooting

- **The driver exits with no output after an `ERR … Timeout 30000ms`**: the
  outer `timeout` killed it, because each failed step burns 30 s. Fix the
  selector, or raise the outer `timeout`.
- **`--serve` fails with `EADDRINUSE`**: another driver already holds that
  port. Send it `quit`, or pick another `DRIVER_PORT`.
- **`ERR login: locator.fill: Timeout`**: the password field's label is
  "Passwort *" plus a visibility toggle, so it doesn't match a label lookup.
  The driver fills `input[name=password]` instead. If login still fails,
  check `.env` and run `npm run dev:seed`.
- **`ERR login` on `/login/zweiter-faktor`**: `npm run -s dev:totp <account>`
  failed or its code did not match. Run it by hand; „kein TOTP eingerichtet“
  means `npm run dev:seed` is missing. If `dev:seed` says the second factor
  does not match `DEV_SEED_TOTP_SECRET`, reset the account's
  Zwei-Faktor-Anmeldung in the Nutzerverwaltung (as another admin) and rerun.
