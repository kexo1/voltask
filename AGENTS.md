# Pokyny pre prácu na projekte

## Cieľ a rozloženie

Voltask je tímový projekt pre predmet Tímový projekt na UCM. Riešením je React
aplikácia a NestJS API na evidenciu tímov, projektov a úloh.

- `frontend/src/` — React + TypeScript aplikácia.
- `frontend/web/` — samostatná povinná projektová stránka pre školu. Nie je to
  súčasť React aplikácie ani Docker Compose stacku; zachovaj ju a upravuj ju iba
  v rámci príslušnej úlohy.
- `backend/src/` — NestJS API, WebSocket gateway a backendové moduly.
- `backend/prisma/schema.prisma` — databázový model.
- `backend/prisma/migrations/` — verzované Prisma migrácie.
- `backend/API.md` — dokumentácia HTTP a WebSocket kontraktov.

## Tímová práca a vetvy

- `main` — stabilná verzia na odovzdanie/prezentáciu; bez priameho pushu.
- `develop` — integračná vetva tímu; bez priameho pushu.
- Pracuj vo vlastnej vetve založenej z `develop`:
  - `feature/<stručný-názov>` — nová funkcionalita
  - `fix/<stručný-názov>` — oprava chyby
  - `docs/<stručný-názov>` — dokumentácia
  - `chore/<stručný-názov>` — údržba, konfigurácia alebo tooling
- Zmeny posielaj cez PR do `develop`. Pred zlúčením musí PR prejsť CI a review
  spolužiakom. PR do `main` sa vytvára z `develop`.
- Jedna vetva/PR má riešiť jednu dohodnutú úlohu. Ak úloha mení API alebo
  databázový model, dohodni kontrakt s kolegami pracujúcimi na druhej časti.
- Používaj stručné commit správy, napr. `feat: pridaný endpoint pre pozvánky`.
- Neupravuj `frontend/web/`, iba ak to developer výslovne vyžaduje.

## Konvencie implementácie

- Píš TypeScript striktne a používaj existujúce vzory v príslušnej časti
  aplikácie. Novú backendovú oblasť drž v jej vlastnom NestJS module.
- Všetky používateľské chybové a validačné správy na backende aj frontende píš
  po slovensky.
- PostgreSQL je databáza a Prisma je ORM. Zmeny modelu rob v
  `backend/prisma/schema.prisma` a vytvor novú pomenovanú migráciu; neupravuj
  ani nemaž staré migrácie, ktoré už mohli byť použité spoluhráčmi.
- Zmeny API a používateľského rozhrania drž konzistentné s pomenovaním endpointov,
  DTO a dátových typov. Nepridávaj tajomstvá, reálne webhooky ani lokálne `.env`
  súbory do Gitu.
- Úlohy môžu byť navzájom závislé (node-based tasks). Pri implementácii
  závislostí over, že úloha nemôže závisieť sama od seba ani vytvoriť cyklus.
- Neodstraňuj ani nepresúvaj školskú stránku v `frontend/web/` bez dohody.

## Kľúčové konfiguračné súbory

| Súbor | Účel |
|---|---|
| `docker-compose.yml` | Služby `postgres`, `api` (NestJS) a `frontend` (Vite), porty a volume |
| `.env.example` | Vzor premenných prostredia bez tajomstiev |
| `backend/prisma/schema.prisma` | Databázová schéma (zdroj pravdy pre Prisma) |
| `backend/prisma.config.ts` | Konfigurácia ciest pre Prisma schému a migrácie |
| `frontend/vite.config.ts` | Vite dev server a proxy pre `/api` a `/socket.io` |
| `.github/workflows/ci.yml` | Automatický lint, build a E2E testy pri pushi a PR |

## Lokálna kontrola

Backend (z `backend/`):

```sh
npm run db:generate
npm run lint
npm run build
```

Frontend (z `frontend/`):

```sh
npm run lint
npm run build
```

Celý vývojový stack možno spustiť z koreňa repozitára príkazom
`docker compose up --build`; Prisma migrácie sa pri štarte backendu aplikujú
príkazmi `prisma generate` a `prisma migrate deploy`. Prisma client sa generuje
pri štarte API kontajnera až po pripojení `backend/src` volume, aby bind mount
neprekryl vygenerované súbory.
