# Voltask

Voltask je webová aplikácia na správu tímov, projektov a úloh s Kanban
nástenkou, závislosťami medzi úlohami, real-time synchronizáciou a notifikáciami.

## Hlavné funkcie

- **Osobné a tímové projekty:** Používateľ môže spravovať vlastné osobné projekty
  aj zdieľané tímové projekty s priradenými členmi.
- **Tímy, roly a pozvánky:** Roly `OWNER`, `ADMIN` a `MEMBER`, vstup do tímu
  cez pozvánky so 7-dňovou platnosťou a voliteľné farby avatarov členov.
- **Kanban nástenka a závislosti úloh:** Presúvanie úloh drag-and-drop medzi
  stavmi `TODO`, `IN_PROGRESS` a `DONE`, smerované závislosti úloh s ochranou
  proti cyklom a blokovaním prechodu pri nedokončených prerekvizitách.
- **Real-time aktualizácie a notifikácie:** Okamžitá synchronizácia úloh cez
  WebSocket (Socket.IO) a perzistentné centrum notifikácií (pozvánky do tímu,
  priradenie úlohy, odblokovanie závislej úlohy).
- **Discord integrácia:** Voliteľné odosielanie embed notifikácií o zmenách úloh
  cez vlastný Discord webhook nastavený pre konkrétny projekt.
- **Bezpečná autentifikácia:** `HttpOnly` cookie JWT prístupové tokeny,
  serverové relácie s rotáciou refresh tokenov a detekciou ich opakovaného
  použitia, CSRF kontrola `Origin`, `Helmet` a rate-limiting.

## Technologický stack

| Vrstva | Technológie |
|---|---|
| Frontend | React, TypeScript, Vite, React Router, `@dnd-kit/core`, `socket.io-client` |
| Backend | NestJS, TypeScript, Prisma ORM, Socket.IO, Helmet, `@nestjs/throttler` |
| Databáza | PostgreSQL 16 |
| Infraštruktúra | Docker, Docker Compose, GitHub Actions CI |

## Spustenie aplikácie

Požiadavky: **Docker** a **Docker Compose**.

1. Skopíruj `.env.example` do `.env`.
2. Vygeneruj `JWT_SECRET` (minimálne 32 náhodných bajtov), napríklad v PowerShelli:

   ```powershell
   [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
   ```

   alebo v Linuxe/macOS:

   ```sh
   openssl rand -base64 32
   ```

   Výsledok vlož do `.env` ako hodnotu `JWT_SECRET`.
3. Spusti celý stack z koreňa repozitára:

   ```sh
   docker compose up --build
   ```

   Pri štarte backend automaticky vygeneruje Prisma klienta a aplikuje všetky
   databázové migrácie (`prisma migrate deploy`).

4. Aplikácia a služby sú dostupné na adresách:

   | Služba | Adresa |
   |---|---|
   | Webová aplikácia (React / Vite) | http://localhost:5173 |
   | Backend API health check (NestJS) | http://localhost:3000/api/health |
   | PostgreSQL | `localhost:5432` |

Užitočné Docker príkazy:

```sh
docker compose up --build       # spustenie alebo prestavanie služieb
docker compose logs -f api      # logy backendu
docker compose down             # zastavenie kontajnerov (dáta DB ostanú zachované)
docker compose down -v          # zastavenie a vymazanie lokálnej databázy
```

## Štruktúra projektu

