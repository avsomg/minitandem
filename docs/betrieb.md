# Betrieb: Server, Sicherung, Überwachung

Dieses Dokument beschreibt den Betrieb von Minitandem auf einem kleinen Server. Seit dem 14. Oktober 2026 läuft die Seite nach dieser Anleitung unter https://minitandem.ch (siehe «Stand der Prüfung» ganz unten).

Zielsystem (nur zur Referenz): Ubuntu 24.04 LTS, 1 vCPU, 2 GB RAM, eingehend offen sind 22, 80 und 443 auf IPv4. Ausgehend ist Port 25 gesperrt.

## Überblick

```
Internet ──80/443──> Caddy (Container "caddy")  ──intern──> app (Container "app", Port 8787, nicht veröffentlicht)
                       │ automatisches HTTPS                  │ site + Dienst (server.mjs)
                       │ www -> minitandem.ch                 └─ Volume "state": /state
                       └─ Volumes "caddy-data", "caddy-config"
```

- `Dockerfile`: baut die Seite mit `node build.mjs --public` und startet `server.mjs` als unprivilegierter Benutzer. Der Healthcheck fragt `/healthz` ab.
- `compose.yaml`: zwei Dienste, `app` und `caddy`, Projektname `minitandem`. Nur Caddy veröffentlicht Ports. Der Zustand liegt im benannten Volume `minitandem_state`.
- `docker/Caddyfile`: `www.minitandem.ch` leitet dauerhaft auf `minitandem.ch` um; `minitandem.ch` wird mit `encode zstd gzip` ausgeliefert, die Editor-Pfade (`/admin`, `/admin.js`, `/admin.css`, `/admin-icons.js`, `/api/v1/admin/*`) sind am Proxy gesperrt (404), nur `/api/*` und `/healthz` gehen an `app:8787`; alle anderen Pfade beantwortet Caddy aus seinem eigenen Image (seit 20. Oktober 2026, Routen in `docker/site.caddy`). Dazu kommen Lese-Timeouts, eine Grössengrenze für `/api/*` und die Header-Regeln (Abschnitt «Grenzen und Header am Rand»).
- `ops/deploy.sh <Commit>`: das Update mit Prüfungen, vom Rechner des Eigentümers aus (siehe «Update»).
- Seit dem 20. Oktober 2026 liefert Caddy die gebauten Dateien aus einem eigenen Image desselben Commits selbst und reicht nur `/api/*` und `/healthz` an den Dienst weiter (Abschnitt «Caddy liefert die Dateien selbst»).
- `docker/entrypoint.sh`: legt nur bei ausdrücklich eingeschaltetem Familienabgleich eine Demo-Familie an (Standard: aus) und startet den Dienst. Ein **Editor-Schlüssel** (`server.mjs new-admin`) wird auf dem Server **nie** erzeugt; ohne ihn antworten alle Editor-Routen mit 401.
- Die redaktionelle Pipeline (`editorial/cycle.mjs`, die Worker) läuft **nicht** auf dem Server, sondern auf dem Rechner des Eigentümers; der Server hat keine Modell-Zugänge. Zu unterscheiden ist, was wo liegt:
  - **App-Image** (Container `app`): die öffentliche Seite und der Dienst, **keine** privaten redaktionellen Daten. Das Image wird mit `--public` aus einem sauberen Checkout gebaut, und `.dockerignore` hält alle privaten Pfade aus dem Build-Kontext.
  - **Volume `minitandem_state`** (Familien-Zustand): gehashte Familienschlüssel, Profile, eingereichte Korrekturen und die Demo-Familie. Das sind Familiendaten, keine redaktionellen Daten; sie gehören dem Dienst und werden von `ops/backup.sh` gesichert (Abschnitt «Sichern und Wiederherstellen des State-Volumes»).
  - **Host-Verzeichnis `~/editorial-backups`** (ausserhalb von Docker, Benutzer `ubuntu`, Modus 700): die tägliche Kopie des **privaten redaktionellen Zustands** vom Mac des Eigentümers (Warteschlange, Belege, Quelltexte), ohne Familiendaten. Kein Container bindet es ein (Abschnitt «Redaktioneller Zyklus: Überwachung und Kopie ausser Haus»).

## Vorbereitung (einmalig)

1. **DNS.** A-Einträge für `minitandem.ch` und `www.minitandem.ch` auf die IPv4-Adresse des Servers. **Keinen AAAA-Eintrag setzen:** Von aussen ist nur IPv4 offen, und Let's Encrypt würde sonst über IPv6 prüfen und scheitern.
2. **Docker.** Docker Engine und das Compose-Plugin nach der offiziellen Anleitung für Ubuntu installieren (apt-Repository von Docker). `docker compose version` muss antworten.
3. **Firewall.** `ufw allow 22/tcp`, `ufw allow 80/tcp`, `ufw allow 443/tcp`, optional `ufw allow 443/udp` (HTTP/3; ist UDP 443 nicht offen, wird einfach HTTP/2 genutzt). Hinweis: Docker setzt veröffentlichte Ports an `ufw` vorbei durch. Das ist hier unkritisch, weil nur Caddy (80/443) Ports veröffentlicht und `app` keinen.
4. **Benutzer.** Einen normalen Benutzer mit SSH-Schlüssel verwenden, in der Gruppe `docker`; kein Login als root.

## Erstes Deployment

```
git clone <URL-DES-REPOSITORYS> /opt/minitandem
cd /opt/minitandem
cp .env.example .env
nano .env                       # ACME_EMAIL eintragen (Pflicht)
sed -i "s/^MINITANDEM_TAG=.*/MINITANDEM_TAG=$(git rev-parse --short HEAD)/" .env
docker compose config -q        # prüft die Datei und die Variablen
docker compose up -d --build
docker compose ps               # beide Dienste "running", app "healthy"
curl -fsS https://minitandem.ch/healthz     # {"status":"ok","records":...,"revision":...,"commit":...}
```

Beim ersten Start holt Caddy die Zertifikate; das dauert meist unter einer Minute (`docker compose logs caddy`). Mit dem Standard wird keine Demo-Familie angelegt. Die Familien-API antwortet mit 503.

Die Seite wird beim Bauen des Images erzeugt, **ohne** die Publikations-Gates (sie brauchen private Belege, die nicht im Repository liegen; die Build-Ausgabe sagt `publicationGates: skipped`). Diese Gates laufen vor dem Commit auf dem Rechner des Eigentümers. Vor dem Deployment also nur Stände aus dem Repository nehmen, die dort geprüft wurden. Die öffentlichen Prüfungen `npm run audit:public` und `npm run scan:public` brauchen keine privaten Belege und laufen in der CI; `ops/deploy.sh` verlangt für den Commit eine grüne CI.

## Welche Version läuft?

`/healthz` nennt die laufende Version, ohne Schlüssel:

```
curl -fsS https://minitandem.ch/healthz
{"status":"ok","records":321,"revision":"e2705429a88dd340","catalogueUpdated":"2026-10-15","commit":"1a2b3c4"}
```

- `records`: Zahl der Karten im Katalog.
- `revision`: Prüfsumme (SHA-256, 16 Zeichen) der Katalogdateien, aus denen die Seite gebaut wurde. `build.mjs` schreibt sie mit `catalogueUpdated` (Datum der jüngsten Prüfung im Katalog) und `records` nach `.publish/build-info.json`; die Datei enthält keine Uhrzeit, derselbe Stand ergibt dieselbe Datei. Der Dienst liest sie beim Start. Die Revision ändert sich nur, wenn sich der Katalog ändert, nicht bei Änderungen am Code.
- `commit`: der Wert von `MINITANDEM_TAG` aus `.env` (kurze Commit-ID, siehe «Update»). `compose.yaml` gibt ihn als `MINITANDEM_COMMIT` an den Dienst weiter. Ist der Tag leer oder läuft der Dienst ausserhalb von Compose, fehlt das Feld; mit dem Standardwert `current` aus `.env.example` steht dort `current`.

- Seit den Caddy-Images (20. Oktober 2026): `/build-info.json` kommt aus dem Caddy-Image und trägt zusätzlich `commit`, den Tag des Releases. Der Wert in `/healthz` und der in `/build-info.json` müssen gleich sein; sonst laufen Dateien und API von verschiedenen Releases.

Nichts davon ist geheim.

## Update

Ein Update ist ein Aufruf auf dem Rechner des Eigentümers, mit dem **vollständigen** Commit (40 Zeichen). Es gibt keinen Standardwert; der redaktionelle Zyklus startet das Skript nie.

```
git push                                     # GitHub-CI muss für diesen Commit durchlaufen
ops/deploy.sh "$(git rev-parse HEAD)"        # oder ein anderer Commit, der auf GitHub liegt
```

Gebraucht werden auf dem Mac `gh` (angemeldet), Node und `ssh` mit dem Admin-Schlüssel. Auf dem Server laufen Bash, Git, Docker und curl. Das Skript prüft zuerst den neuesten Lauf von **`test.yml` für exakt den angeforderten Commit** (`headSha`, Status completed, Schluss success). Ein anderer grüner Workflow genügt nicht.

Danach läuft die gesamte Operation in **einer SSH-Sitzung** auf dem Server. Ein atomar angelegtes Verzeichnis `/opt/minitandem/.deploy-lock` sperrt Aufbau, Vorschau, Umschalten, Prüfung und Fehlerbehandlung. Jeder Aufruf erhält eine zufällige Operations-ID. Die Sperre nennt ID und PID des Servers. Ein zweiter Aufruf scheitert sofort, auch bei einer unvollständigen oder verwaisten Sperre. Es gibt keine automatische Übernahme nach einer Zeitfrist.

Releases vor den Caddy-Images (bis `ab03828`, also auch das Ziel eines Rollbacks dorthin) lassen Caddy `docker/Caddyfile` und `docker/access-log-entrypoint.sh` über Bind-Mounts lesen. Ein Checkout ersetzt diese Dateien, ein laufender Container behält aber die alten, und Compose erstellt ihn nur neu, wenn sich `compose.yaml` ändert (so geschehen am 18. Oktober 2026: neue Header wirkten erst nach einem Neustart von Caddy). Unterscheiden sich diese Dateien (`docker/Caddyfile`, `docker/site.caddy`, `docker/preview.Caddyfile`, `docker/access-log-entrypoint.sh`) zwischen altem und neuem Commit, prüft das Skript die neue Konfiguration vor dem Umschalten mit dem Caddy-Image (`caddy validate`) und erstellt Caddy mit dem Umschalten neu; der Rollback tut dasselbe in die Gegenrichtung.

Mit den Caddy-Images (seit 20. Oktober 2026) gehören `docker/Caddyfile`, `docker/site.caddy`, `docker/preview.Caddyfile` und `docker/access-log-entrypoint.sh` zum Image des Releases und werden nicht mehr eingebunden; die Prüfung dieser Dateien, die Vorschau mit zwei Containern und die Kontrolle der Dateien beim Rollback beschreibt der Abschnitt «Caddy liefert die Dateien selbst». Das Skript behandelt ein Ziel vor den Caddy-Images (ein geplanter Rollback) wie bisher.

Die Datei `.deployments/<Operations-ID>` hält vorherigen Checkout und Image-Tag, Ziel-Commit und Ziel-Tag, Phase und Zeitpunkt. Sie wird vor den jeweiligen Änderungen atomar ersetzt. Die Vorschau heisst `minitandem-preview-<Operations-ID>`, ist nur auf Loopback erreichbar und nutzt ein eigenes tmpfs statt des Familien-Volumes. Der Schrumpf-Schutz vergleicht `published`, also sichtbare Karten ohne closed/excluded, mit live (maximal 15 % Rückgang). `archived` zählt closed/excluded; beide Zahlen stehen neben `records` in `/healthz` und `build-info.json`. Eine Statuszeile nennt published und archived vorher → nachher. Fehlt dem alten Live-Image `published`, wird mit einer sichtbaren Warnung einmalig `records` als Vergleich verwendet. Die neue Vorschau muss beide Statuszahlen liefern, und ihre Summe muss `records` sein; das öffentliche Ergebnis muss Revision und Commit der Vorschau tragen.

Normale Fehler und die behandelten Signale HUP/INT/TERM versuchen den alten Zustand wiederherzustellen. Rollback und Aufräumen prüfen die eigene Sperr-ID; ein inzwischen anderer Besitzer bleibt unberührt. Vor einem Rollback nach dem Umschalten muss zudem der Live-Tag noch der dieser Operation sein. Bei einem gescheiterten Rollback bleibt die Sperre mit `recovery-needed` stehen. Stromverlust, SIGKILL und eine unterbrochene Verbindung garantieren keinen automatischen Rollback: Die Serverdatei zeigt, wo die Operation stand. Die öffentliche Seite und `/healthz` prüfen, bevor etwas von Hand geändert wird.

Am Ende nennt das Skript den vorherigen Tag und die Recovery-Datei. Umgebungsvariablen: `DEPLOY_HOST`, `DEPLOY_KEY`, `DEPLOY_DIR`, `DEPLOY_URL`, `DEPLOY_PORT`, `DEPLOY_MAX_DROP`, `DEPLOY_TRIES`, `DEPLOY_POLL`. Auf dem echten Server läuft das Skript in dieser Form seit dem 16. Oktober 2026 (siehe «Stand der Prüfung»).

### Unterbrochenes Deployment wiederherstellen

Nur mit dem Eigentümer und dem Admin-Zugang. Zuerst auf dem Server `cat /opt/minitandem/.deploy-lock/owner` und die zugehörige `.deployments/<ID>` lesen. Solange die PID lebt, **nicht** übernehmen. Eine fehlende Owner-Datei nicht als tote Operation behandeln: Prozesse und laufende Docker-Builds zuerst untersuchen. Bei unbekanntem Live-Tag ebenfalls anhalten. Die folgende Folge gilt nur für eine vollständig geschriebene Sperre eines nachweislich beendeten Prozesses. Sie wird in einer Shell ausgeführt; kein `source` und kein `eval` auf dem Statusfile.

