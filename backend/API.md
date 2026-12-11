# Backend API: projekty ako hlavný priestor

Všetky cesty majú prefix `/api`. Endpointy vyžadujú existujúcu cookie
autentifikáciu (`voltask_access`); pri mutáciách musí požiadavka obsahovať
rovnaký `Origin` ako nakonfigurovaný `FRONTEND_URL`. Tokeny sa nevracajú v JSON.

## Projekty

### `GET /api/projects`

Vráti projekty dostupné prihlásenému používateľovi. Osobné projekty vidí iba
vlastník. Tímový projekt vidia jeho priradení členovia tímu a vlastníci tímu.

Response `200`:

```json
[
  {
    "id": "clproject1",
    "ownerId": "cluser1",
    "teamId": null,
    "name": "Osobné úlohy",
    "description": null,
    "createdAt": "2026-11-20T12:00:00.000Z",
    "updatedAt": "2026-11-20T12:00:00.000Z",
    "owner": { "id": "cluser1", "displayName": "Mária" },
    "team": null,
    "members": [
      {
        "userId": "cluser1",
        "joinedAt": "2026-11-20T12:00:00.000Z",
        "user": {
          "id": "cluser1",
          "displayName": "Mária",
          "email": "maria@example.com"
        }
      }
    ],
    "hasDiscordWebhook": false,
    "memberCount": 1,
    "taskCount": 0
  }
]
```

### `POST /api/projects`

Vytvorí osobný projekt (bez `teamId`) alebo tímový projekt (s `teamId`).
Tímový projekt môže vytvoriť iba vlastník tímu. Jeho tvorca sa automaticky stane
členom projektu.

Request:

```json
{
  "name": "Plánovanie",
  "description": "Voliteľný opis",
  "teamId": "clteam1"
}
```

`description` a `teamId` sú voliteľné; vynechaný/null `teamId` znamená osobný
projekt. Odpoveď `201` má rovnaký tvar objektu ako položka `GET /api/projects`.

### `GET /api/projects/:id`

Vráti projekt v rovnakom objekte ako zoznam. Pri neexistujúcom alebo
neprístupnom projekte vráti `404`.

### `PATCH /api/projects/:id`

Vlastník osobného projektu alebo vlastník príslušného tímu môže zmeniť názov
a/alebo opis. `teamId` meniť nemožno; prázdny objekt je `400`.

Request:

```json
{ "name": "Nový názov", "description": null }
```

`description: null` vymaže opis. Response `200` je aktualizovaný objekt
projektu rovnakého tvaru ako `GET /api/projects/:id`.

Odpovede projektov vrátane projektov vnorených v `GET /api/teams/:id`
obsahujú `hasDiscordWebhook`; samotná URL sa nevracia žiadnemu používateľovi.

### `PATCH /api/projects/:id/webhook`

Vlastník osobného projektu alebo vlastník príslušného tímu môže nastaviť alebo
odstrániť Discord webhook.

Request:

```json
{ "discordWebhookUrl": "https://discord.com/api/webhooks/<id>/<token>" }
```

Povolené sú iba HTTPS webhook URL na `discord.com` alebo `discordapp.com`.
`discordWebhookUrl: null` webhook odstráni. Response `200` obsahuje iba
`{ "success": true, "hasDiscordWebhook": true }`; URL sa nevracia.

### `POST /api/projects/:id/webhook/test`

Vlastník projektu odošle testovaciu embed správu. Bez nakonfigurovanej URL
vráti `409`; pri nedoručení cez Discord vráti `502` bez zverejnenia URL.

### `DELETE /api/projects/:id`

Rovnaké oprávnenia ako pri PATCH. Odstráni projekt, jeho úlohy a ich závislosti.
Response `200`: `{ "success": true }`.

### `POST /api/projects/:id/members`

Len vlastník tímu môže priradiť člena tímu k tímovému projektu; osobné projekty
sa týmto endpointom nezdieľajú. Člen musí už patriť k tímu projektu.

Request:

```json
{ "userId": "cluser2" }
```

Response `201`:

```json
{
  "userId": "cluser2",
  "joinedAt": "2026-11-20T12:05:00.000Z",
  "user": {
    "id": "cluser2",
    "displayName": "Ján",
    "email": "jan@example.com"
  }
}
```

### `DELETE /api/projects/:id/members/:userId`

Len vlastník tímu môže odobrať člena projektu. Jeho priradenia k úlohám tohto
projektu sa vyčistia (`assigneeId: null`).
Response `200`: `{ "success": true, "projectId": "clproject1", "userId": "cluser2" }`.

## Dashboard

### `GET /api/dashboard/summary`

Response `200`:

```json
{ "teamCount": 0, "projectCount": 1, "taskCount": 3 }
```

Počty projektov a úloh zahŕňajú len projekty dostupné používateľovi; používatelia
bez tímu preto dostanú platný súhrn s `teamCount: 0`.

## Úlohy

Úlohy patria projektu. `teamId` už nie je platný parameter ani pole task
endpointov; volajúci musí používať `projectId`. Neprístupný projekt vracia `404`.
Odpoveď úlohy:

```json
{
  "id": "cltask1",
  "title": "Pripraviť návrh",
  "description": null,
  "status": "TODO",
  "createdAt": "2026-11-20T12:10:00.000Z",
  "updatedAt": "2026-11-20T12:10:00.000Z",
  "projectId": "clproject1",
  "creatorId": "cluser1",
  "assigneeId": null
}
```

### `GET /api/tasks?projectId=clproject1&page=1&limit=50`

`projectId` je voliteľný. Ak chýba, vráti úlohy zo všetkých projektov
dostupných používateľovi. Ak je zadaný, vráti iba úlohy daného dostupného
projektu. Paginácia je povinná na úrovni servera: `page` (1 až 1000, predvolene `1`)
a `limit` (1 až 100, predvolene `50`).

Response `200`: pole objektov úloh uvedeného tvaru (vrátane `dependencies` a `dependents`).

### `POST /api/tasks`

Vytvorí úlohu v dostupnom projekte. Používateľ musí byť členom projektu alebo
vlastníkom tímu daného projektu. Voliteľný riešiteľ musí byť explicitným členom
projektu (samotné členstvo v tíme nestačí).

Request:

```json
{
  "projectId": "clproject1",
  "title": "Pripraviť návrh",
  "description": "Voliteľný opis",
  "status": "TODO",
  "assigneeId": "cluser2"
}
```

`description`, `status` a `assigneeId` sú voliteľné; predvolený stav je `TODO`.
Response `201` je vytvorená úloha uvedeného tvaru.
Po úspešnom uložení sa prípadná notifikácia odošle na webhook projektu
asynchrónne; jej zlyhanie nemení odpoveď API.

### `PATCH /api/tasks/:id`

Upraví údaje existujúcej úlohy (`title`, `description`, `status`, `assigneeId`)
v danom projekte. Vyžaduje sa `projectId` a aspoň jedno menené pole. Ak je
`assigneeId` neprázdny reťazec, používateľ musí byť členom projektu.

Request:

```json
{
  "projectId": "clproject1",
  "title": "Upravený názov",
  "description": "Nový popis",
  "assigneeId": "cluser2"
}
```

Response `200` je aktualizovaná úloha vrátane závislostí. Po uložení server
emituje WebSocket event `task:updated`.
Zmena stavu a riešiteľa môže po uložení vyvolať asynchrónnu Discord notifikáciu.

### `PATCH /api/tasks/:id/status`

Zmení stav úlohy v danom projekte. Požaduje sa kontext `projectId`.

Request:

```json
{ "projectId": "clproject1", "status": "IN_PROGRESS" }
```

Povolené stavy: `TODO`, `IN_PROGRESS`, `DONE`. Response `200` je aktualizovaná
úloha uvedeného tvaru.

### `POST /api/tasks/:id/dependencies`

Pridá závislosť úlohy `:id` na inú úlohu `dependsOnId` v tom istom projekte.
Overuje existenciu oboch úloh v projekte, zakazuje seba-závislosť aj vytvorenie
cyklu v grafe závislostí.