```text
.
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma       # Definícia databázového modelu
│   │   └── migrations/         # Verzované SQL migrácie
│   ├── src/
│   │   ├── auth/               # Registrácia, prihlásenie, cookies, relácie, guardy
│   │   ├── database/           # PrismaService a pripojenie na PostgreSQL
│   │   ├── events/             # Socket.IO gateway (projektové a používateľské room-y)
│   │   ├── health/             # Health-check endpoint (/api/health)
│   │   ├── invitations/        # Pozvánky do tímov (vytvorenie, prijatie, odmietnutie)
│   │   ├── notifications/      # Perzistentné notifikácie a Discord webhook služba
│   │   ├── projects/           # Projekty, členovia projektov, webhooky, dashboard súhrn
│   │   ├── tasks/              # Úlohy, stavy a závislosti (s detekciou cyklov)
│   │   └── teams/              # Tímy, členstvo, roly a tímový progres
│   ├── test/                   # E2E testy (Vitest + Supertest)
│   └── API.md                  # Detailný prehľad REST a WebSocket API
├── frontend/
│   └── src/
│       ├── assets/             # Logo, favicon a SVG ikony
│       ├── components/         # Navigácia, modály, spoločné UI prvky a AppShell štýly
│       ├── features/
│       │   ├── kanban/         # Kanban stĺpce, karty, formulár a detail úlohy
│       │   ├── notifications/  # Centrum notifikácií v navigácii
│       │   └── realtime/       # Socket.IO klient, provider a stav pripojenia
│       ├── pages/              # Stránky (Dashboard, Projekty, Nástenka, Tímy, Profil, Auth)
│       └── shared/api/         # Centrálny apiFetch s automatickým refreshom pri 401
├── docker-compose.yml          # Definícia služieb postgres, api a frontend
└── .env.example                # Vzor lokálnej konfigurácie
```

## Architektúra a fungovanie

### Autentifikácia a bezpečnosť
- Backend ukladá prístupový a obnovovací token do `HttpOnly` cookies
  (`voltask_access`, `voltask_refresh`).
- Každé prihlásenie vytvára záznam v `AuthSession`. Pri obnove cez
  `POST /api/auth/refresh` sa refresh token rotuje a starý hash sa uloží do
  `UsedRefreshToken`; pri pokuse o opätovné použitie už rotovaného tokenu sa
  celá relácia zneplatní.
- Mutujúce požiadavky kontroluje `CsrfGuard` (overenie hlavičky `Origin` voči
  `FRONTEND_URL`). Globálny `ThrottlerGuard` a `Helmet` chránia API pred
  zneužitím.

### Projekty, tímy a úlohy
- Nový používateľ môže okamžite vytvárať osobné projekty bez potreby tímu.
- V tíme možno nových členov pridať výhradne cez pozvánku
  (`POST /api/teams/:id/invitations`), ktorú pozvaný používateľ prijme alebo
  odmietne. Členov tímu potom vlastník alebo správca priraďuje k tímovým
  projektom.
- Úlohy patria projektu a podporujú závislosti (`TaskDependency`). Backend
  pri pridávaní závislosti kontroluje cykly a bráni presunu úlohy do
  `IN_PROGRESS` alebo `DONE`, kým nie sú všetky jej prerekvizity v stave `DONE`.

### Real-time a notifikácie
- Po úspešnom WebSocket handshake sa klient automaticky pripojí do svojej
  osobnej miestnosti `user:<userId>` (udalosť `notification:new`) a pri otvorení
  nástenky do projektovej miestnosti `project:<projectId>` (`task:created`,
  `task:updated`, `task:deleted`).
- Pre každý projekt možno v jeho nastaveniach pridať vlastný Discord webhook
  (URL sa validuje iba na oficiálnu doménu Discordu).
- Podrobný opis všetkých endpointov a payloadov sa nachádza v
  [`backend/API.md`](backend/API.md).

## Databázová schéma

Aplikácia používa PostgreSQL spravovanú cez Prisma ORM. Zdrojom schémy je
[`backend/prisma/schema.prisma`](backend/prisma/schema.prisma).