```sh
bash <<'RECOVER'
set -euo pipefail
cd /opt/minitandem
op=$(cat .deploy-lock/id)
[[ $op =~ ^[a-f0-9-]{36}$ ]]
mkdir .deploy-lock/recovery
trap 'rmdir .deploy-lock/recovery 2>/dev/null || true' EXIT
pid=$(sed -n 's/^pid=//p' .deploy-lock/owner)
[[ $pid =~ ^[0-9]+$ ]] && [ "$pid" -gt 1 ]
if kill -0 "$pid" 2>/dev/null; then echo 'Owner still alive; stop' >&2; exit 1; fi
[ "$(cat .deploy-lock/id)" = "$op" ]
record=.deployments/$op
cat "$record"
previous_ref=$(sed -n 's/^previous_ref=//p' "$record")
previous_tag=$(sed -n 's/^previous_tag=//p' "$record")
target_tag=$(sed -n 's/^target_tag=//p' "$record")
[ -n "$previous_ref" ]
[[ $previous_tag =~ ^[A-Za-z0-9._-]+$ ]]
live_tag=$(sed -n 's/^MINITANDEM_TAG=//p' .env)
[ "$live_tag" = "$previous_tag" ] || [ "$live_tag" = "$target_tag" ]
git checkout --quiet "$previous_ref"
sed "s/^MINITANDEM_TAG=.*/MINITANDEM_TAG=$previous_tag/" .env > .env.new
cat .env.new > .env
rm .env.new
docker compose up -d --no-build
curl -fsS https://minitandem.ch/healthz
curl -sS https://minitandem.ch/build-info.json
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q app)" | grep -qx healthy
printf 'recovery=rolled-back at %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" >> "$record"
docker rm -f "minitandem-preview-$op" "minitandem-preview-api-$op" >/dev/null 2>&1 || true
docker network rm "minitandem-preview-net-$op" >/dev/null 2>&1 || true
[ "$(cat .deploy-lock/id)" = "$op" ]
rm .deploy-lock/id .deploy-lock/owner
rmdir .deploy-lock/recovery
rmdir .deploy-lock
trap - EXIT
RECOVER
```

Bei der Ausgabe von `/healthz` und `/build-info.json` von Hand prüfen, dass `revision` in beiden gleich ist und, wenn eines der beiden `commit` nennt, dass es `previous_tag` ist: Die Folge vergleicht das nicht selbst. Fehlt das alte Image, die Folge anhalten; zuerst am protokollierten alten Commit mit dem Eigentümer neu bauen. Eine Recovery, die an einer Prüfung scheitert, lässt die äussere Sperre stehen. Eine nach SIGKILL selbst verwaiste `recovery`-Sperre ebenfalls erst nach Prozessprüfung entfernen. Diese Befehle sind dokumentiert, nicht ausgeführt.

## Rollback

Nach einem erfolgreichen Deployment ist ein geplanter Rollback ein **neuer** Aufruf von `ops/deploy.sh <vollständiger alter Commit>` mit der Freigabe des Eigentümers. Er nimmt dieselbe Sperre, prüft CI und Vorschau und hinterlässt eine eigene Operations-ID. Seit dem 8. Dezember 2026 räumt das Skript nach jedem geprüften Wechsel selbst auf: Es bleiben die Images der neuen und der vorigen Version, ältere löscht es und nennt jedes in der Ausgabe (Entscheid des Eigentümers: der laufende Stand und eine Sicherung, nichts Älteres). Ein Rollback auf eine noch ältere Version baut deren Images aus dem Commit neu. Scheitert das Aufräumen, steht das in der Ausgabe; das Deployment selbst gilt trotzdem. Das Familien-Volume wird beim Deployment nicht ersetzt. Mit den Caddy-Images (seit 20. Oktober 2026) kehrt der Rollback Dateien und API zusammen zurück und prüft beide; Einzelheiten und die Übung stehen im Abschnitt «Caddy liefert die Dateien selbst».

## Caddy liefert die Dateien selbst (seit 20. Oktober 2026)

**Stand 20. Oktober 2026, umgeschaltet und geübt.** Live ist `7a88f1099e02f04e48a2c48188021f946137b84a` (Tag `7a88f10`): `minitandem-caddy:7a88f10` ohne Bind-Mounts, `minitandem-app:7a88f10`.

- **Vorprüfung.** Zuerst auf dem Mac des Eigentümers (Docker in Colima, arm64), dann auf dem Server mit dem Block unten für `a12a708`: beide Images, `caddy validate` beider Dateien, der Test mit echtem Caddy 5 bestanden, 0 übersprungen. Die Vorschau mit genau den Optionen von `ops/deploy.sh` gab für 912 Pfade (die Sitemap und Ablehnungen) Status, Typ und Weiterleitung wie die Live-Seite, mit gleichen Headern.
- **Drei Fehler, vor dem Umschalten gefunden und behoben.** Die Vorschau startete Caddy ohne `NET_BIND_SERVICE`; das Programm trägt diese Datei-Capability, und der Kern verweigert dann den Start (`c97f9ea`). Der Test schrieb die Adresse so, dass Caddy HTTPS erwartete (`84461b7`). `docker compose run` (die Prüfung des `Caddyfile`) las die Standardeingabe, über die das Programm per SSH ankommt: der erste Versuch (Operation `dacbb406-31c3-4fc2-969d-b36d119328b2`) endete dadurch vor dem Umschalten, gab den Checkout zurück und meldete trotzdem Erfolg; die Live-Seite blieb unberührt. Seit `7a88f10` läuft die Prüfung mit `-T` und `</dev/null`, und ein Ende vor «done» ist ein Fehler.
- **Umschalten** `a4e0f9cb-694d-48aa-9bda-1575c0ff836e` (von `ab03828` auf `7a88f10`): `/healthz` und `/build-info.json` mit Revision `6e48da1ac609b1a4` und Commit `7a88f10`, alle 897 Adressen der Sitemap 200, Ablehnungen und Weiterleitungen wie vorher, `http` → `https` 308, `www` → 301, Protokoll mit maskierten Adressen, Karte mit Kacheln im Browser ohne Konsolenfehler.
- **Übung.** Zurück: `c14a18db-7e16-4c38-9afa-733b694d22a8` auf `ab03828bfb43cb8079cd35c220f03ad432e8b4be` (wieder `caddy:2.11.7-alpine` mit Bind-Mounts, `/build-info.json` ohne `commit`, Seiten 200). Vor: `f86eecea-a595-44f3-af43-6599627d9be2` auf `7a88f10`, danach wieder alle 897 Adressen 200. Beide Male gelang das Skript ohne Eingriff, und die Sperre war danach frei.

**Warum.** Bis zum 20. Oktober beantwortete der Dienst (`server.mjs`) die Seiten und die Familien-API. Ein Fehler im API-Pfad konnte deshalb auch den Katalog mitnehmen (Befund F01 der Prüfung). Seitdem liefert Caddy die gebauten Dateien selbst und reicht nur `/api/*` und `/healthz` an den Dienst weiter. Fällt der Dienst aus, bleiben Startseite, Karten, Service Worker, Impressum und Datenschutzerklärung erreichbar; die API antwortet dann mit 502 oder 503.

**Wie die Dateien zu Caddy kommen.** Das Dockerfile hat zwei Ziele aus derselben Build-Stufe: `app` (der Dienst, wie bisher) und `edge` (Caddy). `edge` beginnt bei `caddy:2.11.7-alpine` (dieselbe festgesetzte Version wie bisher) und enthält `/srv/site` (der gebaute `.publish`-Ordner), `Caddyfile`, `site.caddy`, `preview.Caddyfile` und `access-log-entrypoint.sh` unter `/etc/caddy/`. `compose.yaml` baut beide Images mit demselben Tag (`minitandem-app:<Tag>`, `minitandem-caddy:<Tag>`) und denselben Build-Argumenten; nichts aus dem Checkout wird mehr in Caddy eingebunden. Damit gehören Dateien, Header, Routen und API eines Tags zu einem Commit, und ein Rollback bringt alles zusammen zurück. Verworfen wurde ein gemeinsames Volume, das der Dienst beim Start füllt: Es wäre veränderlicher Zustand, die Dateien könnten von einem anderen Commit stammen als die API, und ein Rollback müsste das Volume zurückspielen. `RELEASE_COMMIT` (der Tag) wird zusätzlich in `build-info.json` des Images eingetragen; so unterscheidet sich ein reines Code-Release auch bei gleicher Katalogrevision.

**Was bleibt, wie es ist.** Die Zugriffsprotokolle (maskierte IPs, Header, URI und Host gelöscht, `roll_disabled`, tmpfs, höchstens sechs Tage plus 60 Sekunden), das Protokoll `log default` ohne Besucherfelder, die Lese-Timeouts (`read_header 10s`, `read_body 30s`), die Grenze `request_body /api/*` mit 512 KiB, die Sperre der Editor-Pfade (`/admin`, `/admin.js`, `/admin.css`, `/admin-icons.js`, `/api/v1/admin/*`: 404 am Rand), die Härtung von Caddy (`cap_drop: ALL`, nur `NET_BIND_SERVICE`, `no-new-privileges`, Eintrittsskript und tmpfs für das Protokoll), die Version 2.11.7, HSTS mit einem Tag, `Cross-Origin-Opener-Policy` und `Cross-Origin-Resource-Policy`, kein `Via` und kein `Server`. Die Regeln des Dienstes für die API (Grössen, Zeiten, Schreibgrenze, Origins und Preflight) gelten unverändert, denn die API-Anfragen gehen weiterhin an ihn.

**Header der Dateien.** Was der Dienst für eine Datei sendete, steht jetzt in `docker/site.caddy`, und was der Rand davor setzte, dort ebenfalls. Der Test `edge-static.test.mjs` liest diese Datei als Text und vergleicht sie für jede gebaute Datei (rund 350) mit der Antwort des echten Dienstes (`server.mjs`) plus den Rand-Headern; er schlägt fehl, sobald eine Seite davon abweicht (Gegenprobe: ein geänderter Wert der CSP, ein fehlender Header, ein anderer Typ für `.md`, entferntes `-Via` und ein anderer Text einer Fehlerantwort wurden vom Test gefunden).

| Header | Wert | vorher von |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://wmts.geo.admin.ch; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` | Dienst |
| `Cache-Control` | `public, max-age=0, must-revalidate` (Fehlerantworten: `no-store`) | Dienst |
| `Content-Type` | Tabelle des Dienstes: `.html`, `.js`, `.css`, `.txt`, `.md` mit `charset=utf-8`; `.svg`, `.png`, `.json`, `.webmanifest`, `.xml`, `.jpg`/`.jpeg`, `.webp`, `.ico`; alles andere `application/octet-stream` (z. B. `assets/LICENSE`) | Dienst |
| `X-Content-Type-Options` | `nosniff` | Dienst und Rand |
| `Referrer-Policy` | `no-referrer` | Dienst und Rand |
| `Strict-Transport-Security` | `max-age=86400` | Rand |
| `X-Frame-Options` | `DENY` | Rand |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(self)` | Rand |
| `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` | `same-origin` | Rand |
| `Via`, `Server` | entfernt | Rand |

Pfade wie vorher: `/` und jeder Ordner liefern ihre `index.html` (`/projekt/`, `/impressum/`, `/datenschutz/`, `/places/`, `/places/<id>/`); ohne Schrägstrich folgt 301 auf die Adresse mit Schrägstrich. Es gibt keinen Rückfall auf `index.html` für unbekannte Pfade, keine Verzeichnisliste und keine Pfade mit Punkt-Segmenten (404, auch `/.vercelignore`). Der Service Worker bleibt `/sw.js` im Stamm mit dem Scope der ganzen Seite, ohne `Service-Worker-Allowed`. `sitemap.xml`, `robots.txt`, `manifest.webmanifest` und `build-info.json` kommen mit ihren bisherigen Typen. Ein Origin-Header, der nicht `https://minitandem.ch` ist, wird für eine Datei wie vom Dienst mit 403 abgewiesen; `OPTIONS` auf eine Datei ist 403, jede andere Methode ausser `GET` und `HEAD` ist 405 (JSON mit `no-store`, gleicher Text).

**Unterschiede, die bleiben.** Caddys Dateiauslieferung fügt `ETag`, `Last-Modified` und `Accept-Ranges` hinzu; mit `max-age=0, must-revalidate` fragen Browser nach und erhalten 304, wenn sich nichts geändert hat (die Antwort des Dienstes kannte das nicht). Ein Pfad mit doppeltem Schrägstrich am Anfang (`//projekt`) wird vom Dienst als Adresse mit Host gelesen und liefert die Startseite; Caddy leitet auf `/projekt/` um. Besucher senden das nicht.

### Prüfungen im Repository (im Arbeitsklon ausgeführt)

- `edge-static.test.mjs`: Header, Typen, Cache-Regel und Fehlerantworten der Routen gegen den echten Dienst (siehe oben); ausserdem ein Test mit echtem Caddy, der **übersprungen** wird, wenn kein Caddy angegeben ist (`MINITANDEM_CADDY_BIN`). Er startet Caddy mit `docker/preview.Caddyfile` gegen den Dienst und vergleicht jede gebaute Datei, jeden Ordner, die Fehlerpfade und die Methoden mit der Antwort des Dienstes plus Rand-Headern, prüft `caddy validate` für das echte `Caddyfile` und zeigt zuletzt, dass die Dateien nach dem Stopp des Dienstes weiter mit 200 antworten und die API mit 502 oder 503. **Dieser Test lief bisher nicht.**
- `docker-files.test.mjs`, `access-log.test.mjs`: Compose, Dockerfile und Caddyfile als Text (zwei Ziele, gleiche Tags und Argumente, kein Bind-Mount, festgesetzte Version, Protokollregeln, Reihenfolge der Routen).
- `deploy.test.mjs`: das Skript mit Ersatzprogrammen für `ssh`, `docker`, `gh` und `curl`, auch für ein Release mit Caddy-Images, für den Rückweg zu einem Release davor und für alle Fehlerfälle unten.
- `server.test.mjs`: `MINITANDEM_API_ONLY=1` (der Dienst beantwortet dann nur noch `/healthz` und `/api/*`).

### Vorprüfung auf dem Server (vor dem Umschalten, ohne Eingriff in den Betrieb)

`release` ist der vollständige Commit. Die Befehle laufen auf dem Server in einem frischen Klon und bauen die beiden Images; die Live-Container, `.env` und der Checkout unter `/opt/minitandem` bleiben unberührt. Eine vorhandene `.deploy-lock` ist ein Grund zum Anhalten, nicht zum Löschen. `DEPLOY_HOST` ist der Server (Benutzer und Adresse, siehe «Update»).

