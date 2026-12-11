# Backend API: projekty ako hlavný priestor

Všetky cesty majú prefix `/api`. Endpointy vyžadujú existujúcu cookie
autentifikáciu (`voltask_access`); pri mutáciách musí požiadavka obsahovať
rovnaký `Origin` ako nakonfigurovaný `FRONTEND_URL`. Tokeny sa nevracajú v JSON.

## Projekty

### `GET /api/projects`

Vráti projekty dostupné prihlásenému používateľovi. Osobné projekty vidí iba
vlastník. Tímový projekt vidia jeho priradení členovia tímu a používatelia s rolou `OWNER` alebo `ADMIN` v tíme.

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
Tímový projekt môže vytvoriť `OWNER` alebo `ADMIN` tímu. Jeho tvorca sa automaticky stane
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

Vlastník osobného projektu alebo `OWNER` či `ADMIN` príslušného tímu môže zmeniť názov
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

Vlastník osobného projektu alebo `OWNER` či `ADMIN` príslušného tímu môže nastaviť alebo
odstrániť Discord webhook.

Request:

```json
{ "discordWebhookUrl": "https://discord.com/api/webhooks/<id>/<token>" }
```

Povolené sú iba HTTPS webhook URL na `discord.com` alebo `discordapp.com`.
`discordWebhookUrl: null` webhook odstráni. Response `200` obsahuje iba
`{ "success": true, "hasDiscordWebhook": true }`; URL sa nevracia.

### `POST /api/projects/:id/webhook/test`

Vlastník osobného projektu alebo `OWNER` či `ADMIN` tímu odošle testovaciu embed správu. Bez nakonfigurovanej URL
vráti `409`; pri nedoručení cez Discord vráti `502` bez zverejnenia URL.

### `DELETE /api/projects/:id`

Rovnaké oprávnenia ako pri PATCH. Odstráni projekt, jeho úlohy a ich závislosti.
Response `200`: `{ "success": true }`.

### `POST /api/projects/:id/members`

`OWNER` alebo `ADMIN` tímu môže priradiť člena tímu k tímovému projektu; osobné projekty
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

`OWNER` alebo `ADMIN` tímu môže odobrať člena projektu. Táto akcia chráni
vlastníka tímu, tvorcu projektu a vlastné členstvo konajúceho používateľa. Priradenia odobratého člena k úlohám tohto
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
vlastníkom alebo správcom tímu daného projektu. Voliteľný riešiteľ musí byť explicitným členom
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

## Tímy

Všetky endpointy tímov vyžadujú prihlásenie cez cookie `voltask_access`.
Pri mutáciách je povinná hlavička `Origin`, ktorá sa musí zhodovať s
`FRONTEND_URL`. Zakladateľ tímu je jeho jediný `OWNER`. Roly `OWNER` a `ADMIN`
umožňujú upravovať tím a spravovať jeho členov a projekty. Celý tím môže
odstrániť iba `OWNER`.

### `GET /api/teams`

Vráti tímy, ktorých členom je prihlásený používateľ, zoradené od najnovšieho.
Response `200` je pole:

```json
[
  {
    "id": "clteam1",
    "name": "Vývojový tím",
    "description": "Hlavný tím",
    "createdAt": "2026-11-20T12:00:00.000Z",
    "updatedAt": "2026-11-20T12:00:00.000Z",
    "memberCount": 2,
    "progress": {
      "total": 3,
      "todo": 1,
      "inProgress": 1,
      "done": 1
    }
  }
]
```

### `POST /api/teams`

Vytvorí tím a priradí jeho tvorcovi rolu `OWNER`. Používateľ môže byť členom
najviac 10 tímov; prekročenie limitu vráti `409`.

Request:

```json
{ "name": "Vývojový tím", "description": "Hlavný tím" }
```

`name` je povinný reťazec s dĺžkou 1 až 80 znakov. `description` je voliteľný
reťazec s maximálnou dĺžkou 500 znakov.
Response `201` je vytvorený tím:

```json
{
  "id": "clteam1",
  "name": "Vývojový tím",
  "description": "Hlavný tím",
  "createdAt": "2026-11-20T12:00:00.000Z",
  "updatedAt": "2026-11-20T12:00:00.000Z"
}
```

### `GET /api/teams/:id`

Vráti detail tímu iba jeho členovi. Response `200` obsahuje základné polia tímu,
`members` (rola, dátum vstupu a používateľ s ID, menom a e-mailom),
`projects` dostupné prihlásenému používateľovi a `progress` so súčtom úloh
podľa stavu. Projekty obsahujú `id`, `name`, `description`, `createdAt`,
`hasDiscordWebhook` a `_count` členov a úloh. Neexistujúci tím ani tím, ktorého
členom používateľ nie je, vráti `404`.