Request:

```json
{ "projectId": "clproject1", "dependsOnId": "cltask0" }
```

Response `201` je aktualizovaná úloha vrátane `dependencies` a `dependents`.

### `DELETE /api/tasks/:id/dependencies/:dependsOnId?projectId=clproject1`

Odstráni závislosť medzi úlohami v danom projekte. Response `200` je
aktualizovaná úloha.

### `DELETE /api/tasks/:id?projectId=clproject1`

Zmaže úlohu len v zadanom dostupnom projekte; závislosti od/z tejto úlohy sa
odstránia cez FK cascade. Response `200`: `{ "success": true }`.

## Pozvánky do tímov

Vlastník tímu (`OWNER`) môže pozvať existujúceho používateľa do tímu podľa
e-mailovej adresy. Pozvánka má platnosť 7 dní a stav `PENDING`, `ACCEPTED` alebo
`DECLINED`. Pri každej pozvánke sa vracia tento tvar objektu:

```json
{
  "id": "clinvite1",
  "teamId": "clteam1",
  "invitedUserId": "cluser2",
  "invitedById": "cluser1",
  "status": "PENDING",
  "createdAt": "2026-12-04T15:30:00.000Z",
  "respondedAt": null,
  "expiresAt": "2026-12-11T15:30:00.000Z",
  "team": {
    "id": "clteam1",
    "name": "Vývojový tím",
    "description": "Hlavný tím"
  },
  "invitedUser": {
    "id": "cluser2",
    "email": "jan@example.com",
    "displayName": "Ján"
  },
  "invitedBy": {
    "id": "cluser1",
    "email": "maria@example.com",
    "displayName": "Mária"
  }
}
```

### `POST /api/teams/:id/invitations`

Len vlastník tímu (`OWNER`) môže vytvoriť pozvánku. Overuje existenciu účtu,
členstvo v tíme, limity tímov/členov a zabraňuje duplicitnej aktívnej pozvánke
(`409`). Ak predchádzajúca pozvánka už vypršala, automaticky sa nahradí novou.

Request:

```json
{ "email": "jan@example.com" }
```

Response `201`: objekt pozvánky uvedeného tvaru.

### `GET /api/teams/:id/invitations`

Len vlastník tímu (`OWNER`) vráti aktívne čakajúce (`PENDING` a nevypršané)
pozvánky daného tímu zoradené od najnovšej.

Response `200`: pole objektov pozvánok.

### `DELETE /api/teams/:id/invitations/:invitationId`

Len vlastník tímu (`OWNER`) zruší čakajúcu (`PENDING`) pozvánku daného tímu.

Response `200`: `{ "success": true }`.

### `GET /api/invitations/me`

Vráti všetky aktívne čakajúce (`PENDING` a nevypršané) pozvánky prihláseného
používateľa zoradené od najnovšej.

Response `200`: pole objektov pozvánok.

### `POST /api/invitations/:id/accept`

Prijme čakajúcu pozvánku adresovanú prihlásenému používateľovi, pridá ho do tímu
s rolou `MEMBER` a označí pozvánku ako `ACCEPTED`. Pri vypršanej pozvánke vráti
`410`, pri už spracovanej `409`.

Response `201`:

```json
{
  "invitation": {
    "id": "clinvite1",
    "status": "ACCEPTED",
    "respondedAt": "2026-12-04T15:40:00.000Z"
  },
  "membership": {
    "teamId": "clteam1",
    "userId": "cluser2",
    "role": "MEMBER",
    "joinedAt": "2026-12-04T15:40:00.000Z",
    "user": {
      "id": "cluser2",
      "email": "jan@example.com",
      "displayName": "Ján"
    }
  }
}
```

### `POST /api/invitations/:id/decline`

Odmietne čakajúcu pozvánku adresovanú prihlásenému používateľovi a označí ju ako
`DECLINED`. Pri vypršanej pozvánke vráti `410`, pri už spracovanej `409`.