```bash
ssh -i "$HOME/.ssh/minitandem_ed25519" -o IdentitiesOnly=yes "$DEPLOY_HOST" bash -s -- "$release" <<'PREFLIGHT'
set -euo pipefail
release=$1
[[ $release =~ ^[0-9a-f]{40}$ ]]
[ ! -e /opt/minitandem/.deploy-lock ]
git -C /opt/minitandem fetch --tags --quiet
scratch=$(mktemp -d)
contract=minitandem-edge-contract-$$
trap 'docker rm -f "$contract" >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
git clone --quiet --no-hardlinks /opt/minitandem "$scratch/checkout"
cd "$scratch/checkout"
git checkout --quiet --detach "$release"
tag=$(git rev-parse --short HEAD)
export ACME_EMAIL=owner@example.org MINITANDEM_TAG=$tag
docker compose config -q
docker compose build app caddy
# 1. Das Caddy-Image des Releases liest die echten Dateien (Caddyfile mit Zertifikaten und Protokoll, und die Vorschau).
docker run --rm -e ACME_EMAIL --tmpfs /var/log/caddy --entrypoint caddy "minitandem-caddy:$tag" validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker run --rm --entrypoint caddy "minitandem-caddy:$tag" validate --config /etc/caddy/preview.Caddyfile --adapter caddyfile
# 2. Das Caddy-Programm aus dem Image gegen den echten Dienst, ohne Netz und ohne Familiendaten.
# Read as plain bytes: docker cp would keep the file capability, and without it the kernel refuses to start the copy in the test container.
docker run --rm --network none --entrypoint cat "minitandem-caddy:$tag" /usr/bin/caddy >"$scratch/caddy"
chmod 755 "$scratch/caddy"
docker create --name "$contract" --network none --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --pids-limit 200 \
  -e MINITANDEM_CADDY_BIN=/tmp/caddy --entrypoint node "minitandem-app:$tag" --test /app/edge-static.test.mjs >/dev/null
docker cp edge-static.test.mjs "$contract:/app/edge-static.test.mjs"
docker cp "$scratch/caddy" "$contract:/tmp/caddy"
docker start -a "$contract"
[ "$(docker inspect --format '{{.State.ExitCode}}' "$contract")" = 0 ]
PREFLIGHT
```

(`edge-static.test.mjs` kommt aus dem frischen Klon; das Image enthält keine Testdateien.) In der Ausgabe muss der Test «real Caddy: …» mit einem Haken erscheinen und `skipped 0` stehen; ein übersprungener Test ist kein Erfolg. Scheitert er, zuerst die Meldung lesen: Sie nennt Pfad und Header. Die Ursache kann in `docker/site.caddy` oder im Test liegen, denn der Test lief noch nie gegen ein echtes Caddy.

### Umschalten

Mit dem Eigentümer, nach grüner CI für den Commit (das Skript prüft das selbst) und erfolgreicher Vorprüfung:

```bash
previous=$(ssh -i "$HOME/.ssh/minitandem_ed25519" -o IdentitiesOnly=yes "$DEPLOY_HOST" 'git -C /opt/minitandem rev-parse HEAD')
printf 'release=%s\nprevious=%s\n' "$release" "$previous"          # beide ausserhalb des Checkouts notieren
ops/deploy.sh "$release"
curl -fsS https://minitandem.ch/healthz
curl -fsS https://minitandem.ch/build-info.json                    # enthält jetzt "commit": den Tag des Releases
curl -sI https://minitandem.ch/ | grep -i -E '^(content-security|strict|x-content|x-frame|referrer|permissions|cross-origin|cache-control|via|server)'
curl -sI https://minitandem.ch/sw.js https://minitandem.ch/projekt/ https://minitandem.ch/places/ | grep -i -E '^(HTTP|content-type)'
docker compose ps    # auf dem Server: beide Dienste «running», app «healthy»; das Caddy-Image heisst minitandem-caddy:<Tag>
```

Was `ops/deploy.sh` bei einem Release mit Caddy-Images zusätzlich tut (erkannt daran, dass `compose.yaml` ein `minitandem-caddy` baut):

1. Es baut beide Images (`docker compose build app caddy`) mit dem Tag des neuen Commits.
2. Vorschau: ein Netz nur für diese Operation, darin der Dienst als `minitandem-preview-api-<ID>` (mit `MINITANDEM_API_ONLY=1`, ohne öffentliche Dateien, mit eigenem tmpfs statt des Familien-Volumes) und Caddy als `minitandem-preview-<ID>` aus `minitandem-caddy:<Tag>` mit `preview.Caddyfile`. Nur Caddy veröffentlicht einen Port, auf der Loopback-Adresse des Servers. Antwortet in der Vorschau eine Datei, kommt sie aus dem Caddy-Image.
3. Die Dateien und die API der Vorschau müssen zusammenpassen: `revision`, `records`, `published`, `archived` und `commit` aus `/build-info.json` (Caddy) und `/healthz` (über Caddy beim Dienst) sind gleich, und der Commit der API ist der Tag des neuen Commits. `index.html`, `app.js`, `sw.js`, `styles.css` und `sitemap.xml` aus Caddy haben dieselbe SHA-256-Summe wie die Dateien im Image des Dienstes. Die Seiten `/`, `/projekt/`, `/impressum/`, `/datenschutz/`, `/places/`, `/sitemap.xml`, `/robots.txt`, `/manifest.webmanifest` und `/sw.js` antworten mit ihrem Typ (etwa `/sw.js` als `text/javascript`; unter `nosniff` würde ein anderer Typ den Service Worker stilllegen), den neun Headern der Tabelle (CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `Cache-Control`) und ohne `Via`. `/projekt` ohne Schrägstrich antwortet 301, `/api/v1/family` erreicht den Dienst (503 bei ausgeschaltetem Familienabgleich, sonst 401) und die Editor-Pfade antworten mit 404. Der Schrumpf-Schutz für `published` gilt wie bisher.
4. Das echte `Caddyfile` wird mit dem Caddy-Image des neuen Tags validiert (`MINITANDEM_TAG` ist dafür gesetzt, weil `.env` bis zum Umschalten noch den alten Tag nennt). Scheitert das, bleibt alles beim Alten; die Meldung von `caddy validate` wird ausgegeben.
5. Umschalten (`.env`, `docker compose up -d --no-build`). Der neue Tag erstellt Dienst und Caddy neu; der Dienst wird dabei zuerst ersetzt und Caddy erst, wenn er gesund ist. In dieser Zeit schickt das alte Caddy noch alles an den neuen Dienst; der beantwortet Dateien weiter selbst (`MINITANDEM_API_ONLY` ist in `compose.yaml` bewusst nicht gesetzt), die Seite bleibt also vollständig. Beim Neustart von Caddy selbst gibt es wie bei jedem früheren Caddy-Wechsel eine Lücke von Sekunden.
6. Danach müssen das öffentliche `/healthz` **und** `/build-info.json` Revision und Commit der Vorschau tragen, und die Header- und 404-Prüfung der Vorschau wird gegen die öffentliche Adresse wiederholt (Zertifikat, echtes `Caddyfile`, Protokoll). Jede Abweichung löst den Rollback aus.

Bei einem Release **vor** den Caddy-Images (das Ziel eines geplanten Rollbacks) bleibt alles wie im Abschnitt «Update»: eine Vorschau mit einem Container, `/healthz` als Vergleich.

Geändert hat sich auch die Liste der Dateien, deren Unterschied zwischen altem und neuem Commit Caddy prüfen und neu erstellen lässt: `docker/Caddyfile`, `docker/site.caddy`, `docker/preview.Caddyfile` und `docker/access-log-entrypoint.sh`. Bei einem Release mit Caddy-Images wird das Caddy-Image ohnehin mit dem Tag gewechselt; dort läuft die Validierung immer, ein zusätzliches `--force-recreate` entfällt.

### Rollback und Übung

Der automatische Rollback bei einem Fehler nach dem Umschalten stellt Checkout und Tag wieder her, startet die alte Compose-Konfiguration (für den ersten Rückweg also wieder das Caddy-Image `caddy:2.11.7-alpine` mit den Bind-Mounts) und prüft danach `/healthz` (Anzahl, Revision, Commit wie vor der Operation) und, wenn die alte Seite sie lieferte, die Dateien aus `/build-info.json` (Revision und Commit). Erst dann gilt er als gelungen; sonst bleibt die Sperre mit `recovery-needed` stehen (Abschnitt «Unterbrochenes Deployment wiederherstellen»). Die Images beider Tags bleiben auf dem Server, bis der Eigentümer sie entfernt.

Die Übung, im selben Zug und nur mit der Freigabe des Eigentümers: zurück auf den vorherigen Commit (ein Release vor den Caddy-Images, eine Vorschau mit einem Container), die öffentlichen Antworten prüfen, danach wieder vor.

```bash
ops/deploy.sh "$previous"
curl -fsS https://minitandem.ch/healthz
curl -fsS https://minitandem.ch/build-info.json            # ohne "commit": die Dateien liefert wieder der Dienst
ops/deploy.sh "$release"
curl -fsS https://minitandem.ch/healthz
curl -fsS https://minitandem.ch/build-info.json
```

Nach jedem Wechsel müssen `revision` in `/healthz` und in `/build-info.json` gleich sein. Ältere Images löscht `ops/deploy.sh` seit dem 8. Dezember 2026 nach jedem geprüften Wechsel selbst; es bleiben die der neuen und der vorigen Version (`docker image ls 'minitandem-*'`; jedes Release hinterlässt zwei Images, das Caddy-Image enthält neben Caddy rund 6 MB Dateien). Vom Build-Cache geht dabei, was seit einem Tag kein Build mehr benutzt hat (`docker builder prune -af --filter until=24h`).

### Offen nach der Umstellung auf Caddy-Images

- **`MINITANDEM_API_ONLY=1` in `compose.yaml`** erst in einem späteren Deployment, wenn die Umstellung abgeschlossen ist (sonst fände das alte Caddy beim Umschalten für einige Sekunden keine Dateien beim Dienst).
- **Origins.** Die Routen kennen nur `https://minitandem.ch`, wie der Dienst in Produktion. Setzt jemand `MINITANDEM_ORIGINS` in `compose.yaml`, müssen `docker/site.caddy` und der Test mit angepasst werden; `compose.yaml` setzt es heute nicht.
- **Protokoll.** Caddy protokolliert wie bisher jede Anfrage (Seiten und Dateien eingeschlossen) im tmpfs von 32 MB; die Grösse des Protokolls hat sich nicht geändert, weil Caddy auch vorher jede Anfrage sah.

## Sichern und Wiederherstellen des State-Volumes

Im Volume `minitandem_state` liegen die gehashten Familienschlüssel und Profile (`families.json`), eingereichte Korrekturen (`corrections/`), die Datei `demo-family-key.txt` und die 20 letzten automatischen Kopien `backup-*.json`, die der Dienst bei jedem Schreiben anlegt. Der Dienst ersetzt Dateien atomar, ein Archiv im laufenden Betrieb ist deshalb in sich konsistent.

**Sichern.** `ops/backup.sh` legt beide Archive an und behält von beiden Archiven je das neueste (`KEEP=1`, Entscheid des Eigentümers vom 8. Dezember 2026; vorher 14). Jedes gelöschte Archiv steht mit Namen und Grösse in `backup.log`. Auf dem Server ist es als `/usr/local/sbin/minitandem-backup` installiert und läuft jede Nacht um 3.15 Uhr UTC per Cron des Benutzers `ubuntu`:

```
sudo install -m 755 ops/backup.sh /usr/local/sbin/minitandem-backup
( crontab -l 2>/dev/null | grep -v minitandem-backup || true; echo '15 3 * * * /usr/local/sbin/minitandem-backup >> $HOME/backups/backup.log 2>&1' ) | crontab -
```

Die Archive liegen in `~/backups` und sind nur für diesen Benutzer lesbar, weil das Caddy-Archiv Zertifikatsschlüssel enthält. Danach auf einen anderen Rechner kopieren: Eine Sicherung auf demselben Server schützt nicht vor dessen Verlust. Dieselben Archive von Hand:

```
mkdir -p ~/backups
docker run --rm -v minitandem_state:/state:ro -v ~/backups:/backup alpine \
  tar czf /backup/minitandem-state-$(date +%F-%H%M).tgz -C /state .
docker run --rm -v minitandem_caddy-data:/data:ro -v ~/backups:/backup alpine \
  tar czf /backup/minitandem-caddy-$(date +%F).tgz -C /data .
```

Das zweite Archiv enthält die Zertifikate und das ACME-Konto. Ohne es stellt Caddy neue aus, was durch die Limits von Let's Encrypt zeitweise scheitern kann.

**Wiederherstellen** (Dienst anhalten, Volume leeren, Archiv einspielen, starten):

```
cd /opt/minitandem
docker compose stop app
docker run --rm -v minitandem_state:/state -v ~/backups:/backup:ro alpine \
  sh -c 'find /state -mindepth 1 -delete && tar xzf /backup/<DATEI>.tgz -C /state && chown -R 1000:1000 /state'
docker compose start app
curl -fsS https://minitandem.ch/healthz
```

Der Benutzer `node` im Image hat die ID 1000; deshalb das `chown`.

**Geübt am 14. Oktober 2026** auf dem laufenden Server: Volume geleert, Archiv nach dieser Anleitung eingespielt. Die Prüfsummen aller Dateien waren danach dieselben wie vorher, der Schlüssel der Demo-Familie funktionierte, die Seite war nach etwa 12 Sekunden wieder erreichbar.

**Nur eine beschädigte `families.json`:** Der Dienst antwortet für die betroffene Anfrage mit 500 und läuft weiter. Aus dem Volume die jüngste unbeschädigte Kopie wählen: `docker compose exec app ls -1t /state` zeigt die `backup-*.json`; die gewählte Datei wird als `families.json` zurückkopiert (`docker compose exec app cp /state/backup-… /state/families.json`).

## Logs

