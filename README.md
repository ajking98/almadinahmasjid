# almadinahmasjid
Al-Madinah Masjid website

Static site with a shared-code admin editor at `/admin/` for prayer-time changes and page content. The editor can be explored locally without credentials. Publishing requires a one-time Cloudflare Worker setup; see [ADMIN-SETUP.md](ADMIN-SETUP.md).

The base yearly timetable remains in `times.csv`. Editable content, Friday times, and dated prayer-time overrides live in `data/site.json`. Secrets belong only in the Worker, never in this repository.
