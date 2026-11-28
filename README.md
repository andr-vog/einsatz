# Einsatz

An incident response management system for a volunteer medical service.

Primarily a testing ground for my [skill collection](https://github.com/jorgenschaefer/skills). Use at your own risk.

The user interface and the domain language are German.

![Situation map with tactical symbols and an operations area next to the operations journal](docs/screenshots/lagekarte-etb.png)

<p>
  <img src="docs/screenshots/staerke.png" width="68%" alt="Strength reports per station with totals">
  <img src="docs/screenshots/mobil.png" width="29%" alt="Situation map on a phone">
</p>

## Features

- **Operations** (Einsätze), each with its own situation map and journal.
- **Situation map** (Lagekarte) on OpenStreetMap with tactical symbols following
  DV 102, drawn areas (polygons, lines, circles), KML overlays and image
  overlays from PDF or PNG site plans.
- **Operations journal** (Einsatztagebuch, ETB): numbered, timestamped entries;
  corrections and annulments stay visible as struck-through history.
- **Strength reports** (Stärkemeldungen) per station, with totals and history.
- **Live position tracking** only through your own
  [Traccar](https://www.traccar.org/) server: a map symbol follows a Traccar
  device; phones report through the Traccar client app.
- **Master data** (Stammdaten), maintained by admins: vehicles (Fahrzeuge)
  with call sign, type, organizational unit, default crew, optional tactical
  symbol and Traccar device, and organizational units (Gliederungen). Master
  data is never deleted, only deactivated; every change goes to the system log
  (Systemprotokoll).
- **Technical operation log** (technisches Einsatzprotokoll): technical events
  such as Traccar assignments, kept apart from the journal, read only.
- **Read-only view links** to share the map without an account.
- Live updates for all viewers via server-sent events.

The domain vocabulary is defined in [UBIQUITOUS_LANGUAGE.md](UBIQUITOUS_LANGUAGE.md).

## Tech stack

Next.js (App Router), React, TypeScript, Mantine, Leaflet, PostgreSQL.
Tested with Vitest and Testing Library, linted and formatted with Biome.

## Getting started

Requirements: Node.js (version in [.nvmrc](.nvmrc)) and Docker for PostgreSQL.

```sh
npm install
cp .env.example .env          # then set ADMIN_PASSWORD
docker compose up -d          # PostgreSQL on localhost:5436
npm run db:migrate            # create or update the schema
npm run db:seed               # create the first admin user
npm run dev                   # http://localhost:3000
```

Log in with the `ADMIN_USERNAME` and `ADMIN_PASSWORD` from `.env`.

## Configuration

| Variable           | Purpose                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`     | PostgreSQL connection string.                                                               |
| `ADMIN_USERNAME`   | Username of the first admin, created by `npm run db:seed`. Needed only while there are no users. |
| `ADMIN_PASSWORD`   | Password of the first admin. Needed only while there are no users. See the password rules below. |
| `MAPTILER_API_KEY` | MapTiler key for map tiles. Required in production: without it the app refuses to start. In development the public OSM tile server is used instead. |
| `UPLOADS_DIR`      | Optional. Where uploaded images are stored; defaults to `data/uploads` in the working directory. |
| `TRACCAR_URL`      | Optional. Base URL of a Traccar server, e.g. `https://traccar.example.org`. Without it, the Traccar features are hidden. |
| `TRACCAR_TOKEN`    | Traccar access token. Needed with `TRACCAR_URL`, unless `TRACCAR_USER` and `TRACCAR_PASSWORD` are set. |
| `TRACCAR_USER`, `TRACCAR_PASSWORD` | Traccar login, instead of `TRACCAR_TOKEN`. |

With Traccar configured, the server logs in to Traccar, receives positions over
its WebSocket and falls back to polling the REST API every 15 seconds while the
WebSocket is down, reconnecting on its own. The browser never talks to Traccar;
the credentials stay on the server. Give the app its own Traccar user, set to
read only, that sees only the devices it needs. Half a Traccar configuration
(a URL without credentials, or the reverse) never stops the server: Traccar
stays off, the log warns `Traccar bleibt aus: …` and admins see the reason on
the list of operations.

Every password, the first admin's included, must be 12 characters to 72 bytes
long (an umlaut counts as two bytes) and must not equal the username, ignoring
case. Usernames are unique, ignoring case.

## Development

```sh
npm run check     # type check, lint and tests; must pass before a change is done
npm run format    # apply the Biome formatter
npm run test:watch
```

Database tests need a throwaway PostgreSQL that keeps its data in memory:

```sh
docker compose -f compose.test.yaml up -d    # localhost:5437
```

Each test gets its own database cloned from a migrated template, so tests never
touch the development database. Set `TEST_DATABASE_URL` to use a different
server. Tests that do not use the database run without the container.

## Deployment

The [Dockerfile](Dockerfile) builds a production image. On start the container
runs the migrations, makes sure the first admin exists and then starts the
server on port 3000. [compose.prod.yaml](compose.prod.yaml) shows a
setup with an external database and a volume for uploads, mounted at
`/data/uploads`, where the image stores them. The container counts as healthy
once the server answers, so `docker compose up --wait` waits for migrations and
startup. The container runs as the unprivileged user `node` (uid
1000), so the uploads volume must belong to uid 1000. A new volume does: the
image creates `/data/uploads` owned by `node`, and Docker copies that ownership
into an empty volume on first mount.

The production secrets are in [secrets.prod.env](secrets.prod.env), encrypted
with [sops](https://github.com/getsops/sops); the recipients are in
[.sops.yaml](.sops.yaml). Edit them with `sops secrets.prod.env`.
`bin/deploy-prod` decrypts the file and writes it to the server as `.env`.

## License

Copyright (C) 2026 Jorgen Schaefer

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version. See [LICENSE](LICENSE) for the full text.