| Was | Wo |
| --- | --- |
| Zugriffe (JSON, maskierte IPs) | `docker compose exec caddy tail -n 200 /var/log/caddy/access.json` |
| Zertifikate und Caddy-Betriebsmeldungen | `docker compose logs -f --tail=200 caddy` |
| Dienst: Startmeldung und Serverfehler (500) | `docker compose logs -f --tail=200 app` |
| Dateien auf dem Host | `/var/lib/docker/containers/<container-id>/<container-id>-json.log`; Rotation durch `compose.yaml`: 10 MB, 5 Dateien je Dienst |
| Docker selbst | `journalctl -u docker` |
| Zustand der Container | `docker compose ps`; `docker inspect --format '{{.State.Health.Status}}' minitandem-app-1` |

Der App-Dienst schreibt keine Zugriffe. Bei Fehlern protokolliert `serviceError` nur eine feste Meldung und einen freigegebenen Fehlercode, keine Fehlermeldung, keinen Stack und keine Anfrage. Damit gelangen keine IP-Adressen in sein Fehlerprotokoll.

### Neue Zugriffsprotokolle (auf dem Server seit 17. Oktober 2026)

Caddy maskiert `request.remote_ip` und `request.client_ip` vor dem Schreiben (IPv4 /24, IPv6 /48). Authorization und Cookie werden gelöscht, zusätzlich sämtliche Anfrage- und Antwortheader sowie URI und Host. So können auch Forwarding-Header oder URL-Parameter keine vollständigen IPs oder Zugangsdaten ins Zugriffsprotokoll tragen. Zeit, Methode, Status, Dauer, übertragene Grössen und Verbindungsdaten bleiben zur Fehleranalyse erhalten.

`roll_disabled` verhindert alte Rotationsdateien. Der einzige Zugriffsstrom liegt in `/var/log/caddy/access.json` auf einem 32-MB-tmpfs des Containers, ausserhalb aller Sicherungen. Bei Platzmangel kann das Protokoll Lücken haben; die Grösse ist keine Aufbewahrungsfrist. `docker/access-log-entrypoint.sh` begrenzt den schreibenden Prozess mit Alpines `timeout` auf 518400 Sekunden (sechs Tage) plus höchstens 60 Sekunden bis SIGKILL. Danach beendet sich der Container, Docker startet ihn durch `restart: unless-stopped` neu und legt das tmpfs neu an. Der Entrypoint leert die Datei zusätzlich vor jedem Start. Selbst der erste Eintrag einer Laufzeit verschwindet nach höchstens 518460 Sekunden, also vor sieben Tagen, ohne einen einzigen weiteren Zugriff. Stoppen oder Neuerstellen verwirft das tmpfs ebenfalls. Es braucht keinen Host-Timer. Den Container nicht pausieren oder mit seinem Speicherzustand archivieren; keine Log-Kopie aufbewahren.

### Umstellung durch die Hauptsitzung (angewendet am 17. Oktober 2026)

Ausgeführt mit `ops/deploy.sh` (Commit `4219ce9`, Operation `.deployments/90ba618c…`, `done`): Beide Container wurden neu erstellt, das alte Docker-Protokoll von Caddy mit vollen IP-Adressen ging mit dem alten Container. Danach geprüft: Das Zugriffsprotokoll liegt im tmpfs `/var/log/caddy` (32 MB, Modus 700) und zeigt gekürzte Adressen ohne URI und Header; das Container-Protokoll von Caddy enthält kein `remote_ip` und kein `client_ip`; Familienanfragen beantwortet der Dienst mit 503; die sechs Rechtsseiten antworten mit 200. Die Schritte unten bleiben als Anleitung für einen neuen Server.


1. Den geprüften Commit auf dem Server bereitstellen. In `.env` `MINITANDEM_FAMILY_SYNC=0` setzen oder die Variable weglassen. Das neue App-Image bauen; die öffentliche Ausgabe muss `familySync:false` enthalten.
2. Vor dem Umschalten lokal auf dem Server mit dem vorhandenen Caddy-Image prüfen (ohne Image-Download): `docker compose run --rm --no-deps --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`. Auch `timeout --help` im Image auf `-s` und `-k` prüfen. Diese echten Container-Prüfungen wurden im Arbeitsklon mangels Docker-Daemon nicht ausgeführt.
3. `docker compose stop caddy app`. Solange die alten Container noch existieren, ihre `LogPath` mit `docker inspect` ermitteln. Keine Kopien der alten Protokolle anlegen. Mit Root-Rechten die zu diesen beiden Containern gehörenden `*-json.log` und deren Rotationsdateien entfernen (oder bei gestopptem Container leeren); anschliessend `docker compose rm -f caddy app`. Die bisherigen Docker-Logs enthalten vollständige IPs und dürfen die Umstellung nicht überleben. Eventuelle manuelle Exporte oder Sicherungen dieser Logs ebenfalls löschen. Zertifikats- und State-Volumes behalten.
4. Beide Container mit `docker compose up -d --no-build --force-recreate` neu erstellen. `docker compose ps`, `/healthz`, die sechs rechtlichen Seiten und `/api/v1/family` (503) prüfen. `/state` darf keine neu erzeugte Familie oder neuen Demo-Schlüssel enthalten; alte Zustandsdateien bleiben gesperrt.
5. Prüfanfragen mit IPv4/IPv6 und künstlichen Authorization-/Cookie-Werten senden. In `/var/log/caddy/access.json` nur maskierte IPs, keine Header oder URI erwarten. `docker compose logs caddy` darf keinen Zugriffsstrom enthalten. Das Mount als tmpfs prüfen. Mit einem Wegwerf-Container und verkürztem Timeout das Ende und den frischen, leeren tmpfs beim Neustart prüfen, ohne den Produktionscontainer dafür zu verändern.
6. Erst nach diesen Prüfungen die Umstellung mit Datum dokumentieren. Die Veröffentlichung der neuen Datenschutzerklärung und diese Betriebsänderung gehören zu derselben Freigabe. Ein Rollback auf den alten Compose-Stand würde die bisherige Protokollierung und Demo-Familie wieder einschalten; deshalb bei einem Rollback diese Datenschutzkonfiguration beibehalten oder die Seite anhalten.

## Grenzen und Header am Rand (auf dem Server seit 18. Oktober 2026)

Geprüft im Arbeitsklon mit einem echten Listener (`server-limits.test.mjs`) und durch Textprüfungen der Caddyfile (`docker-files.test.mjs`). Caddy selbst hat die Datei dort nicht gelesen (kein Docker-Daemon); auf dem Server las es sie mit dem Deployment `37cd0b4` am 18. Oktober 2026, siehe «Prüfen nach dem Umschalten».

**Grösse der Anfrage.** Der Dienst liest nie mehr, als die Route braucht. Eine angekündigte Grösse über der Grenze wird sofort mit 413 abgewiesen und die Verbindung geschlossen; bei `Expect: 100-continue` erhält der Absender gar kein «weiter senden». Wer die Grösse nicht ankündigt (chunked), wird beim Lesen an der Grenze abgeschnitten. Ein Body, der über 512 KiB angekündigt wird, bekommt auf jeder Route 413, auch ohne Schlüssel.

| Route | Grenze | Grund |
| --- | --- | --- |
| `PUT /api/v1/family` | 512 KiB | Eine Familie, die alle 321 Karten beobachtet (167 KiB), Notizen schreibt und Besuche plant, bleibt deutlich darunter. Ein Profil, das alle Textfelder aller 200 Besuche bis zum Rand füllt, passt nicht; der Abgleich meldet dann «offline». |
| `POST /api/v1/corrections` | 16 KiB | Meldung höchstens 2000 Zeichen, Link höchstens 500; im ungünstigsten Fall rund 6 KB. |
| `POST /api/v1/admin/corrections/<id>` | 4 KiB | Ein Wort als Status. |

In Caddy gilt `request_body /api/* { max_size 512KiB }` als zweite Sperre (so gross wie die grösste Grenze des Dienstes).

**Zeit.** Der Dienst: Kopf der Anfrage in 10 s (`headersTimeout`), ganze Anfrage in 30 s (`requestTimeout`; Node-Standard 60 s und 5 Minuten), Prüfung jede Sekunde. `keepAliveTimeout` steht auf 125 s: Caddy hält eine unbenutzte Verbindung zum Dienst bis zu zwei Minuten offen, und Node soll sie nicht früher schliessen, sonst schickt Caddy eine Anfrage in eine soeben geschlossene Verbindung. Caddy: `read_header 10s` und `read_body 30s` (`servers { timeouts { … } }`). Nur das Lesen ist begrenzt; Schreiben und Leerlauf behalten Caddys Standard, damit ein langsamer Download nicht abbricht.

**Schreibzugriffe.** Höchstens 30 pro Minute und Familienschlüssel (Profil und Korrekturen zusammen), danach 429 mit `Retry-After`. Grund: Jeder angenommene `PUT` kopiert die Zustandsdatei und dreht die 20 Sicherungskopien weiter (siehe «Sichern und Wiederherstellen»); ein verlorener Schlüssel würde sie in Sekunden verdrängen. Gezählt wird im Speicher nach dem Hash des Schlüssels, nicht nach Adresse; ein Neustart leert die Tabelle. Lesen, andere Schlüssel und falsche Schlüssel (401) zählen nicht.

**CORS.** Die Seite ruft den Dienst von derselben Herkunft aus auf (`connect-src 'self'`); ein Preflight kommt nur von einer Entwicklungsseite. Erlaubt ist `https://minitandem.ch`; `http://localhost:8787` und `http://127.0.0.1:8787` nur ausserhalb von `NODE_ENV=production` (das Image setzt es) oder wenn sie in `MINITANDEM_ORIGINS` stehen. Ein Preflight wird nur für `/api/v1/family` (GET, PUT) und `/api/v1/corrections` (POST) beantwortet, mit den Headern `Authorization` und `Content-Type`, `Max-Age` 600, und nur bei eingeschaltetem Familienabgleich; alles andere ist 403. Kein `*`, keine Credentials; die Editor-Routen brauchen keinen Preflight, das Panel wird vom Dienst selbst ausgeliefert.

**Dateien, die nicht öffentlich sind.** `vercel.json` (ältere, schwächere CSP) und `assets/lucide.min.js` mit `LUCIDE-LICENSE` (nur für das Editor-Panel) kommen nicht mehr in `.publish/` und damit nicht ins Image; `/vercel.json` und `/assets/lucide.min.js` antworten 404. Beide Dateien bleiben im Repository. Das Panel auf dem Mac des Eigentümers lädt die Bibliothek unverändert, jetzt unter `/admin-icons.js`; Caddy sperrt diesen Pfad wie die anderen Editor-Pfade.

**Header.** Neu: `Cross-Origin-Opener-Policy: same-origin` und `Cross-Origin-Resource-Policy: same-origin`. Ausgehende Links sind `noopener` und es gibt kein COEP; CORP betrifft nur unsere eigenen Antworten, die Kartenkacheln von `wmts.geo.admin.ch` bleiben unberührt. Der Header `Via: 1.1 Caddy` ist entfernt (im Header-Block und im Proxy, weil sich die Reihenfolge von Caddys beiden Schritten hier nicht prüfen liess). HSTS bleibt absichtlich bei einem Tag.

### Prüfen nach dem Umschalten

```
docker compose run --rm --no-deps --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile   # vor dem Umschalten
curl -sI https://minitandem.ch/ | grep -i -E '^(cross-origin|via|strict)'     # zwei Cross-Origin-Zeilen und HSTS, kein via
curl -s -o /dev/null -w '%{http_code}\n' https://minitandem.ch/vercel.json https://minitandem.ch/assets/lucide.min.js   # 404 und 404
curl -s -m 5 -o /dev/null -w '%{http_code} %{time_total}s\n' -X POST -H 'Content-Type: application/json' -H 'Content-Length: 50000000' --data x https://minitandem.ch/api/v1/corrections   # 413, sofort
curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: http://localhost:8787' https://minitandem.ch/healthz   # 403
```

Danach die Seite im Browser öffnen und die Karte aufrufen: Die Kacheln müssen erscheinen, die Konsole darf keine Fehler zu COOP oder CORP melden. Erscheint `via` trotz allem, das Ergebnis von `docker compose logs caddy` ansehen und die Stelle wählen, die Caddy tatsächlich anwendet.

### Offen

- **Begrenzung pro Adresse am Rand.** Caddys Standardmodule haben keine; ein Zusatzmodul würde das Image ändern und wurde nicht eingebaut. Im Dienst ist deshalb nur der Schlüssel das Merkmal: Eine Adresse gäbe es dort nur über `X-Forwarded-For`, der Dienst sieht sonst keine vollständige Adresse, und die Datenschutzerklärung sagt, dass nur gekürzte gespeichert werden. Ob eine Zählung allein im Speicher damit vereinbar wäre, entscheidet der Eigentümer. Unbegrenzt bleiben bis dahin Anfragen mit falschem Schlüssel (jede liest einmal die Zustandsdatei) und Zugriffe auf Seiten. Sollte das nötig werden: eine Regel auf dem Host (nftables) oder ein eigenes Caddy-Image; Entscheidung des Eigentümers.
- **Grösstes Profil.** Wer alle Textfelder aller Besuche vollschreibt, überschreitet 512 KiB. Entweder die Felder im Client kürzen oder die Grenze (`BODY_LIMITS` in `server.mjs`, `max_size` in der Caddyfile, zusammen) anheben.
- **Nicht Teil dieser Änderung:** DNS-CAA-Eintrag, die systemd-Einheit, HSTS (bleibt bei einem Tag). Das Vercel-Release (`editorial/release.mjs`) liefert `vercel.json` nicht mehr mit; wer diese Stufe auf den Server umstellt, braucht die Datei nicht mehr, wer sie nutzt, muss sie in den Snapshot legen.

## Überwachung per E-Mail über ein authentifiziertes Relay (Port 587)

Der Server kann nicht direkt zustellen, weil ausgehend Port 25 gesperrt ist. Die Meldung geht deshalb über ein Relay mit Anmeldung auf Port 587 (STARTTLS): den Postausgang von Infomaniak (`mail.infomaniak.com`) mit dem Postfach `hello@minitandem.ch` als Absender. Verdrahtet wird das auf dem **Host**, nicht im Container:

