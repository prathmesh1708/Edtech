# Setup

## Why the backend "loses its files"

`npm install` does not delete anything in this project. What actually goes
missing is `edtech-backend/.env`.

That file is git-ignored on purpose (it holds your MongoDB URI and JWT secret),
which means it is **not** in the repository. So it does not come back from:

- `git clone`
- `git pull`
- `git reset --hard` / "Discard all changes" in VS Code
- copying the project to another machine

Because `npm install` is usually the first thing you run after a fresh clone,
it looks like `npm install` deleted the backend. It didn't — the file was
never there in that copy.

`npm run dev` in the backend now checks for this and tells you exactly what
is missing instead of starting a server where every request silently fails.

## Keep your .env safe

Store a copy of your real `edtech-backend/.env` somewhere **outside** this
folder — a password manager or a note. Never commit it.

## Running the project

Backend:

    cd edtech-backend
    npm install
    cp .env.example .env     # then fill in MONGO_URI and JWT_SECRET
    npm run dev              # http://localhost:5001

Frontend:

    cd edtech-frontend
    npm install
    npm run dev              # http://localhost:5173

The frontend falls back to `http://localhost:5001/api` when
`edtech-frontend/.env` is absent, so it works without one locally. Set
`VITE_API_URL` when pointing at a deployed backend.

## Uploaded PDFs and videos

Uploads are saved on the disk of the server that receives them, in
`edtech-backend/uploads`. The database holds only the link. The folder is
git-ignored, so `git push` / `git pull` never copies it: back it up, and keep it
when you redeploy.

Upload study material from the live site's admin panel. A backend on your
computer that is connected to the online database refuses uploads, because the
file would stay on your computer and students would get a 404. To try uploads
locally, point `MONGO_URI` at a local database, or set `ALLOW_LOCAL_UPLOADS=true`
knowing those links will not work on the live site.

### Seeing the live site's files locally

The same split works the other way round: a local backend on the online database
knows about every file the live server holds but has none of them, so View and
Download give `{"message":"Not Found - /api/uploads/<name>"}`. Fetch them:

    cd edtech-backend
    ./scripts/sync-uploads.sh --dry-run   # list what is missing
    ./scripts/sync-uploads.sh             # fetch it

It only ever downloads, never uploads, and never overwrites or deletes a local
file — anything you made with `ALLOW_LOCAL_UPLOADS=true` is left alone, and a
second run transfers nothing. It needs SSH access to the live server
(`ssh-copy-id studywisely@studywisely.in` once, so it does not ask for a
password). Point it elsewhere with `UPLOADS_REMOTE_HOST`, `UPLOADS_REMOTE_USER`,
`UPLOADS_REMOTE_PATH` and `UPLOADS_REMOTE_PORT`.

## Note on the repo root

The root `package.json` / `package-lock.json` exist only for Vercel. Running
`npm install` at the root installs nothing — always `cd` into
`edtech-backend` or `edtech-frontend` first.

DIKSHA content integration (env vars, endpoints, licensing): see [DIKSHA_INTEGRATION.md](DIKSHA_INTEGRATION.md).

AI Learning Assistant (Gemini setup, env vars, endpoints, launch checklist): see [AI_ASSISTANT.md](AI_ASSISTANT.md).
