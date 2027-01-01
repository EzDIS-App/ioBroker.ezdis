# ioBroker.ezdis

Liest die Ladestationen eines [EzDIS- oder EzGYM-Kontos](https://www.ezdis.net/de): Status, Leistung, Energie, Kosten und
den laufenden Ladevorgang. Eine Abfrage liefert alle Ladestationen des Kontos.

Der Adapter liest nur. Er kann keinen Ladevorgang starten oder stoppen, kein Limit ändern und keinen Stecker
entriegeln, und er schickt nichts aus deinem Haus an EzDIS. Er spricht mit der EzDIS-Cloud und nicht mit der
Ladestation, sie muss also schon mit dem Konto verbunden sein. Strompreis und Stromkosten mit Solaranlage gibt es hier
nicht.

## Einrichtung

1. Öffne in der EzDIS-App **Ladestationen > Allgemeine Einstellungen > Home Assistant** und erstelle einen Token. Es
   ist derselbe Nur-Lese-Token, den auch die Home-Assistant-Integration verwendet. Kopiere ihn sofort, er wird nur
   einmal angezeigt.
2. Lege eine Instanz des Adapters an. Gib die Kontoadresse ein (die Adresse, mit der du die App öffnest, zum Beispiel
   `firma.ezdis.net`) und den Token.
3. Speichern. Sobald die Instanz grün ist, stehen die Ladestationen unter `ezdis.0.chargers`.

| Einstellung | Standard | |
| --- | --- | --- |
| Abfrageintervall | 15 s | 15 bis 1800 Sekunden. |
| Seltener abfragen, wenn nichts lädt | an | Der Server schlägt 15 Sekunden vor, solange ein Fahrzeug eingesteckt ist, sonst 120 Sekunden. Es gilt der längere Wert aus Vorschlag und deinem Intervall. Ausgeschaltet gilt immer dein Intervall. |
| API-URL | leer | Für einen anderen Server. Braucht `https://`, außer bei `localhost` und `127.0.0.1`. |

## Datenpunkte

Alles liegt unter `ezdis.0.chargers.<id>`; `<id>` ist die Nummer der Ladestation im Konto. Alle Datenpunkte sind nur
lesbar.

| Datenpunkt | Typ | Einheit | |
| --- | --- | --- | --- |
| `status` | string | | `waiting` (noch nie verbunden), `available`, `preparing`, `charging`, `suspended`, `finishing`, `faulted`, `offline`, `unavailable` |
| `powerKw` | number | kW | Leistung |
| `info.unreach` | boolean | | `true`, solange die Ladestation nicht verbunden ist |
| `info.lastSeen` | string | | Letzter Kontakt, Datum und Uhrzeit |
| `info.location`, `info.vendor`, `info.model`, `info.firmware` | string | | Standort, Hersteller, Modell, Firmware |
| `energy.totalKwh` | number | kWh | Summe aller Ladevorgänge, sinkt nie |
| `energy.meterKwh` | number | kWh | Eigener Zähler der Ladestation. Unbekannt bei mehreren Ladepunkten oder wenn sie ihn nicht meldet |
| `energy.monthKwh`, `energy.lastMonthKwh` | number | kWh | Kalendermonat in der Zeitzone des Kontos, zum Beispiel für die THG-Quote |
| `energy.lastMonth` | string | | Der Monat der `lastMonth`-Werte, zum Beispiel `2026-12` |
| `money.monthCost`, `money.lastMonthCost` | number | Währung | Kosten der kostenpflichtigen Ladevorgänge, die in dem Monat begonnen haben, mit MwSt., bezahlt oder nicht |
| `money.monthCollected`, `money.lastMonthCollected` | number | Währung | Was davon schon bezahlt ist |
| `money.monthCostNet`, `money.monthCollectedNet`, `money.lastMonthCostNet`, `money.lastMonthCollectedNet` | number | Währung | Dasselbe ohne MwSt. |
| `money.monthLeftOut`, `money.lastMonthLeftOut` | string | | Währungen ohne Wechselkurs. Ihre Beträge fehlen in den Werten darüber |

Und für jeden Ladepunkt unter `connectors.<n>`:

| Datenpunkt | Typ | Einheit | |
| --- | --- | --- | --- |
| `status` | string | | `available`, `preparing`, `charging`, `suspended_ev`, `suspended_evse`, `finishing`, `reserved`, `unavailable`, `faulted`, `occupied`, `offline`, `unknown` |
| `plugged` | boolean | | Fahrzeug eingesteckt. Unbekannt, solange die Ladestation offline ist |
| `session.startedAt` | string | | Beginn, Datum und Uhrzeit |
| `session.energyKwh` | number | kWh | Energie des Ladevorgangs |
| `session.powerKw` | number | kW | Ladeleistung |
| `session.cost` | number | Währung | Vorläufig, bis der Ladevorgang endet |
| `session.billable` | boolean | | `false`, wenn die Ladestation kostenlos ist. Die Kosten sind dann nur ein Richtwert |
| `session.soc` | number | % | Akkustand, wenn die Ladestation ihn meldet |
| `session.holder` | string | | Kunde, Mitarbeiter oder Fahrzeugmodell. Nur „Belegt“, wenn der Token ohne „Anzeigen, wer lädt“ erstellt wurde |

Die Einheit eines Betrags ist der Währungscode, zum Beispiel `EUR`. Ein unbekannter Wert ist `null`, nicht 0. Ohne
Ladevorgang sind die Datenpunkte unter `session` `null`.

Kostenlose Ladevorgänge, Ladevorgänge von Mitarbeitern, Roaming und mit Guthaben Bezahltes sind in `money` nicht
enthalten.

Eine Ladestation, die nicht mehr im Konto ist, wird samt Datenpunkten und deren History-Einstellungen entfernt. Lege für
ein anderes Konto eine zweite Instanz an, statt die Adresse zu ändern: Ladestationen werden nur an ihrer Nummer
unterschieden. Nummern, die es im anderen Konto nicht gibt, werden entfernt, und eine Ladestation mit derselben Nummer
übernimmt die alten Datenpunkte. Der Name der Ladestation folgt dem Namen in der App.

## Wenn etwas nicht funktioniert

`ezdis.0.info.connection` ist `false`, und der Grund steht im Protokoll. Die Datenpunkte der Ladestationen behalten
ihre letzten Werte.

- **Der Token ist ungültig, oder sein Benutzer darf die Ladestationen nicht mehr sehen.** Erstelle einen neuen Token
  oder gib das Recht zurück. Der Adapter versucht es alle 15 Minuten wieder, oder in deinem Abfrageintervall, wenn es
  länger ist, und sofort, wenn du die Einstellungen speicherst.
- **Das Konto ist gesperrt.** Der Token bleibt gültig. Der Adapter versucht es genauso oft wieder.
- **Es gibt kein Konto mit dieser Adresse.** Nimm die Adresse, mit der du die App öffnest, nicht `www.ezdis.net`.
- **EzDIS ist nicht erreichbar.** Nach wiederholten Fehlern wartet der Adapter länger, bis zu 5 Minuten, aber nie
  kürzer als das aktuelle Abfrageintervall, auch wenn das mehr als 5 Minuten sind. Nennt der Server eine Wartezeit, gilt
  stattdessen diese: mindestens dein Intervall und höchstens 30 Minuten.

Der Token wird verschlüsselt gespeichert und nie ins Protokoll geschrieben.