1. Installieren: `sudo apt install curl msmtp msmtp-mta`. Das Paket `msmtp-mta` liefert den Befehl `sendmail`.
2. `/etc/msmtprc` anlegen (`chmod 600`, ohne das Passwort selbst):

```
defaults
auth           on
tls            on
tls_starttls   on
tls_trust_file /etc/ssl/certs/ca-certificates.crt
syslog         on

account        relay
host           mail.infomaniak.com
port           587
from           hello@minitandem.ch
user           hello@minitandem.ch
passwordeval   cat /etc/minitandem-smtp-password

account default : relay
```

   Das Passwort steht in `/etc/minitandem-smtp-password` (`chmod 600`, Eigentümer root). Es ist nicht das Passwort des Kundenkontos, sondern ein eigenes Passwort für Mailprogramme, das im Infomaniak-Kundenkonto beim Postfach erzeugt wird («Generate a password to use in an email client»). Der Eigentümer erzeugt es und legt es selbst auf den Server; es steht in keinem Chat und in keinem Repository. Wird der Server kompromittiert, muss nur dieses Passwort widerrufen werden.
3. Zustellweg prüfen: `printf 'To: EMPFAENGER\nSubject: Test\n\nHallo\n' | sendmail -t`. `EMPFAENGER` ist die private Adresse des Eigentümers. Schlägt es fehl, `journalctl -t msmtp` lesen. Erreichbarkeit des Relays: `openssl s_client -starttls smtp -connect mail.infomaniak.com:587`.
4. Das Skript `ops/healthcheck.sh` fragt `https://minitandem.ch/healthz` ab und schickt **eine** Mail, wenn der Zustand wechselt (wird unerreichbar, ist wieder erreichbar). Es ruft `sendmail -t` auf. Eine fehlgeschlagene Abfrage wird nach 20 Sekunden einmal wiederholt (`HEALTH_RETRY_SECONDS`); erst wenn auch sie scheitert, gilt die Seite als unerreichbar. Grund: Der Caddy-Container beendet sich alle sechs Tage selbst, damit das Zugriffsprotokoll nie sieben Tage erreicht (`docker/access-log-entrypoint.sh`), und Docker startet ihn innerhalb einer Sekunde neu. Am 19. November 2026 fiel der Timer genau in diese Sekunde und meldete einen Ausfall, der schon vorbei war.
5. systemd-Dienst und Timer, alle fünf Minuten:

```
# /etc/systemd/system/minitandem-health.service
[Unit]
Description=Minitandem health check

[Service]
Type=oneshot
Environment=HEALTH_MAIL_TO=EMPFAENGER
Environment=HEALTH_MAIL_FROM=hello@minitandem.ch
StateDirectory=minitandem-health
Environment=HEALTH_STATE=/var/lib/minitandem-health/state
ExecStart=/opt/minitandem/ops/healthcheck.sh
SuccessExitStatus=0 1

# /etc/systemd/system/minitandem-health.timer
[Unit]
Description=Minitandem health check every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
```

   `EMPFAENGER` ist die private Adresse des Eigentümers. Sie steht nur in dieser Datei auf dem Server, nicht im Repository.

   Aktivieren mit `sudo systemctl daemon-reload && sudo systemctl enable --now minitandem-health.timer`. Prüfen mit `systemctl list-timers minitandem-health.timer` und `journalctl -u minitandem-health`.

**Grenze.** Fällt der ganze Server aus, kann er auch keine Mail mehr senden. Ein zweiter, externer Prüfer (ein Uptime-Dienst, der `https://minitandem.ch/healthz` abfragt) deckt diesen Fall ab; er ist hier nicht eingerichtet.

## Redaktioneller Zyklus: Überwachung und Kopie ausser Haus

Der Zyklus (`editorial/cycle.mjs`) läuft nicht auf diesem Server, sondern auf dem Mac des Eigentümers: launchd startet ihn sechsmal am Tag (07.30, 10.30, 13.30, 16.30, 19.30 und 22.30 Uhr Zürcher Zeit, Agent `ch.minitandem.editorial-cycle`). Dieser Abschnitt schliesst zwei Lücken, beide am 15. Oktober 2026 vom Eigentümer freigegeben und ohne neues Konto bei einem Dritten: eine Mail, wenn der Zyklus nicht lief oder scheiterte, und eine tägliche Kopie des privaten redaktionellen Zustands auf diesen Server. Beides läuft über einen einzigen, eingeschränkten SSH-Schlüssel.

```
Mac (launchd)                                                  Server
07.30 … 22.30  ops/cycle-run.mjs ──ssh "heartbeat"──────────>  minitandem-drop ─> /var/lib/minitandem-watch/heartbeat.json
06.50          ops/editorial-offsite.mjs ──ssh "backup DATUM SHA256"──> minitandem-drop ─> ~/editorial-backups/editorial-DATUM.tar.gz
                                                               alle 30 Min: ops/cycle-watch.sh ──sendmail──> Eigentümer
```

Die Teile auf dem Mac sind Node-Skripte, die `/usr/bin/ssh` und `/usr/bin/tar` selbst aufrufen. Der Grund: Ein launchd-Auftrag, der ein `/bin/sh`-Skript aus `~/Documents` startet, kann vom Datenschutz von macOS blockiert werden; `node` mit einer Datei dort (wie beim Zyklus selbst) nicht. `rsync` wird nicht gebraucht.

**Der Drop-Schlüssel.** Auf dem Mac gibt es einen eigenen Schlüssel `~/.ssh/minitandem_drop_ed25519` (ohne Passphrase, nur dafür). Auf dem Server steht sein öffentlicher Teil in `~/.ssh/authorized_keys` des Benutzers `ubuntu` mit genau diesem Vorspann:

```
restrict,command="/usr/local/sbin/minitandem-drop" ssh-ed25519 AAAA… minitandem-drop
```

`restrict` schaltet Terminal, Weiterleitungen und Agent ab. `command=` führt bei jeder Verbindung `ops/drop.sh` aus (installiert als `/usr/local/sbin/minitandem-drop`, Eigentümer root); was der Mac verlangt, steht in `SSH_ORIGINAL_COMMAND`. Angenommen werden genau zwei Befehle, alles andere endet mit einer Meldung auf stderr und Exit-Code 1:

- `heartbeat`: liest höchstens 16 KB aus stdin (eine Zeile JSON aus druckbaren ASCII-Zeichen, `{` bis `}`) und legt sie atomar als `/var/lib/minitandem-watch/heartbeat.json` ab.
- `backup JJJJ-MM-TT SHA256`: liest höchstens 2 GB aus stdin in eine Temporärdatei in `~/editorial-backups/`, prüft die SHA-256-Summe und dass es eine gzip-Datei ist, und benennt sie in `editorial-JJJJ-MM-TT.tar.gz` um. Das Datum darf nicht nach morgen (UTC) liegen. Ein vorhandenes Archiv mit anderem Inhalt wird nie überschrieben (dieselben Bytes noch einmal sind in Ordnung: Wiederholung nach abgebrochener Verbindung). Es bleibt nur das neue Archiv (`DROP_KEEP=1`); das vorige löscht erst ein geprüfter Eingang, und vorher schreibt das Skript eine Zeile dazu in `removed.log` im selben Ordner. Lässt sich die Zeile nicht schreiben, bleibt das Archiv liegen. `/var/lib/minitandem-watch/backup.json` (`{at,name,bytes}`) hält den Eingang fest. Bis zum 15. November 2026 blieben 14: Bei rund 174 MB je Archiv liess das Gesamtbudget dann keinen Platz mehr für ein weiteres, und der Upload vom 15. November wurde abgelehnt. Der Eigentümer hat entschieden, nur das neue und das vorige Archiv zu behalten; die 13 älteren wurden am selben Tag gelöscht, nachdem das Archiv vom 14. November auf dem Server gegen seine Summe geprüft war. Seit dem 8. Dezember 2026 bleibt nach einem weiteren Entscheid des Eigentümers nur noch das neue Archiv.

Jedes Argument wird streng geprüft (nur Buchstaben, Ziffern, Leerzeichen und Bindestrich im ganzen Befehl). Der Schlüssel kann nichts lesen, auflisten oder löschen; wer ihn stiehlt, kann innerhalb der Grenzen Heartbeats und Archive ablegen und diese Zustandsmeldungen verfälschen. Eine Dateisystemquota begrenzt zusätzlich den Schaden eines missbrauchten Schlüssels. Er wird widerrufen, indem man die Zeile aus `authorized_keys` löscht.

### Grenzen des Upload-Empfängers (auf dem Server installiert)

`drop.sh` nimmt insgesamt nur einen Upload gleichzeitig an, Heartbeat oder Archiv. Eine zweite Verbindung wird sofort abgelehnt. Der gemeinsame Lock liegt in `/var/lib/minitandem-watch/.upload-lock` und nennt PID/Zeitkennung. Er wird bei normalem Ende und HUP/INT/TERM nur vom eigenen Prozess entfernt. Nach SIGKILL oder Stromverlust können Lock und Temporärdatei bleiben: Owner-PID und laufende Uploads untersuchen, erst dann den verwaisten Lock und die zugehörige `.incoming-*`-Datei entfernen. Eine lebende oder unbekannte Sperre nie wegen ihres Alters übernehmen.

`DROP_READ_SECONDS` begrenzt das Lesen (Standard 300 Sekunden), `DROP_GZIP_SECONDS` die gzip-Prüfung (30 Sekunden). Die Frist setzt `perl` (Teil des Grundsystems von Ubuntu und macOS) als Alarm auf den Leser selbst, der im Vordergrund läuft; es gibt keinen Wächter im Hintergrund und damit kein Wettrennen mit der Signalbehandlung der Shell. `timeout` ist keine Installationsvoraussetzung. Der Eingang bleibt grössenbeschränkt. `DROP_TOTAL_BACKUP_BYTES` begrenzt bestehende Dateien **plus** eingehendes Archiv auf insgesamt 2147483648 Bytes (2 GiB). Eine einzelne Prüf-Byteprobe erkennt Überlauf; danach wird die neue Datei verworfen. Retention löscht erst nach erfolgreicher Prüfung. Deshalb muss vor dem Upload Platz für eine weitere Kopie vorhanden sein; ein gefüllter Bestand wird nicht vorab gelöscht. Auch ein identischer Retry braucht vorübergehend Platz. Es wird nichts entpackt.

Vor der Installation mit dem Eigentümer die Grösse des vorhandenen Archivverzeichnisses prüfen; liegt sie schon über dem Budget, lehnt der neue Empfänger Uploads ab. Ein anderes Budget nur ausdrücklich festlegen. Danach in dieser Reihenfolge auf dem Server (vom Eigentümer ausgeführt; am 20. Oktober 2026 war `/usr/local/sbin/minitandem-drop` gleich `ops/drop.sh`):

```sh
cd /opt/minitandem
sh -n ops/drop.sh
dash -n ops/drop.sh
sudo install -o root -g root -m 755 ops/drop.sh /usr/local/sbin/minitandem-drop
```

Mit dem bestehenden projektspezifischen Drop-Schlüssel einen kleinen Test-Heartbeat und ein Testarchiv über den normalen Client senden; Prüfsumme, Rechte und fehlende Temporärdateien prüfen. Kein Test mit Familiendaten. Der Watcher und die Timer bleiben zunächst unverändert. Ein abgelehnter paralleler Upload hat Exit-Code 1; der Client wiederholt ihn nicht als Netzwerkfehler. Nach Ende des ersten Uploads gezielt erneut senden oder den nächsten geplanten Lauf prüfen.

### Empfohlene Benutzer- und Dateisystemgrenze (Vorschlag, nicht angewendet)

Der Skript-Lock und das Budget ersetzen keine Betriebssystemgrenze. Die folgenden Befehle sind eine **separate, vom Eigentümer freizugebende Host-Änderung**. Keine bestehenden Konten oder globalen SSH-Regeln ersetzen. Der neue Benutzer gehört nur zu diesem Projekt. Zuerst den dedizierten Empfänger vorbereiten:

```sh
sudo useradd --system --user-group --create-home --home-dir /var/lib/minitandem-drop --shell /bin/sh minitandem-drop
sudo install -d -o minitandem-drop -g minitandem-drop -m 700 /var/lib/minitandem-drop/editorial-backups
sudo install -d -o root -g root -m 755 /etc/ssh/authorized_keys
sudo install -o root -g root -m 600 /dev/null /etc/ssh/authorized_keys/minitandem-drop
sudoedit /etc/ssh/authorized_keys/minitandem-drop
```

In die letzte Datei **nur** den bereits geprüften öffentlichen Schlüssel dieses Projekts mit `restrict,command="/usr/local/sbin/minitandem-drop"` eintragen, keinen privaten Schlüssel. Ein erneutes `install /dev/null` würde die Datei leeren; diesen Vorbereitungsschritt nur einmal ausführen. Alte Archive mit dem Eigentümer kopieren und prüfen, bevor der Client umgestellt wird; nichts aus anderen Backup-Verzeichnissen übernehmen.

Eine feste root-eigene Wrapperdatei setzt die neuen Pfade, ohne vom SSH-Client gelieferte Umgebungsvariablen zu übernehmen:

```sh
sudo install -d -o root -g root -m 755 /usr/local/libexec
sudo install -o root -g root -m 755 /opt/minitandem/ops/drop.sh /usr/local/libexec/minitandem-drop
sudo tee /usr/local/sbin/minitandem-drop >/dev/null <<'WRAPPER'
#!/bin/sh
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export WATCH_DIR=/var/lib/minitandem-watch
export DROP_BACKUP_DIR=/var/lib/minitandem-drop/editorial-backups
export DROP_KEEP=1
export DROP_MAX_BACKUP_BYTES=2147483648
export DROP_MAX_HEARTBEAT_BYTES=16384
export DROP_TOTAL_BACKUP_BYTES=2147483648
export DROP_READ_SECONDS=300
export DROP_GZIP_SECONDS=30
exec /usr/local/libexec/minitandem-drop
WRAPPER
sudo chown root:root /usr/local/sbin/minitandem-drop
sudo chmod 755 /usr/local/sbin/minitandem-drop
```

