![Logo](admin/ezdis.png)

# ioBroker.ezdis

Reads the EV chargers of an [EzDIS or EzGYM](https://www.ezdis.net/en/free-ocpp-server) account: status, power, energy,
cost and the charge in progress. One request brings every charger of the account.

Deutsche Anleitung: [docs/de/README.md](docs/de/README.md)

The adapter only reads. It cannot start or stop a charge, change a limit or unlock a connector, and it does not send
anything from your house to EzDIS. It talks to the EzDIS cloud, not to the charger, so the charger has to be connected
to the account already. The electricity price and the energy cost with solar panels are not available here.

## Setup

1. In the EzDIS app open **EV Chargers > General settings > Home Assistant** and create a token. It is the same
   read-only token the Home Assistant integration uses. Copy it, it is shown only once.
2. Create an instance of the adapter. Enter the account address (the one you open the app with, for example
   `company.ezdis.net`) and the token.
3. Save. When the instance turns green, the chargers are under `ezdis.0.chargers`.

| Setting | Default | |
| --- | --- | --- |
| Polling interval | 15 s | From 15 to 1800 seconds. |
| Ask less often when nothing is charging | on | The server suggests 15 seconds while a vehicle is plugged in and 120 seconds otherwise. The longer of that and your interval is used. When it is off, your interval is used all the time. |
| API URL | empty | For another server. Needs `https://`, except for `localhost` and `127.0.0.1`. |

## States

Everything is below `ezdis.0.chargers.<id>`, where `<id>` is the number of the charger in the account. All states are
read-only.

| State | Type | Unit | |
| --- | --- | --- | --- |
| `status` | string | | `waiting` (never connected), `available`, `preparing`, `charging`, `suspended`, `finishing`, `faulted`, `offline`, `unavailable` |
| `powerKw` | number | kW | |
| `info.unreach` | boolean | | `true` while the charger is not connected |
| `info.lastSeen` | string | | Date and time |
| `info.location`, `info.vendor`, `info.model`, `info.firmware` | string | | |
| `energy.totalKwh` | number | kWh | Sum of all charges, never goes down |
| `energy.meterKwh` | number | kWh | The charger's own meter. Unknown with several connectors or if the charger does not report it |
| `energy.monthKwh`, `energy.lastMonthKwh` | number | kWh | Calendar month in the time zone of the account |
| `energy.lastMonth` | string | | The month of the `lastMonth` values, for example `2026-12` |
| `money.monthCost`, `money.lastMonthCost` | number | currency | Cost of the billable charges that started in the month, with VAT, paid or not |
| `money.monthCollected`, `money.lastMonthCollected` | number | currency | What was already paid for those charges |
| `money.monthCostNet`, `money.monthCollectedNet`, `money.lastMonthCostNet`, `money.lastMonthCollectedNet` | number | currency | The same without VAT |
| `money.monthLeftOut`, `money.lastMonthLeftOut` | string | | Currencies without an exchange rate. Their amounts are missing in the values above |

And for each connector, below `connectors.<n>`:

| State | Type | Unit | |
| --- | --- | --- | --- |
| `status` | string | | `available`, `preparing`, `charging`, `suspended_ev`, `suspended_evse`, `finishing`, `reserved`, `unavailable`, `faulted`, `occupied`, `offline`, `unknown` |
| `plugged` | boolean | | Unknown while the charger is offline |
| `session.startedAt` | string | | Date and time |
| `session.energyKwh` | number | kWh | |
| `session.powerKw` | number | kW | |
| `session.cost` | number | currency | Provisional until the charge ends |
| `session.billable` | boolean | | `false` if the charger is free. The cost is then only a reference |
| `session.soc` | number | % | Battery level, if the charger reports it |
| `session.holder` | string | | Customer, employee or vehicle model. Only "Occupied" if the token was created without "Show who is charging" |

The unit of an amount is its currency code, for example `EUR`. A value that is not known is `null`, not 0. The `session`
states are `null` when there is no charge.

Free charges, charges of employees, roaming and what was paid with prepaid balance are not in the `money` states.

A charger that is no longer in the account is removed with its states and their history settings. Create a second
instance for another account instead of changing the address: chargers are told apart only by their number, so the ones
with a number that the other account does not have are removed, and one with the same number takes over the old states.
The name of the charger follows the name in the app.

## When something does not work

`ezdis.0.info.connection` is `false` and the log has the reason. The charger states keep their last values.

- **The token is not valid, or its user can no longer view the chargers.** Create a new token, or give the permission
  back. The adapter tries again every 15 minutes, or at your polling interval if that is longer, and at once after you
  save the settings.
- **The account is suspended.** The token stays valid. The adapter tries again just as often.
- **There is no account with this address.** Use the address you open the app with, not `www.ezdis.net`.
- **EzDIS cannot be reached.** After repeated failures the adapter waits longer, up to 5 minutes, but never less than the
  current polling interval, even if that is more than 5 minutes. If the server says how long to wait, that applies
  instead: at least your interval and at most 30 minutes.

The token is stored encrypted and is never written to the log.

## Changelog

<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->

### 0.0.2 (2027-01-01)

- (EzDIS) the npm package is published from GitHub Actions with provenance, no changes in the adapter

### 0.0.1 (2027-01-01)

- (EzDIS) initial release

## License

MIT License

Copyright (c) 2027 EzDIS <soporte@ezdis.net>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