Response `201`: aktualizovaný objekt pozvánky so stavom `DECLINED`.

## Notifikácie

Notifikácie sa ukladajú do databázy a zároveň sa pri vzniku posielajú v reálnom
čase cez WebSocket udalosť `notification:new` do osobnej miestnosti používateľa
(`user:<userId>`), do ktorej je prihlásený klient pripojený automaticky po
úspešnom WebSocket handshake.

Podporované typy notifikácií (`type`):
- `TEAM_INVITATION` — používateľ dostal pozvánku do tímu
- `TASK_ASSIGNED` — používateľovi bola priradená úloha (pri vytvorení alebo úprave)
- `TASK_UNBLOCKED` — všetky prerekvizity priradenej úlohy boli dokončené

### `GET /api/notifications?page=1&limit=20&unreadOnly=false`

Vráti stránkovaný zoznam notifikácií prihláseného používateľa a aktuálny počet
neprečítaných notifikácií. Všetky query parametre sú voliteľné (`page`: 1–1000,
predvolene `1`; `limit`: 1–100, predvolene `20`; `unreadOnly`: `true`/`false`,
predvolene `false`).

Response `200`:

```json
{
  "items": [
    {
      "id": "clnotif1",
      "userId": "cluser2",
      "type": "TEAM_INVITATION",
      "title": "Pozvánka do tímu",
      "message": "Používateľ Mária vás pozval do tímu „Vývojový tím“.",
      "link": "/teams",
      "readAt": null,
      "createdAt": "2026-12-11T15:15:00.000Z"
    }
  ],
  "unreadCount": 1,
  "total": 1,
  "page": 1,
  "limit": 20
}
```

### `PATCH /api/notifications/:id/read`

Označí konkrétnu notifikáciu prihláseného používateľa ako prečítanú. Ak
notifikácia neexistuje alebo patrí inému používateľovi, vráti `404`.

Response `200`: aktualizovaný objekt notifikácie s vyplneným `readAt`.

### `PATCH /api/notifications/read-all`

Označí všetky neprečítané notifikácie prihláseného používateľa ako prečítané.

Response `200`:

```json
{ "success": true, "updatedCount": 3 }
```

## Tímové API a WebSocket

`GET /api/teams/:id` už nevracia tímovú kolekciu `tasks`; namiesto nej vracia
prístupné projekty v poli `projects` (s počtami členov a úloh). Tímové prehľady
počítajú iba úlohy projektov dostupných používateľovi.

WebSocket handshake naďalej vyžaduje platnú prístupovú cookie, platnú serverovú
session a povolený `Origin`. Klient sa pripojí k projektovej miestnosti udalosťou
`joinProject` s payloadom `"clproject1"`. Odpoveď je
`{ "joined": "clproject1" }`; neprihlásený alebo neoprávnený klient sa do
miestnosti nedostane. Existujúca udalosť `joinTeam` zostáva podporovaná.

### WebSocket eventy (server → klient)

Po úspešnom DB zápise server emituje tieto eventy do room-u `project:<projectId>`:

#### `task:created`

Emitovaný po vytvorení úlohy. Payload je kompletný objekt úlohy:

```json
{
  "id": "cltask1",
  "title": "Pripraviť návrh",
  "description": null,
  "status": "TODO",
  "createdAt": "2026-11-20T12:10:00.000Z",
  "updatedAt": "2026-11-20T12:10:00.000Z",
  "projectId": "clproject1",
  "creatorId": "cluser1",
  "assigneeId": null
}
```

#### `task:updated`

Emitovaný po zmene stavu úlohy. Payload je kompletný aktualizovaný objekt úlohy
(rovnaký tvar ako `task:created`).

#### `task:deleted`

Emitovaný po zmazaní úlohy.

```json
{
  "projectId": "clproject1",
  "taskId": "cltask1"
}
```

#### `notification:new`

Emitovaný do osobného room-u `user:<userId>` hneď po vytvorení novej
perzistentnej notifikácie. Payload má rovnaký tvar ako položka v poli `items`
z `GET /api/notifications`.