Der Watch-Pfad muss beim tatsächlichen Wechsel dem neuen Benutzer gehören; der root-Watcher kann ihn weiter lesen. Nicht beide Client-Benutzer gleichzeitig betreiben. Erst nach einem geprüften Kopier-/Umschaltplan `sudo chown -R minitandem-drop:minitandem-drop /var/lib/minitandem-watch` ausführen und auf dem Mac `MINITANDEM_DROP_USER=minitandem-drop` setzen. Den alten Zugang erst nach erfolgreichen Tests widerrufen.

Die Quota-Befehle gelten **nur für ein bereits mit Benutzerquotas eingerichtetes ext4-Dateisystem**. Sie brechen sonst ab. Ein nötiger Umbau von Mount/Fstab, ein neues Volume oder eine XFS-Quota braucht einen eigenen Plan; nicht das Root-Dateisystem blind remounten. Nach der Freigabe:

```sh
sudo apt-get install quota
bash <<'QUOTA'
set -euo pipefail
quota_mount=$(findmnt -n -o TARGET --target /var/lib/minitandem-drop)
[ "$(findmnt -n -o FSTYPE --target /var/lib/minitandem-drop)" = ext4 ]
findmnt -n -o OPTIONS --target /var/lib/minitandem-drop | tr ',' '\n' | grep -qx usrquota
sudo quotaon -u "$quota_mount"
sudo setquota -u minitandem-drop 2097152 2097152 0 0 "$quota_mount"
sudo quota -u minitandem-drop
QUOTA
```

Soft- und Hard-Limit sind 2 GiB in KiB. Die Systemquota zählt auch Metadaten und andere Dateien dieses Benutzers; der nutzbare Archivraum kann deshalb etwas kleiner sein. Falls der Bestand nicht hineinpasst, anhalten und mit dem Eigentümer Platz/Retention entscheiden. Die App-Dateien und Familiendaten bleiben einem anderen Benutzer zugeordnet.

Optional den Benutzer zusätzlich in `/etc/ssh/sshd_config.d/minitandem-drop.conf` einschränken (Datei vorher auf Konflikte prüfen, nicht überschreiben):

```text
Match User minitandem-drop
    AuthorizedKeysFile /etc/ssh/authorized_keys/minitandem-drop
    ForceCommand /usr/local/sbin/minitandem-drop
    PermitTTY no
    AllowTcpForwarding no
    AllowAgentForwarding no
    X11Forwarding no
    PermitTunnel no
    PermitUserEnvironment no
    MaxSessions 1
Match all
```

Vor einem Reload `sudo sshd -t` und `sudo sshd -T -C user=minitandem-drop,host=localhost,addr=127.0.0.1` prüfen. Nur bei gültiger, erwarteter Ausgabe `sudo systemctl reload ssh`. Eine bestehende Admin-Sitzung offen halten, dann den beschränkten Zugang testen. Der Skript-Lock gilt über Verbindungen hinweg; `MaxSessions 1` allein wäre keine globale Upload-Grenze. Diese Benutzer-, Quota- und SSH-Änderungen wurden in diesem Auftrag weder angewendet noch am echten Host geprüft.

**Heartbeat: `ops/cycle-run.mjs`.** Das Programm in der plist des Zyklus ist nicht mehr `editorial/cycle.mjs`, sondern `ops/cycle-run.mjs`. Es startet den Zyklus mit denselben Argumenten, derselben Ausgabe und demselben Exit-Code und sendet danach einen Heartbeat: `{at, exit, ok, reason, paused, skipped, runId, startedAt, seconds, daily, failedSteps, needsOwner:{count,text}, approvedUpdates, jobsRun, record}`. Der Heartbeat enthält nur Zähler, Schrittnamen, Karten-IDs und kurze Codes, keine Kartentexte und keine Zitate. Ein Heartbeat, der nicht ankommt, wird im Log des Zyklus vermerkt (drei Versuche mit 15 und 45 Sekunden Pause bei nicht erreichbarem Server), ändert aber den Exit-Code nie. `--status` und `--dry-run` führen keinen Zyklus aus und senden nichts.

*Quittung und Lauf-ID.* Jeder Aufruf von `cycle-run.mjs` erzeugt eine zufällige Lauf-ID (`runId`) und gibt sie dem Zyklus in der Umgebungsvariable `MINITANDEM_CYCLE_RUN_ID` mit. `editorial/cycle.mjs` schreibt sie in seine Quittung `editorial/workflow-state/cycle/latest.json` (bei jedem Ausgang: Lauf, Pause, Überspringen, Blockade). Eine Quittung zählt nur, wenn sie diese ID trägt; eine fehlende, nicht lesbare, ältere oder von einem überlappenden Lauf geschriebene Quittung zählt nicht. `ok` und `reason` sagen, was daraus folgt:

| `ok` | `reason` | Bedeutung |
| --- | --- | --- |
| `true` | `null` | Der Lauf ist fertig und nichts braucht den Eigentümer. Zwei absichtliche Auslassungen sind hier erkennbar und gelten als lebendig, aber nicht als geleistete Arbeit: `paused:true` (Pause durch `editorial/cycle.pause`) und `skipped:"another cycle is still running"`. Der Wächter beurteilt beide nicht und lässt den Zustand «failed» unverändert. |
| `false` | `exit` | Der Zyklus endete mit einem Exit-Code ungleich 0. |
| `false` | `no-receipt` | Der Zyklus endete mit 0, aber zu diesem Aufruf gibt es keine Quittung. Über seine Arbeit ist nichts bekannt, deshalb gilt der Lauf nicht als Erfolg. |
| `false` | `needs-owner` | Die Quittung ist da, und der Zyklus meldet selbst, dass er den Eigentümer braucht (dieselbe Bedingung wie das Banner auf dem Mac, `needsOwner` in `editorial/cycle.mjs`). So geht auch ein Stapel, der wegen fehlendem Claude-Login nichts tat und mit 0 endete, nicht unter. |

Ein Heartbeat älterer Form hat kein `reason`; der Wächter meldet ihn weiterhin und schreibt «not stated (heartbeat from an older version)».

**Tägliche Kopie: `ops/editorial-offsite.mjs`.** Ein eigener launchd-Agent `ch.minitandem.editorial-offsite` startet es täglich um 06.50 Uhr, vor dem ersten Zyklus. Das Skript ruft `node editorial/backup.mjs create --to=<Zwischenordner>/<Datum>` und `verify` auf, packt den Ordner mit `tar -czf`, bildet die SHA-256-Summe und streamt das Archiv an `ssh … backup <Datum> <Summe>`. Danach löscht es Ordner und Archiv auf dem Mac: Die Platte ist knapp, der Server hält die neue Kopie. Nach dem Hochladen räumt es den Mac auf (`ops/retention.mjs`, auch von Hand mit `--dry-run`): Von den Release-Schnappschüssen in `editorial/workflow-state/release-snapshots` bleiben die zwei neuesten, von den nächtlichen Archiven in `~/Backups/minitandem` je das neueste. Was jünger als ein Tag ist, bleibt; vor jedem Löschen steht eine Zeile in `removed.jsonl` im selben Ordner, und ohne diese Zeile wird nicht gelöscht. Ein Fehler beim Aufräumen wird gemeldet und lässt die Kopie nicht scheitern. Die lokale Kopie der Warteschlange (`node editorial/workflow.mjs backup`) behält ebenfalls nur die neueste. Der Zwischenordner liegt ausserhalb des Repositorys (`~/Backups/minitandem-editorial/staging`). Scheitert ein Schritt, nennt die Fehlermeldung den Schritt, der Exit-Code ist 1, und im Zwischenordner bleibt nichts liegen. `create` verweigert, solange ein Auftrag ausgeliehen ist; das ist um 06.50 Uhr normalerweise nicht der Fall, ein verpasster Tag wird vom Wächter erst nach 36 Stunden gemeldet. `--dry-run` macht alles ausser dem Hochladen und behält das Archiv (Pfad, Grösse und Summe stehen in der Ausgabe).

Das Archiv enthält den privaten redaktionellen Zustand (Warteschlange, Belege, Quelltexte), aber **keine Familiendaten** (`familyDataIncluded:false`). Auf dem Server liegt es in `~/editorial-backups` (Modus 700). Es liegt damit auf demselben Server wie die Seite: Es schützt vor dem Verlust des Macs, nicht vor dem Verlust des Servers. Der Agent `ch.minitandem.pull-backups` holt nur `backups/minitandem-*.tgz` und damit diese Kopien nicht zurück auf den Mac.

**Sperre: ein Lauf zur Zeit.** Der Zyklus (`editorial/workflow-state/cycle/cycle.lock`) und die tägliche Kopie (`<Zwischenordner>/.offsite.lock`) benutzen dieselbe Sperre (`editorial/process-lock.mjs`). Sie ist eine einzelne Datei mit Prozess-ID, Token, Startzeit und der Startzeit des Prozesses laut `ps`. Die Datei wird zuerst vollständig in eine Temporärdatei geschrieben und dann in einem Schritt an ihren Platz gelegt (`link` scheitert, wenn der Name vergeben ist): Es gibt nie eine Sperre ohne Besitzer, und zwei gleichzeitige Läufe können sie nicht beide bekommen. Der zweite Lauf meldet «another cycle is still running» (Zyklus) bzw. «another run is active» (Kopie) und tut nichts.

- Veraltet ist die Sperre nur, wenn der Prozess nicht mehr lebt oder seine Prozess-ID inzwischen einem anderen Prozess gehört (die Startzeit des Prozesses weicht von der notierten ab). Ein lebender Besitzer wird nie wegen der Zeit verdrängt: nicht nach drei Stunden, nicht nach einem Ruhezustand des Macs, nicht bei einer vorgestellten Uhr. Die frühere Regel («nach drei Stunden gilt eine Sperre als verwaist») gibt es nicht mehr.
- Einzige Ausnahme: Konnte beim Anlegen die Startzeit nicht ermittelt werden (`ps` fehlt oder antwortet nicht), lässt sich die gleiche Prozess-ID nicht von einer wiederverwendeten unterscheiden. Dann wird die Sperre nach 24 Stunden als veraltet behandelt; ein Lauf ist durch die Zeitlimits seiner Schritte auf wenige Stunden begrenzt.
- Eine veraltete Sperre entfernt genau ein Lauf: Er legt dafür eine Markierungsdatei an (`cycle.lock.reap-<Token>`, nur einer kann das), liest die Sperre noch einmal und entfernt sie nur, wenn es noch dieselbe ist. Eine inzwischen ersetzte Sperre bleibt. Die Markierung eines Prozesses, der dabei starb, verfällt nach zwei Minuten.
- Freigeben darf nur, wem das Token in der Datei noch gehört. Ein alter Besitzer, dessen Sperre ersetzt wurde, löscht die neue nicht; er schreibt «the lock was not ours any more» ins Log.
- Eine Sperrdatei, die sich nicht lesen lässt, bleibt zehn Minuten unangetastet und wird danach entfernt. Temporärdateien eines getöteten Laufs räumt der nächste Lauf nach einer Stunde weg.
- Der Zyklus liest den gemeinsamen Planungszustand (`state.json`, die Marken der Warteschlange) erst, nachdem er die Sperre hat; `--dry-run` ändert nichts und nimmt keine Sperre.

*Alte Sperre auf dem Mac beim ersten Lauf nach der Umstellung.* Frühere Versionen legten Verzeichnisse an (`editorial/workflow-state/cycle/lock/` mit `owner.json`, und `<Zwischenordner>/.lock/` mit `pid`). Die neue Version liest sie weiter: Ein Verzeichnis mit lebendem Besitzer, jünger als drei Stunden (die Grenze der alten Version), lässt den Lauf überspringen und bleibt unberührt, damit ein Lauf der alten Version nicht gestört wird. Ist der Besitzer nicht mehr da, ist das Verzeichnis älter als drei Stunden oder hat es keinen lesbaren Besitzer und ist älter als eine Minute, wird es entfernt und der Lauf geht normal weiter. Meist gibt es gar kein altes Verzeichnis, weil die alte Version es am Ende jedes Laufs löscht. Die neue Sperre liegt unter anderem Namen (`cycle.lock`, `.offsite.lock`); niemand muss etwas von Hand löschen. Meldet ein Lauf dauernd «still running», prüft man mit `cat editorial/workflow-state/cycle/cycle.lock` und `ps -p <pid>`, ob der Prozess wirklich läuft; läuft er nicht, räumt der nächste Lauf von selbst auf.

**Wächter: `ops/cycle-watch.sh`.** Ein systemd-Timer startet ihn alle 30 Minuten (`ops/systemd/minitandem-cycle-watch.service` und `.timer`). Er läuft als root wie `minitandem-health.service` (das Relay-Passwort ist nur für root lesbar) und nutzt dieselben Mail-Einstellungen (`HEALTH_MAIL_TO`, `HEALTH_MAIL_FROM`, `sendmail -t`). Er macht vier Prüfungen, jede mit eigenem gemerktem Zustand, und schickt **eine** Mail pro Zustandswechsel (Problem beginnt, Problem endet). Der Betreff beginnt mit «Minitandem editorial:».

| Betreff (nach dem Vorspann) | Wann | Was tun |
| --- | --- | --- |
| `cycle silent` / `cycle is running again` | kein Heartbeat seit mehr als `WATCH_SILENT_HOURS` (10) Stunden | Mac an und wach? `launchctl list \| grep minitandem`, `tail ~/Library/Logs/minitandem-editorial-cycle.log` |
| `cycle failed` / `cycle works again` | der letzte Heartbeat sagt `ok:false` (und nicht `paused`): Exit-Code ungleich 0 (`exit`), Exit-Code 0 ohne Quittung dieses Laufs (`no-receipt`) oder der Zyklus meldet selbst, dass er den Eigentümer braucht (`needs-owner`; dieselbe Bedingung wie das Banner auf dem Mac: fehlgeschlagener Schritt, Auftrag mit «attention», Circuit-Breaker, Claude-Login nicht verfügbar, Stapel abgebrochen); die Mail nennt in der Zeile `Reason:` den Grund, dazu Exit-Code und Schritte | `node editorial/cycle.mjs --status`, Log wie oben; bei `no-receipt` steht im Log `cycle-run: the cycle exited with 0 but left no receipt of run …` |
| `off-site copy missing` / `off-site copy is back` | kein Archiv seit mehr als `WATCH_BACKUP_HOURS` (36) Stunden | `tail ~/Library/Logs/minitandem-editorial-offsite.log` |
| `cycle paused past its date` / `cycle pause is over` | der letzte Heartbeat ist eine Pause, deren `until` vorbei ist (`pauseExpired:true`); eine Pause ohne `until` wird nicht beurteilt | `cat editorial/cycle.pause`; die Datei löschen, sobald ihr Grund erledigt ist |