### `PATCH /api/teams/:id`

`OWNER` alebo `ADMIN` môže upraviť názov alebo opis tímu. Aspoň jedno z polí `name` alebo
`description` musí byť zadané; prázdny objekt vráti `400`. Platí rovnaká
validácia dĺžky ako pri vytvorení.

Request:

```json
{ "name": "Nový názov", "description": "Nový opis" }
```

Response `200` je aktualizovaný objekt tímu s poľami `id`, `name`,
`description`, `createdAt` a `updatedAt`.

### `DELETE /api/teams/:id`

Len `OWNER` môže odstrániť tím. Odstránením tímu sa odstránia aj jeho projekty,
členstvá a pozvánky. Response `200`: `{ "success": true }`.

### `POST /api/teams/:id/members`

`OWNER` alebo `ADMIN` môže pridať do tímu existujúceho používateľa podľa e-mailu.
Používateľ môže byť členom najviac 10 tímov a tím môže mať najviac 100 členov.

Request:

```json
{ "email": "jan@example.com" }
```

Response `201`:

```json
{
  "teamId": "clteam1",
  "userId": "cluser2",
  "role": "MEMBER",
  "joinedAt": "2026-11-20T12:05:00.000Z",
  "user": {
    "id": "cluser2",
    "email": "jan@example.com",
    "displayName": "Ján"
  }
}
```

Neexistujúci používateľ vráti `404`; duplicitné členstvo alebo prekročenie
členského limitu vráti `409`.

### `DELETE /api/teams/:id/members/me`

Používateľ s rolou `MEMBER` alebo `ADMIN` môže opustiť tím. Odchod odstráni
jeho členstvá v projektoch tímu a zruší jeho priradenia k ich úlohám.
Vlastník pri pokuse o odchod dostane `403`. Response `200`: `{ "success": true }`.

### `DELETE /api/teams/:id/members/:userId`

`OWNER` alebo `ADMIN` môže odstrániť člena tímu. Vlastník tímu aj vlastné
členstvo konajúceho používateľa sú chránené.
Response `200`: `{ "success": true }`.

### `PATCH /api/teams/:id/members/:userId/role`

`OWNER` alebo `ADMIN` môže zmeniť rolu iného používateľa na `ADMIN` alebo
`MEMBER`. Požiadavka na pridelenie roly `OWNER` pridelí `ADMIN`. Rola
vlastníka a vlastná rola konajúceho používateľa sú chránené.

Request:

```json
{ "role": "ADMIN" }
```

Response `200` je objekt členstva s poľami `teamId`, `userId`, `role`,
`joinedAt` a `user` (ID, e-mail a zobrazované meno).

### Chybové kódy tímových endpointov

- `400` — neplatné vstupy, prázdna zmena tímu alebo pokus odstrániť
  samého seba.
- `401` — chýba platné prihlásenie.
- `403` — nepovolená akcia pre danú rolu, chránené členstvo alebo nepovolený `Origin`.
- `404` — tím, používateľ alebo členstvo sa nenašlo; detail tímu je tiež skrytý
  pred používateľom, ktorý nie je jeho členom.
- `409` — limit členstva alebo tímu bol dosiahnutý, používateľ už je členom
  tímu.

## Pozvánky do tímov

`OWNER` alebo `ADMIN` tímu môže pozvať existujúceho používateľa do tímu podľa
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

`OWNER` alebo `ADMIN` tímu môže vytvoriť pozvánku. Overuje existenciu účtu,
členstvo v tíme, limity tímov/členov a zabraňuje duplicitnej aktívnej pozvánke
(`409`). Ak predchádzajúca pozvánka už vypršala, automaticky sa nahradí novou.

Request:

```json
{ "email": "jan@example.com" }
```

Response `201`: objekt pozvánky uvedeného tvaru.

### `GET /api/teams/:id/invitations`

`OWNER` alebo `ADMIN` tímu môže zobraziť aktívne čakajúce (`PENDING` a nevypršané)
pozvánky daného tímu zoradené od najnovšej.

Response `200`: pole objektov pozvánok.

### `DELETE /api/teams/:id/invitations/:invitationId`

`OWNER` alebo `ADMIN` tímu môže zrušiť čakajúcu (`PENDING`) pozvánku daného tímu.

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

## WebSocket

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