```mermaid
erDiagram
    TEAM ||--o{ TEAM_MEMBER : "má členov"
    TEAM ||--o{ TEAM_INVITATION : "má pozvánky"
    TEAM o|--o{ PROJECT : "združuje"
    PROJECT ||--o{ PROJECT_MEMBER : "má členov"
    PROJECT ||--o{ TASK : "obsahuje"
    TASK ||--o{ TASK_DEPENDENCY : "závisí od / blokuje"

    USER ||--o{ TEAM_MEMBER : "je členom"
    USER ||--o{ TEAM_INVITATION : "prijal / odoslal"
    USER ||--o{ PROJECT : "vlastní"
    USER ||--o{ PROJECT_MEMBER : "priradený k"
    USER ||--o{ TASK : "vytvoril / rieši"

    USER ||--o{ NOTIFICATION : "dostáva"
    USER ||--o{ AUTH_SESSION : "má relácie"
    AUTH_SESSION ||--o{ USED_REFRESH_TOKEN : "rotované tokeny"

    TEAM {
        string id PK
        string name
        string description
        datetime createdAt
        datetime updatedAt
    }
    TEAM_MEMBER {
        string teamId PK, FK
        string userId PK, FK
        TeamRole role
        string avatarColor
        datetime joinedAt
    }
    TEAM_INVITATION {
        string id PK
        string teamId FK
        string invitedUserId FK
        string invitedById FK
        TeamInvitationStatus status
        datetime respondedAt
        datetime expiresAt
        datetime createdAt
    }
    PROJECT {
        string id PK
        string ownerId FK
        string teamId FK
        string name
        string description
        string discordWebhookUrl
        datetime createdAt
        datetime updatedAt
    }
    PROJECT_MEMBER {
        string projectId PK, FK
        string userId PK, FK
        datetime joinedAt
    }
    TASK {
        string id PK
        string projectId FK
        string creatorId FK
        string assigneeId FK
        string title
        string description
        TaskStatus status
        datetime createdAt
        datetime updatedAt
    }
    TASK_DEPENDENCY {
        string taskId PK, FK
        string dependsOnId PK, FK
        datetime createdAt
    }
    USER {
        string id PK
        string email UK
        string displayName
        string passwordHash
        datetime createdAt
        datetime updatedAt
    }
    NOTIFICATION {
        string id PK
        string userId FK
        NotificationType type
        string title
        string message
        string link
        datetime readAt
        datetime createdAt
    }
    AUTH_SESSION {
        string id PK
        string userId FK
        string refreshTokenHash UK
        boolean rememberMe
        datetime lastUsedAt
        datetime expiresAt
        datetime createdAt
    }
    USED_REFRESH_TOKEN {
        string id PK
        string sessionId FK
        string tokenHash UK
        datetime createdAt
    }
```

### Prehľad tabuliek

| Tabuľka | Účel | Kľúčové väzby a pravidlá |
|---|---|---|
| `User` | Používateľské účty | Unikátny `email`, hash hesla (`bcryptjs`). |
| `AuthSession` | Aktívne prihlasovacie relácie | Unikátny `refreshTokenHash`; kaskádové mazanie pri zmazaní `User`. |
| `UsedRefreshToken` | História použitých refresh tokenov | Slúži na detekciu zneužitia rotovaného tokenu; kaskádové mazanie s `AuthSession`. |
| `Team` | Pracovné tímy | Pri zmazaní sa kaskádovo zmažú členstvá, pozvánky aj tímové projekty. |
| `TeamMember` | Členstvo používateľa v tíme | Zložený PK `(teamId, userId)`, rola (`OWNER` / `ADMIN` / `MEMBER`), voliteľná `avatarColor`. |
| `TeamInvitation` | Pozvánky do tímu | Stav (`PENDING` / `ACCEPTED` / `DECLINED`) a expirácia `expiresAt`. |
| `Project` | Osobné (`teamId = NULL`) a tímové projekty | Voliteľná `discordWebhookUrl`; pri zmazaní sa kaskádovo zmažú členovia aj úlohy. |
| `ProjectMember` | Priradenie člena tímu k projektu | Zložený PK `(projectId, userId)`. |
| `Task` | Kanban úlohy v projekte | Stav (`TODO` / `IN_PROGRESS` / `DONE`), autor (`Restrict`) a voliteľný riešiteľ (`SetNull`). |
| `TaskDependency` | Závislosti medzi úlohami | Zložený PK `(taskId, dependsOnId)` zabraňuje duplicitám; kaskádové mazanie s úlohou. |
| `Notification` | Perzistentné notifikácie používateľa | Typ (`TEAM_INVITATION` / `TASK_ASSIGNED` / `TASK_UNBLOCKED`), stav prečítania `readAt`. |

## Lokálny build a testy

Backend (`backend/`):

```sh
npm run db:generate
npm run lint
npm run build
npm run test:e2e
```

Frontend (`frontend/`):

```sh
npm run lint
npm run build
```