Das Alter einer Datei ist ihr Alter auf dem Server, eine falsche Uhr auf dem Mac kann ein Schweigen also nicht verdecken. Eine Datei, die noch nie ankam, zählt ab dem ersten Lauf des Wächters; wird er vor dem Mac eingerichtet, bleibt er bis zum Ablauf der Frist still. Ein Heartbeat mit `paused:true` oder `skipped` gilt als lebendig und lässt den Zustand «failed» unverändert. Eine Mail, die nicht rausging, wird nicht als gesendet gemerkt; der nächste Lauf versucht es noch einmal. Exit-Code: 0 alles in Ordnung, 1 ein Problem ist offen (`SuccessExitStatus=0 1`), 2 eine Mail liess sich nicht senden.

Die zehn Stunden für «silent» ergeben sich aus der Nachtpause von 9 Stunden zwischen 22.30 und 07.30 Uhr. Schläft der Mac nachts und wacht erst nach 08.30 Uhr auf, kommt die Mail zu Recht; wer das nicht will, erhöht den Wert mit `sudo systemctl edit minitandem-cycle-watch.service` (`Environment=WATCH_SILENT_HOURS=14`).

**Einrichten, Server** (in dieser Reihenfolge):

```
cd /opt/minitandem                                  # Stand mit den neuen Dateien, siehe «Update»
sudo install -m 755 ops/drop.sh /usr/local/sbin/minitandem-drop
sudo install -d -o ubuntu -g ubuntu -m 755 /var/lib/minitandem-watch
install -d -m 700 ~/editorial-backups
# die Zeile aus ~/.ssh/minitandem_drop_ed25519.pub des Macs mit dem Vorspann von oben eintragen:
echo 'restrict,command="/usr/local/sbin/minitandem-drop" ssh-ed25519 AAAA… minitandem-drop' >> ~/.ssh/authorized_keys
addr=$(systemctl show minitandem-health.service -p Environment --value | tr ' ' '\n' | sed -n 's/^HEALTH_MAIL_TO=//p')
sed "s|EMPFAENGER|$addr|" ops/systemd/minitandem-cycle-watch.service | sudo tee /etc/systemd/system/minitandem-cycle-watch.service >/dev/null
sudo install -m 644 ops/systemd/minitandem-cycle-watch.timer /etc/systemd/system/minitandem-cycle-watch.timer
sudo systemctl daemon-reload && sudo systemctl enable --now minitandem-cycle-watch.timer
sudo systemctl start minitandem-cycle-watch.service && journalctl -u minitandem-cycle-watch -n 3
```

Die letzte Zeile muss `cycle-watch: silent=ok failed=ok backup=ok pause=ok` ausgeben. Die Adresse steht wie beim Gesundheitstest nur auf dem Server, nicht im Repository.

**Einrichten, Mac:**

```
ssh-keygen -t ed25519 -N '' -C minitandem-drop -f ~/.ssh/minitandem_drop_ed25519
ssh-keygen -F 179.237.77.144 > /dev/null || echo "Der Server-Schlüssel fehlt in known_hosts"
```

Das Programm ruft `ssh` mit `-F /dev/null -o StrictHostKeyChecking=yes -o BatchMode=yes` auf: Ein unbekannter oder geänderter Server-Schlüssel führt zu einem Fehler, nicht zu einer Rückfrage. Fehlt der Eintrag, ihn einmal von Hand aufnehmen und den Fingerabdruck mit `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` auf dem Server vergleichen. Host, Benutzer und Schlüssel lassen sich mit `MINITANDEM_DROP_HOST`, `MINITANDEM_DROP_USER` und `MINITANDEM_DROP_KEY` ändern. Dann, nachdem die Schlüsselzeile auf dem Server eingetragen ist:

```
ssh -F /dev/null -i ~/.ssh/minitandem_drop_ed25519 -o IdentitiesOnly=yes -o BatchMode=yes ubuntu@179.237.77.144 id
# muss mit «minitandem-drop: unknown command» enden, Exit-Code 1: der Schlüssel führt nur den Drop aus

REPO=/Pfad/zum/Checkout                             # der Ordner mit ops/ und editorial/
node $REPO/ops/editorial-offsite.mjs --dry-run      # alles ausser dem Hochladen
node $REPO/ops/editorial-offsite.mjs                # einmal von Hand: das erste Archiv auf dem Server
sed -e "s|@REPO@|$REPO|g" -e "s|@HOME@|$HOME|g" $REPO/ops/launchd/ch.minitandem.editorial-offsite.plist > ~/Library/LaunchAgents/ch.minitandem.editorial-offsite.plist
plutil -lint ~/Library/LaunchAgents/ch.minitandem.editorial-offsite.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ch.minitandem.editorial-offsite.plist
```

Die bestehende `ch.minitandem.editorial-cycle.plist` ändert sich nur in einer Zeile: Im Feld `ProgramArguments` wird `…/editorial/cycle.mjs` zu `…/ops/cycle-run.mjs` (das Programm bleibt `/usr/local/bin/node`). Zwischen zwei Läufen, nie während eines Stapels:

```
sed -i '' 's|/editorial/cycle.mjs|/ops/cycle-run.mjs|' ~/Library/LaunchAgents/ch.minitandem.editorial-cycle.plist
launchctl bootout gui/$(id -u)/ch.minitandem.editorial-cycle
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ch.minitandem.editorial-cycle.plist
```

Im Log des Zyklus (`~/Library/Logs/minitandem-editorial-cycle.log`) steht nach dem nächsten Lauf `cycle-run: heartbeat sent`.

**Wiederherstellen aus der Kopie.** Das Archiv holen (mit dem Admin-Schlüssel des Eigentümers, nicht mit dem Drop-Schlüssel), auspacken, prüfen, in einen neuen Ordner einspielen:

```
scp ubuntu@179.237.77.144:editorial-backups/editorial-JJJJ-MM-TT.tar.gz ~/Downloads/
mkdir ~/restore && tar -xzf ~/Downloads/editorial-JJJJ-MM-TT.tar.gz -C ~/restore
cd $REPO
node editorial/backup.mjs verify ~/restore/JJJJ-MM-TT
node editorial/backup.mjs restore ~/restore/JJJJ-MM-TT --to="$HOME/restore/arbeitsbereich"
```

`verify` prüft Summen, Warteschlange und Umfang; `restore` verlangt einen neuen, leeren Zielordner, legt dort den Arbeitsbereich samt Warteschlange (`editorial/workflow-state/jobs.sqlite`) an und vergleicht den Katalog mit dem Manifest. Nichts wird überschrieben. Der Arbeitsbereich ersetzt den Checkout erst, wenn der Eigentümer es entscheidet, bei gesetzter Pause und ohne ausgeliehenen Auftrag. Familiendaten sind nicht im Archiv.

**Pausieren und abschalten.**

- Zyklus pausieren: `touch editorial/cycle.pause`. Der Zyklus tut nichts, die Heartbeats sagen `paused:true`, es kommt weder «silent» noch «failed». Aufheben: Datei löschen. Die Pause endet nie von selbst. Nennt sie ein `until`, das vorbei ist, schickt der Wächter einmal «cycle paused past its date» (seit 18. November 2026: am 8. November blieb eine Pause zehn Tage lang unbemerkt liegen); eine Pause ohne `until` meldet er nicht.
- Tägliche Kopie anhalten: `launchctl bootout gui/$(id -u)/ch.minitandem.editorial-offsite` (wieder starten mit `bootstrap`). Nach 36 Stunden kommt «off-site copy missing».
- Wächter anhalten: `sudo systemctl stop minitandem-cycle-watch.timer` (starten mit `start`); die gemerkten Zustände bleiben erhalten.
- Jeden Zugriff des Macs sperren: die Zeile mit `minitandem-drop` aus `~/.ssh/authorized_keys` löschen.

**Stand.** Die Skripte laufen im Test (`ops-watch.test.mjs`) mit Ersatzprogrammen für `ssh`, `sendmail` und `editorial/backup.mjs` in Wegwerf-Ordnern, `drop.sh` und `cycle-watch.sh` unter `sh` und `dash`, und `cycle-run.mjs` und `editorial-offsite.mjs` gegen das echte `drop.sh`. Die Sperre ist mit erfundenen Prozessen und einer verstellbaren Uhr getestet (`editorial/process-lock.test.mjs`: zwei Bewerber, verzögertes Anlegen, ein lebender Besitzer über Tage, wiederverwendete Prozess-ID, Freigabe durch einen alten Besitzer, alte Verzeichnisse) und mit echten, gleichzeitig gestarteten Prozessen; der Zyklus selbst wurde dabei nie gestartet. Mit dem echten `editorial/backup.mjs` wurden `--dry-run`, `verify` und `restore` in einem Arbeitsbaum durchgespielt (leere Warteschlange). Die Einrichtung auf dem Server und auf dem Mac steht noch aus; hier wird sie mit Datum eingetragen.

## Restore-Drill (Checkliste)

Mindestens vierteljährlich und nach jeder Änderung am Sicherungsablauf, **ohne den laufenden Dienst anzutasten**:

- [ ] Jüngstes Archiv `minitandem-state-….tgz` auf den Server zurückholen (von dort, wohin es kopiert wurde), nicht aus `~/backups`.
- [ ] Archiv lesen: `tar tzf minitandem-state-….tgz` zeigt `families.json`, `demo-family-key.txt`, `corrections/`, `backup-*.json`.
- [ ] Leeres Test-Volume anlegen: `docker volume create minitandem_state_drill`.
- [ ] Einspielen: `docker run --rm -v minitandem_state_drill:/state -v ~/backups:/backup:ro alpine sh -c 'tar xzf /backup/<DATEI>.tgz -C /state && chown -R 1000:1000 /state'`.
- [ ] Wegwerf-Container mit dem Test-Volume starten: `docker run -d --rm --name minitandem-drill -p 127.0.0.1:18787:8787 -v minitandem_state_drill:/state minitandem-app:$(grep ^MINITANDEM_TAG .env | cut -d= -f2)`.
- [ ] `curl -fsS http://127.0.0.1:18787/healthz` antwortet `ok`.
- [ ] Der Schlüssel der Demo-Familie funktioniert: `curl -fsS -H "Authorization: Bearer $(docker exec minitandem-drill cat /state/demo-family-key.txt)" http://127.0.0.1:18787/api/v1/family` antwortet mit 200.
- [ ] Es gibt keinen Editor-Schlüssel: `docker exec minitandem-drill node -e "console.log(JSON.parse(require('fs').readFileSync('/state/families.json','utf8')).adminHash)"` gibt `null` aus.
- [ ] Aufräumen: `docker stop minitandem-drill && docker volume rm minitandem_state_drill`.
- [ ] Datum, Archivname und Ergebnis notieren. Schlug ein Schritt fehl, ist die Sicherung nicht brauchbar: Ursache beheben und den Drill wiederholen.
- [ ] Die Zertifikats-Sicherung (`minitandem-caddy-….tgz`) wenigstens einmal lesen (`tar tzf …`); ein Wiederherstellen von Zertifikaten wird nur bei Bedarf geübt.

## Stand der Prüfung

Geprüft auf dem Entwicklungsrechner, ohne Docker:

- Die Dateien `compose.yaml` und `compose.local.yaml` wurden mit einem YAML-Parser gelesen; Struktur und Regeln (nur Caddy mit Ports, benannte Volumes, `read_only`, Pflichtvariable `ACME_EMAIL`) prüft `docker-files.test.mjs`.
- `docker/entrypoint.sh` läuft im Test mit einem leeren Zustandsordner: eine Demo-Familie, kein Editor-Schlüssel, `/healthz` antwortet, ein zweiter Start ändert nichts.
- `ops/healthcheck.sh` läuft im Test gegen einen Wegwerf-Server mit einem Ersatz für `sendmail`: eine Mail beim Ausfall, eine bei der Rückkehr, sonst keine.
- `ops/deploy.sh` läuft im Test (`deploy.test.mjs`) mit Ersatzprogrammen für `ssh`, `docker`, `gh` und `curl`; der «Server» ist ein lokaler Git-Klon. Geprüft sind: Abbruch ohne genau einen vollständigen Commit, ohne grüne CI (kein, laufender oder fehlgeschlagener Lauf), bei 20 % weniger Karten (und die Grenze 272/273 von 321), bei geändertem Checkout; die Vorschau ohne Volume auf `127.0.0.1`; der Tag und der Rollback-Befehl am Ende; die Rückkehr zum alten Tag und Checkout, wenn der neue Container nicht `healthy` wird, das öffentliche `/healthz` die Vorschau nicht zeigt oder der Build scheitert.
- Die Regeln aus `.dockerignore` werden im Test nachgebildet; kein privater Pfad der Audit-Liste gelangt in den Build-Kontext.
- Grenzen des Dienstes (`server-limits.test.mjs`, echter Listener): 413 sofort bei angekündigten 50 MB und 5 gesendeten Byte (vorher Wartezeit), Grenzen je Route, Abbruch beim Lesen ohne angekündigte Länge, Abbruch bei hängendem Kopf oder Body, 429 pro Schlüssel, Preflight nur für die Familien-Routen, lokale Herkunft nur ausserhalb von `NODE_ENV=production`. Die Caddyfile ist nur als Text geprüft; `caddy validate` und die Header laufen erst auf dem Server (Abschnitt «Prüfen nach dem Umschalten»).

Auf dem Server, am 14. Oktober 2026:

- Deployment nach «Erstes Deployment»: Das Image wurde gebaut, beide Container laufen, Caddy hat die Zertifikate für `minitandem.ch` und `www.minitandem.ch` von Let's Encrypt bezogen. Von aussen geprüft: `www` und `http` leiten auf `https://minitandem.ch` um, `/healthz` antwortet, die Editor-Pfade antworten mit 404, die Oberfläche läuft in allen drei Sprachen.
- Ein Update nach «Update» lief durch; das vorherige Image blieb für einen Rollback erhalten.
- Sichern und Wiederherstellen wurden geübt (siehe dort).
- Überwachung per E-Mail eingerichtet: Eine Testmail sowie je eine Mail für Ausfall und Rückkehr wurden über `mail.infomaniak.com:587` verschickt, vom Relay angenommen und kamen an; der Timer läuft alle fünf Minuten.

