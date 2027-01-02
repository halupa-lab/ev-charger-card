# Changelog

## v0.4.5

- The height of the card no longer depends on the charger's state: «Звідки енергія зараз» stays in place when nothing charges (zeros, dimmed), and the texts that change with the state keep room for their longest version. The warning about the home battery now takes the place of the hint under the button. Some of these texts are shorter.
- `view: charge` and `view: money` have the same height next to each other on a wide screen.
- The row «За Deye» shows «—» for ranges without data instead of disappearing.

## v0.4.4

- Graph card: clearer names «Потужність зарядки» and «Потужність L3» (were «Зарядка» and «Фаза L3»), and the legend is ordered by device: power and voltage of the charger in the first row, of phase L3 in the second. On a narrow card the names take two lines instead of being cut.

## v0.4.3

- kWh / UAH part: a row «За Deye» under the total, the same energy and its cost counted by the inverter (`sensor.ev_deye_energy`, `sensor.ev_deye_grid_cost`, packages v0.4.13+), so a second card is not needed. Shown only for ranges where that counter has data. New options `compare_energy` (`''` hides the row) and `compare_cost` (`''` leaves only the kWh).

## v0.4.2

- New options for the kWh / UAH part: `energy_prefix` (which counters it shows, default `ev_charger`) and `money_title`. With `energy_prefix: ev_deye` a second card shows the same numbers counted by the inverter (packages v0.4.13+), to compare it with the charger. Without the options nothing changes.

## v0.4.1

- Graph card: buttons «1 год», «3 год», «6 год», «Сеанс» under the graph. An hour range zooms in around the moment picked on the chart (or the end of the session on screen; the running one live), ‹ › then step by that many hours; «Сеанс» goes back to the whole session. In an hour range the first tile is «Заряджала» (charging time inside the window).
- Graph card: clear words instead of «ні» / «так»: the strip key reads «Зв’язок: Є / Немає», the tile «Обриви зв’язку: Немає» or the count and total time.
- Graph card: the session summary under the chart is four tiles (Тривалість, Енергія, Без зв’язку, Перезапуски), two per row on a phone, instead of one line of text that broke mid-phrase.
- Log card: on a narrow card the filter buttons get smaller text instead of cut words («Кома…»), and long lines wrap instead of ending with «…».

## v0.4.0

- New `ev-charger-graph-card` in the same file: charger power and voltage with the Deye L3 power and voltage, per charging session (‹ › step through the sessions of the last 10 days), a red strip where the charger did not answer and orange marks for its restarts, values under the cursor, tap a name to hide a line, ⛶ large view; session summary with duration, ≈ kWh, drops and restarts.
- New `ev-charger-log-card` in the same file: charger modes with durations (short drops counted per mode), the charger's own events, restarts and the commands HA sent, newest first; filters «Усе», «Режими», «Події», «Команди», «Помилки»; errors in red.

## v0.3.2

- Session times are rounded to the nearest minute, not cut: the charger clock runs a few seconds fast, so its 07:00 timer stop (06:59:54 by HA time) showed as "06:59".

## v0.3.1

- Session start and end are the real times from the charger switch history, not the 5-minute statistics grid: a timer stop at 06:59:55 showed as "07:05". The kWh and UAH still come from the statistics over the 5-minute range. Without the history (older than 10 days, or the request fails) the card shows the grid times as before.
- Current hint: the card current "застосується, щойно почнеться зарядка" (packages send it when charging starts), not "коли зарядку запустить HA".

## v0.3.0

- "Почати зарядку" is the charger's own start, also while the timer waits: a one-off charge now, and the timer stays stored in the charger (it reads as off meanwhile). Before, the button turned "charge only at night" off. Needs packages v0.4.7+, which leave a one-off charge alone and put the timer back once it is over.
- "Заряджати лише вночі" is now "Заряджати за таймером". The state line shows "разова зарядка" or "за таймером до 07:00" while charging and "Чекає таймера" before the timer start; hints explain that a stop inside the timer window lasts only a moment (the charger resumes by the timer).
- No "Зарядити зараз": removed the `charge_now` and `charge_now_flag` options (`script.ev_charge_now` goes away in packages v0.4.8).

## v0.2.1

- Fix: pressing "+" and then "−" (back to the same current) within a moment sent an empty value, and HA showed "expected float at 'value'". Now nothing is sent when the current did not change.

## v0.2.0

Needs ev-charger-packages v0.4.0 (`script.ev_charge_now`).

- The main button follows the charger: "Зупинити зарядку" while charging, "Зарядити зараз" when a car is plugged in but not charging (calls `script.ev_charge_now`: a one-off charge past the night timer), "Підключіть машину" (disabled) without a car, "Запускаю…" while the script runs. The old "Почати зарядку" sent a start that the charger timer ignores.
- New state "Машина не підключена". The "charge only at night" line shows the timer that is really in the charger, a one-off charge, and the charger clock offset when it is over 60 s.
- Switching day / month / year / session keeps the previous numbers (dimmed) until the new ones arrive, and the note line is always reserved: the card no longer jumps.
- Off toggles are visible in the light theme. The offline hint no longer names the Wi-Fi network.

## v0.1.0

- The POC card (`reference/www/ev-charger-card.js` 0.3.0) moved to this repository and installed through HACS. Same behaviour as the POC.
- Element `custom:ev-charger-card`, the same as the POC card it replaces (remove the POC file `/local/ev-charger-card.js` and its dashboard resource first).
- The date switcher under "Скільки взяла машина" is two rows: the range on its own line, so the session end time fits on a phone.
- Default entity IDs are the fixed English IDs of the ElectroS integration fork v1.8.0 (`switch.electros_charging`, `sensor.electros_status`, …); no entity keys needed in the card YAML.
