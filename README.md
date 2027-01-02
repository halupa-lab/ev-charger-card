# EV Charger Card

Home Assistant card for an ElectroS WiFi EV charger with a Deye hybrid inverter: charger state, where the car power comes from now (solar / home battery / grid), start / stop (start = one-off charge while the timer waits), charging current, "charge by the charger timer", "hold home battery", and how much the car took (kWh by source, grid cost in UAH, km estimate) per session, day, month or year.

One JavaScript file, no build step, no dependencies.

> Work in progress: the card is being rebuilt step by step from a proof of concept.

## Requirements

- The ElectroS integration fork [electros-ev-local-ha](https://github.com/halupa-lab/electros-ev-local-ha) v1.8.0+ (fixed entity IDs `switch.electros_charging`, `sensor.electros_status`, …).
- The packages [ev-charger-packages](https://github.com/halupa-lab/ev-charger-packages): car power by source, kWh and UAH counters, "hold home battery", "charge by the charger timer" (packages v0.4.7+ for this card version).

## Install (HACS)

1. HACS → ⋮ → Custom repositories → paste this repository URL, category **Dashboard** → Add.
2. Open **EV Charger Card** in HACS → Download.
3. Reload the browser page.

HACS adds the dashboard resource automatically. Updates come as new releases in HACS.

## Add to a dashboard

```yaml
type: custom:ev-charger-card
consumption: 20          # kWh per 100 km, as the car shows it
charge_efficiency: 0.9   # share of the wall energy that reaches the car battery
```

| Key | Default | Meaning |
|---|---|---|
| `view` | `all` | `all`, `charge` (state and controls) or `money` (kWh and UAH) |
| `title` | `Зарядка авто` | Card title; `''` hides it |
| `money_title` | `Скільки взяла машина` | Title of the kWh / UAH part |
| `energy_prefix` | `ev_charger` | Which counters the kWh / UAH part shows: `sensor.<prefix>_energy`, `_solar_energy`, `_battery_energy`, `_grid_night_energy`, `_grid_day_energy`, `_grid_cost`. `ev_deye` = counted by the inverter (packages v0.4.13+) |
| `compare_energy` | `sensor.ev_deye_energy` | Second kWh counter, shown as the row «За Deye» under the total; `''` hides it |
| `compare_cost` | `sensor.ev_deye_grid_cost` | Its cost, in the same row; `''` leaves only the kWh |
| `consumption` | `20` | kWh per 100 km, for the km estimate |
| `charge_efficiency` | `0.9` | Wall → car battery |
| `max_current` | `22` | Current ceiling of the charger line, A |
| `status`, `switch`, `current`, `measured_current`, `set_current`, `voltage` | `sensor.electros_status`, `switch.electros_charging`, `number.electros_charging_current`, `sensor.electros_measured_current`, `sensor.electros_set_current`, `sensor.electros_voltage` | Charger entities |
| `power`, `solar_power`, `battery_power`, `grid_power` | `sensor.ev_charger_power`, `sensor.ev_charger_solar_power`, … | Car power by source (packages) |
| `hold`, `hold_timer`, `night`, `battery_soc` | `input_boolean.ev_battery_hold`, `timer.ev_battery_hold_limit`, `input_boolean.ev_night_mode`, `sensor.deye_inverter_battery` | Packages and Deye |
| `timer`, `clock_offset` | `sensor.electros_timer`, `sensor.electros_clock_offset` | The timer stored in the charger and its clock offset (integration fork) |
| `clock_warn` | `60` | Show the charger clock offset above this many seconds |

## Two cards instead of one

`view: charge` (state and controls) and `view: money` (kWh and UAH) as two cards, e.g. in two sections of a sections dashboard: side by side on a computer, one under the other on a phone.

```yaml
type: sections
max_columns: 2
sections:
  - type: grid
    cards:
      - type: custom:ev-charger-card
        view: charge
  - type: grid
    cards:
      - type: custom:ev-charger-card
        view: money
        consumption: 20
        charge_efficiency: 0.9
```

## The same by the inverter

The packages also count the car energy by the inverter (Deye load on phase L3), independent of the charger. The card shows its kWh and cost as the row «За Deye» under the total. Sessions, days and months from before that counter was installed have no such row. `compare_energy: ''` hides it. For a full second card by the inverter use `energy_prefix: ev_deye`, `money_title` and `power: sensor.ev_deye_power`.

## Graph card

`custom:ev-charger-graph-card` (same file): power and voltage of the charger and of the inverter phase it hangs on, per charging session, built like the graph cards of [gas-boiler-card](https://github.com/halupa-lab/gas-boiler-card).

- Lines: charger power and voltage (solid), Deye L3 load power and voltage (dashed), kW on the left axis, V on the right. Drawn lightly smoothed (about a minute, more on a long session); the values under the cursor and the totals use the raw data.
- ‹ › step through the charging sessions of the last 10 days (the recorder's `purge_keep_days`), not hours or days. A session is a run of the charger switch "on" with 10 minutes shown before and after; a stop shorter than 10 minutes (a restart, a current change) does not split it. The running session follows live. Tap the date to return to the newest one. No session in the history: the last 3 hours.
- «1 год», «3 год», «6 год» under the graph zoom in: around the moment picked on the chart, else the end of the session on screen (the running one live); ‹ › then step by that many hours, a tap on the date returns to live. «Сеанс» goes back to the whole session.
- Red strip along the top: the charger did not answer (its status sensor was unavailable). Orange dashed mark: the charger restarted (`sensor.electros_last_restart`, fork v1.9.0+).
- Under the chart, four tiles: «Тривалість» (in an hour range «Заряджала», the charging time inside it), «Енергія» (≈ kWh from the charger power), «Обриви зв’язку» (how often and how long the charger did not answer, or «Немає»), «Перезапуски». Above the chart «Зв’язок» says «Є» or «Немає» at the cursor.
- Move the mouse or a finger over the chart for the values at that moment; tap a name to hide or show that line or strip. ⛶ opens the graph large over the dashboard (✕, Esc or a tap outside closes it).

```yaml
type: custom:ev-charger-graph-card
```

Keys (all optional, the defaults are shown): `title` («Графік зарядки»), `switch` (`switch.electros_charging`), `status` (`sensor.electros_status`), `last_restart` (`sensor.electros_last_restart`), `charger_power` (`sensor.electros_power`), `charger_voltage` (`sensor.electros_voltage`), `phase_power` (`sensor.deye_inverter_load_l3_power`), `phase_voltage` (`sensor.deye_inverter_load_l3_voltage`). Set a line key to `''` to leave it out.

## Log card

`custom:ev-charger-log-card` (same file), like the log card of gas-boiler-card: newest first, with day headers; the list fills the card and scrolls.

- Modes: the charger status («Заряджає», «Зарядку заблоковано», …) with start time and duration; «Немає зв’язку із зарядкою» when it did not answer for a minute or more. Shorter drops (missed polls) are counted on the mode they broke: «Заряджає · 25 обривів».
- The charger's own events («Таймер. Дозвіл заряджання», errors), restarts, and the commands HA sent (✓ delivered, ✕ «не дійшла»).
- Buttons: «Усе», «Режими», «Події», «Команди», «Помилки» (restarts, drops of a minute or more, error statuses and events, failed commands). «Усе» leaves out the events that repeat a status or the restart line; «Події» shows them all.
- Modes, events and commands reach back `hours` (48), errors `days` (10). Tap a line for that sensor's dialog.

```yaml
type: custom:ev-charger-log-card
```

Keys (all optional): `title` («Журнал зарядки»), `status`, `last_event` (`sensor.electros_last_event`), `last_restart`, `last_command` (`sensor.electros_last_command`), `hours`, `days`, `max_items` (60), `filter` (`all`, `modes`, `events`, `commands` or `errors`).

Both cards only read the recorder history (`history/history_during_period`, the call the history panel uses); they never send anything to the charger.

## License

MIT