Auf dem Server, am 15. und 16. Oktober 2026:

- `ops/deploy.sh` in der ersten Fassung hat am 15. Oktober `3c5ebf2` und `a3f8819` ausgeliefert: Vorschau auf `127.0.0.1` mit eigenem tmpfs (`uid=1000,gid=1000` wurde angenommen), Vergleich der Kartenzahl mit live, Umschalten, Prüfung von `/healthz` von aussen.
- Die jetzige Fassung mit Sperre und Operationsdatei lief am 16. Oktober zweimal. Der erste Lauf (`a145e42`) hielt vor dem Umschalten an: Die Vorschau konnte `server.mjs` nicht lesen (EACCES; der entfernte Teil setzte `umask 077` vor dem Checkout). Das Skript stellte Checkout und Tag selbst wieder her, die Seite lief ohne Unterbrechung weiter; `.deployments/209aee1d…` steht auf `rolled-back`. Nach der Korrektur (`101784e`) lief der zweite Lauf durch (`.deployments/7abfc623…`, `done`); `/healthz` nennt seitdem 295 veröffentlichte und 26 archivierte Karten.
- Der Drop-Schlüssel mit erzwungenem Befehl ist eingerichtet: Heartbeats des Zyklus und die tägliche Kopie kommen an, jeder andere Befehl wird abgelehnt. Eine Kopie vom 15. Oktober wurde in einen leeren Ordner wiederhergestellt und hat ihre Freigaben selbst bestätigt.

**Nicht geprüft:** ein Rollback *nach* dem Umschalten auf dem echten Server (geübt ist bisher nur der Abbruch davor) und das Erneuern eines Zertifikats. Die jetzigen Zertifikate gelten bis zum 12. Januar 2027; Caddy erneuert sie vorher selbst, voraussichtlich ab Mitte Dezember 2026.

**Neustart des ganzen Servers: geprüft am 8. Dezember 2026, zweimal.** Sicherheitsupdates installiert der Server selbst (`unattended-upgrades`), startet aber nicht neu; ein neuer Kernel wartet dann in `/var/run/reboot-required`. Übrige Updates (auch Docker aus dessen eigener Paketquelle) kommen nur mit `sudo apt-get --with-new-pkgs upgrade`; das startet Docker neu, die Website fehlte dabei rund 40 Sekunden. Ablauf: `minitandem-backup` ausführen und das Archiv auf den Mac holen, `sudo systemctl reboot`, danach `/healthz`, `docker compose ps` und `ls /var/run/reboot-required` prüfen. Beim zweiten Neustart antwortete SSH nach rund 40 Sekunden und `/healthz` nach 83 Sekunden wieder mit 200 (davor 503, solange der Dienst startet). Die Container kamen ohne Eingriff zurück (`restart: unless-stopped`, Docker startet beim Booten), ebenso Cron und das Zertifikat. Stand danach: Kernel 6.8.0-155, Docker 29.10.1.

## Kalender-Abo (`/api/v1/calendar.ics`)

In der Ansicht «Gemerkt» bietet die Seite ein Kalender-Abo an, sobald ein gemerktes Angebot einen kommenden Termin mit Datum hat; auf einer Angebotsseite mit kommenden Terminen gibt es dasselbe für dieses eine Angebot. Der Dialog enthält einen `webcal://`-Link, einen Link für Google Kalender und «Link kopieren». Die Kalender-App holt die Adresse `https://minitandem.ch/api/v1/calendar.ics?ids=…&lang=…` selbst ab und fragt alle paar Stunden neu (`REFRESH-INTERVAL` und `X-PUBLISHED-TTL` sechs Stunden, `Cache-Control` eine Stunde).

Der Dienst speichert dabei nichts: keine Cookies, kein Schlüssel, kein Zustand. Die Route antwortet auch bei ausgeschaltetem Familienabgleich und mit `MINITANDEM_API_ONLY=1`; Caddy reicht sie wie alle `/api/*`-Pfade unverändert weiter. Die Liste der Karten steht in der Adresse und geht nur an unseren Server (bei Google Kalender holt Google die Adresse ab). Das Zugriffsprotokoll speichert keine URI (siehe «Neue Zugriffsprotokolle»), die Kartenliste landet also in keinem Protokoll. Die Datenschutzerklärung nennt das Abo in den drei Sprachen.

Die Schaltfläche erscheint nur in einem Build, dessen Dienst die Route beantwortet: `features.mjs` (`calendarFeedEnabled`) schreibt `calendarFeed` in `features.js`, und nur `MINITANDEM_CALENDAR_FEED=1` schaltet es ein. Das Dockerfile setzt den Wert im Build-Schritt auf 1. Ein Build für einen statischen Host und die Builds der Browser-Prüfungen lassen das Abo weg. Die Route selbst antwortet unabhängig davon.

Prüfen nach einem Deployment: `curl -sI 'https://minitandem.ch/api/v1/calendar.ics?ids=krabbel-ursen&lang=de'` antwortet mit 200 und `text/calendar; charset=utf-8`; ohne `ids` kommt ein leerer Kalender, mit mehr als 60 Kennungen 400.

## Wetter (`/api/v1/weather/days`, `/api/v1/weather/hours`)

Die Seite zeigt die Vorhersage für den Ort eines Angebots im Freien und, wenn jemand einen Ausgangsort gewählt hat, für diesen Ort. Sie fragt dafür nur unseren Dienst (`connect-src 'self'`). Der Dienst holt die Vorhersage bei Open-Meteo (`https://api.open-meteo.com/v1/forecast`) und hält sie nur im Speicher (`weather.mjs`). Die Punkte stehen fest, bevor jemand fragt: die Zentren der Orte aus `data-towns.js` und die geprüften Adresspunkte der Karten im Freien (`outdoor.js`, `points`), am 25. Dezember 2026 zusammen 142.

Drei Antworten aus derselben Kopie: `/days` (sieben Tage: Wettercode, Tiefst- und Höchsttemperatur; für Listen), `/hours` (48 Stunden: Code, Temperatur, Niederschlag und seine Wahrscheinlichkeit; nur wenn etwas auf dem Bildschirm Stunden braucht) und die erste Fassung `/api/v1/weather` (sieben Hauptorte) für Seiten, die vor der Umstellung geladen wurden. Jede Antwort enthält alle Punkte: Aus der Anfrage geht nicht hervor, welchen Ort oder welche Karte jemand ansieht. Grösse mit erfundenen, wechselnden Werten: `/days` 7 kB (0,9 kB komprimiert), `/hours` 31 kB (3 kB komprimiert); echte Werte sind weniger regelmässig und werden etwas grösser.

Wie oft: Nur wenn eine Anfrage kommt und die Kopie älter als 60 Minuten ist, startet ein Abruf; gleichzeitige Anfragen teilen ihn und bekommen derweil die alte Kopie. Ohne Besucher fragt der Dienst nie. Die Punkte gehen in Paketen zu höchstens 50 hinaus, heute drei Anfragen. Jedes Paket hat seine eigene Kopie und Zeit; schlägt eines fehl (Zeitüberschreitung nach 5 Sekunden, HTTP-Fehler, eine Antwort, die die Prüfung nicht besteht, auch ein Ort, der nicht am verlangten Punkt liegt), bleiben die anderen unberührt, und für dieses wartet der Dienst 5 Minuten. Eine Kopie wird bis 6 Stunden nach ihrem Abruf ausgeliefert, immer mit ihrer Zeit; ab 90 Minuten nennt die Seite die Uhrzeit dazu und macht keinen Vorschlag mehr daraus. Gibt es gar keine Kopie, antwortet die Route mit 503 (`Cache-Control: no-store`), und die Seite zeigt kein Wetter.

Verbrauch: Open-Meteo zählt pro Ort (bis zehn Variablen und zwei Wochen) einen Aufruf, nicht pro HTTP-Anfrage. Die kostenlose Stufe erlaubt nicht-kommerzielle Nutzung unter 10'000 Aufrufen pro Tag, 5'000 pro Stunde und 600 pro Minute (gelesen am 25. Dezember 2026, https://open-meteo.com/en/pricing und https://open-meteo.com/en/terms).

| Fall | Aufrufe |
|---|---|
| ein Abruf aller Punkte | 142 (3 HTTP-Anfragen) |
| ein Tag mit Besuch zu jeder Stunde | 24 × 142 = 3'408 |
| eine Stunde lang nur Fehler | 12 × 142 = 1'704 |
| ein Tag nur Fehler | Obergrenze 6'000 (`MAX_LOCATIONS_PER_DAY`, je UTC-Tag) |
| Neustart | die Zählung beginnt neu, ein Abruf mehr (142) |

Ein Tag mit stündlichem Besuch und zehn Neustarts bleibt damit unter 5'000. Nur wenn die Obergrenze an einem Tag schon ausgeschöpft ist, würden danach 29 Neustarts mit je einem Besucher die 10'000 erreichen. `weather.test.mjs` rechnet die ersten vier Zeilen mit der wirklichen Zahl der Punkte nach. Nach einem Neustart wartet der erste Besucher höchstens 5 Sekunden auf die Vorhersage, die Seite selbst nicht. Ein Fehler steht als eine kurze Zeile im Log des Dienstes (`Weather refresh failed timeout`, `… HTTP 429`, `… malformed answer: …`), nie mit dem Inhalt der Antwort.

Von den Besuchern geht nichts hinaus: Die Adressen an Open-Meteo enthalten nur die öffentlichen Punkte, ohne Query, Header oder IP-Adresse der Anfrage. Der `User-Agent` lautet `minitandem.ch weather cache`. Über die Besucher wird nichts gespeichert oder protokolliert. Der Container braucht dafür ausgehendes HTTPS; auf dem Server ist nur Port 25 nach aussen gesperrt.

Lokal ansehen, ohne Open-Meteo zu fragen: `npm run build`, dann `node scripts/outdoor-demo.mjs`. Das Wetter und die mit «Demo» benannten Ausflüge darin sind erfunden.

Lizenz: Die Wetterdaten stehen unter CC BY 4.0; die Seite nennt Open-Meteo als Quelle neben dem Wetter (die Antwort trägt dafür `"source":"Open-Meteo"`).

Die Anzeige erscheint nur in einem Build, dessen Dienst die Route beantwortet: `features.mjs` (`weatherEnabled`) schreibt `weather` in `features.js`, und nur `MINITANDEM_WEATHER=1` schaltet es ein. Das Dockerfile setzt den Wert im Build-Schritt auf 1. Ausschalten: das Image mit `--build-arg MINITANDEM_WEATHER=0` bauen (oder das Build-Argument in `compose.yaml` setzen) und den Container neu erstellen; die Seite fragt dann nicht mehr nach dem Wetter, und ohne Anfragen ruft der Dienst Open-Meteo nie auf. Ein Build für einen statischen Host und die Builds der Browser-Prüfungen lassen das Wetter weg. Die Route selbst antwortet unabhängig davon.

### Vorschläge aus der Vorhersage (aus)

«Wo die Sonne scheint», «Vor dem Regen» und «Passende Zeit finden» haben einen eigenen Schalter: `MINITANDEM_ADVICE=1` beim Build (`features.mjs`, `adviceEnabled`), zusätzlich zu `MINITANDEM_WEATHER=1`. Der Standard ist aus, auch im Dockerfile. Der Rechenweg steht in `outdoor.js` (`plan`): eine Zeit nur für Orte mit geprüftem Adresspunkt, bestätigtem Zugang, frischer Vorhersage ohne Lücke und gewählter Dauer. Eine Stunde passt, wenn weder Regen noch Schnee erwartet wird (Wahrscheinlichkeit unter 20 % und weniger als 0,1 mm), ohne Nebel, Gewitter und Eis, bei −8 bis 30 Grad. Dauer und Weg wählt die Familie auf der Seite der Karte; beides bleibt im Speicher der Seite und geht nirgends hin. Ausschalten: Image mit `--build-arg MINITANDEM_ADVICE=0` neu bauen; die Vorhersage bleibt. Wird das Wetter ausgeschaltet, verschwinden auch die Vorschläge. Lokal ansehen: `node scripts/outdoor-demo.mjs --advice`.

Prüfen nach einem Deployment: `curl -s https://minitandem.ch/api/v1/weather/days | head -c 300` zeigt `"version":2` und `"source":"Open-Meteo"`; `curl -sI https://minitandem.ch/api/v1/weather/days` antwortet mit 200, `application/json; charset=utf-8` und `Cache-Control: public, max-age=600`.

## Familienabgleich ausschalten (auf dem Server seit 17. Oktober 2026)

Der Standard ist aus. Nur `MINITANDEM_FAMILY_SYNC=1` schaltet den Abgleich ein; jede andere oder fehlende Angabe lässt ihn aus. `features.mjs` wertet die Variable für Build, Server und Entrypoint aus. Compose reicht dieselbe Variable aus `.env` an den Image-Build und an den laufenden Dienst weiter. Nach einer Änderung das Image neu bauen und den Container neu erstellen; nur ein Neustart baut die Oberfläche nicht neu.

Ausgeschaltet zeigt der Datendialog keinen Abgleich und gespeicherte Zugangsdaten lösen keine Anfrage aus. Die Familien-API und die Korrektureinreichung antworten mit 503 und `sync.disabled`, bevor ein Profil gelesen wird. `new-family` bricht ab. Der Entrypoint erzeugt weder eine Demo-Familie noch einen Schlüssel. Bestehende Dateien bleiben unberührt und gesperrt; diese Änderung löscht keine vorhandenen Zustandsarchive.

Ein späteres Einschalten erfordert auch eine passende Datenschutzerklärung und eine bewusste Freigabe. Die vorhandenen technischen Tests schalten den Abgleich ausdrücklich ein, wenn sie Familienprotokolle prüfen. Ein Restore-Drill mit dem Standard erwartet jetzt 503 für die Familien-API; für den historischen Drill mit Demo-Schlüssel muss der Wegwerf-Container ausdrücklich `-e MINITANDEM_FAMILY_SYNC=1` erhalten.
