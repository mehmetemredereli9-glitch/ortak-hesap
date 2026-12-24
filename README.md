# Ortak Hesap

**English** · [Türkçe](README.tr.md)

[![CI](https://github.com/mehmetemredereli9-glitch/ortak-hesap/actions/workflows/ci.yml/badge.svg)](https://github.com/mehmetemredereli9-glitch/ortak-hesap/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e)](LICENSE)

**Shared expenses for flatmates and friends.** Enter what was spent; the app works out who owes whom. It keeps working offline, and when two people change the same record it asks instead of guessing.

### ▶ Live demo: [ortak-hesap.onrender.com](https://ortak-hesap.onrender.com)

Press "Try the demo". No sign-up. The interface is Turkish if your browser is, English otherwise; you can switch it on the login screen.

| Home | Analytics | Share bars | Sync |
|---|---|---|---|
| <img src="docs/ekran-ana.png" width="210" alt="Net balance, budget and balances per person"> | <img src="docs/ekran-istatistik.png" width="210" alt="Monthly total, trend and categories"> | <img src="docs/ekran-bolusme.png" width="210" alt="Draggable share bar per person"> | <img src="docs/ekran-esitleme.png" width="210" alt="Records waiting for a connection"> |
| **Audit log** | **Status board** | **Dark theme** | **English** |
| <img src="docs/ekran-gecmis.png" width="210" alt="Who changed what, old and new value"> | <img src="docs/ekran-durum.png" width="210" alt="Response times and error budget"> | <img src="docs/ekran-karanlik.png" width="210" alt="Analytics in the dark theme"> | <img src="docs/ekran-ingilizce.png" width="210" alt="Analytics in English"> |

## What is worth a look

- **Money never drifts.** Amounts are integers in kuruş (cents). Balances are computed from the records, never stored. A test splits and settles 500 random groups and looks for a lost cent.
- **Concurrent writes.** Adding, editing, disputing or deleting a record, joining and removing a member take a PostgreSQL advisory lock per group; a stale edit gets a 409. [RaceTests](api/OrtakHesap.Api.Tests/RaceTests.cs) controls which request reads first and tries each order.
- **Foreign currency.** An expense can be entered in seven other currencies with the rate you type. The server repeats the conversion and refuses a mismatch; the rate never changes afterwards, so settled debts do not move.
- **Offline queue.** Adds, edits and deletes wait on the device and are sent in order. The device creates the record id, so a retry after a lost response does not create a duplicate. On a conflict both versions are shown side by side.
- **Authorization.** A test reads the route list from the running app and calls every group endpoint without a session and as a stranger, so a new endpoint cannot be forgotten.
- **Operations.** Deploys wait for green tests. CI restores a backup into an empty database and stops the database mid-run. Response times are public on the [status page](https://ortak-hesap.onrender.com/status).

## Stack

| | |
|---|---|
| Client | Expo SDK 58, React Native, TypeScript: web and Android from one codebase |
| Server | .NET 10, ASP.NET Core minimal API, EF Core, SignalR |
| Data | PostgreSQL in production, SQLite in development |
| Tests | xUnit, node:test, Playwright (Chromium and WebKit), axe (WCAG 2.1 AA) |
| Operations | Docker, GitHub Actions, Render, Neon, OpenTelemetry |

## Architecture

```mermaid
flowchart LR
  subgraph Device
    UI["Screens<br/>app/"] --> DATA["Data layer<br/>src/session, offline, api"]
    UI --> DOMAIN["Rules<br/>src/domain"]
    DATA <--> CACHE[("Local copy and<br/>unsent records")]
  end
  DATA -- "HTTPS / JSON" --> API["ASP.NET Core API<br/>also serves the site"]
  API -. "group changed (SignalR)" .-> DATA
  API --> DB[("PostgreSQL")]
  GH["GitHub Actions"] -- "deploy when green" --> API
```

One Docker service serves both the site and the API. The live channel only says "this group changed"; the client then fetches the months whose hash changed. If the channel is blocked, it polls every 15 seconds.

| Folder | Contents |
|---|---|
| `app/` | Screens (expo-router: one file per screen) |
| `src/domain/` | Splitting, balances, settlement, statistics, offline queue rules. No UI, no network |
| `api/OrtakHesap.Api/` | API |
| `api/OrtakHesap.Api.Tests/`, `e2e/` | API and browser tests |

## Run it

```powershell
docker compose up --build
```

Site, API and PostgreSQL start together at `http://localhost:8080`.

## Status

A small product running live on free hosting plans. The site was tried on a real Android phone and an iPhone. The Android app was tried on an emulator only and is not in a store; the iOS app has not been built. An in-project security audit (OWASP ASVS and API Top 10, with attacks run against a local copy) found no critical or high issue; the findings are [listed and fixed](docs/guvenlik.md). More in [known limits](docs/sinirlamalar.md).

## Reading the code

The interface, comments and detailed docs are in Turkish; code identifiers and API fields are in English. Words you will meet:

| Turkish | English |
|---|---|
| harcama / ödeme | expense / payment (settlement) |
| pay | share |
| kuruş | 1/100 lira |
| itiraz | dispute |
| fiş | receipt |
| davet kodu | invite code |
| eşitleme / kuyruk | sync / queue |

Docs (Turkish): [architecture and database](docs/mimari.md) · [decisions](docs/adr/README.md) · [API](docs/api.md) · [security](docs/guvenlik.md) · [test report](docs/test-raporu.md) · [performance](docs/performans.md) · [operations](docs/isletim.md) · [development](docs/gelistirme.md) · [changelog](CHANGELOG.md)

## License

[MIT](LICENSE) © 2026 Mehmet Emre Dereli
