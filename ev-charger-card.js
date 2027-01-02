/**
 * ev-charger-card — ElectroS EV charger card for Home Assistant, in the style of deye-flow-card.
 * Rebuilt step by step from the POC card 0.3.0. Installed through HACS.
 *
 * view: all (default) | charge | money
 *   charge — charger state, where the car power comes from now, start / stop, charge current, "hold home battery"
 *   money  — kWh by source (solar / home battery / grid night / grid day) and UAH for grid,
 *            for one charging session, a day, a month or a year (switcher at the bottom, like deye-flow-card)
 *
 * Same file: ev-charger-graph-card (power and voltage per charging session) and ev-charger-log-card
 * (modes, charger events, restarts, HA commands), both read-only.
 *
 * Needs the HA packages from halupa-lab/ev-charger-packages and the ElectroS integration fork
 * halupa-lab/electros-ev-local-ha (v1.8.0+: fixed entity IDs switch.electros_charging, sensor.electros_status, ...).
 * The defaults below are those IDs, so the card YAML can be just: type: custom:ev-charger-card
 */
const CARD_VERSION = '0.4.5';
// Same element as the POC card, which this file replaces: the POC file /local/ev-charger-card.js and its
// dashboard resource must be removed, or whichever file loads first wins.
const ELEMENT = 'ev-charger-card';

const COLORS = {
  solar: '#34c46a',
  battery: '#4aa8ff',
  night: '#8f6bff',
  day: '#ff7a59',
  car: '#f5b400',
  warn: '#ff5252',
  idle: 'var(--secondary-text-color)',
};

const DEFAULTS = {
  title: 'Зарядка авто',
  money_title: 'Скільки взяла машина',
  energy_prefix: 'ev_charger', // kWh / UAH counters: sensor.<prefix>_energy, ... ('ev_deye' = counted by the inverter)
  compare_energy: 'sensor.ev_deye_energy', // the same kWh counted by the inverter, one row under the total; '' = no row
  compare_cost: 'sensor.ev_deye_grid_cost', // its UAH, in the same row; '' = kWh only
  status: 'sensor.electros_status',
  switch: 'switch.electros_charging',
  current: 'number.electros_charging_current',
  measured_current: 'sensor.electros_measured_current',
  set_current: 'sensor.electros_set_current', // the value really stored in the charger
  voltage: 'sensor.electros_voltage',
  power: 'sensor.ev_charger_power',
  solar_power: 'sensor.ev_charger_solar_power',
  battery_power: 'sensor.ev_charger_battery_power',
  grid_power: 'sensor.ev_charger_grid_power',
  hold: 'input_boolean.ev_battery_hold',
  hold_timer: 'timer.ev_battery_hold_limit',
  night: 'input_boolean.ev_night_mode',
  battery_soc: 'sensor.deye_inverter_battery',
  timer: 'sensor.electros_timer',              // the timer stored in the charger (integration fork 1.6+)
  clock_offset: 'sensor.electros_clock_offset', // charger clock minus HA time, s
  clock_warn: 60,       // s, show the charger clock offset above this
  min_current: 6,       // A, charger minimum
  max_current: 22,      // A, ceiling for the 5x2.5 line with C25 breaker (see working doc)
  current_step: 2,      // A, the charger accepts steps of 2 A
  charging_power: 50,   // W, above this the car counts as charging
  consumption: 20,      // kWh per 100 km, as the car shows it (energy from the car battery)
  charge_efficiency: 0.9, // share of energy from the wall that reaches the car battery (losses ~10 %)
  battery_warn: 150,    // W, car power from the home battery above this = warning
};

// Total energy counters (integrals) from ev_accounting.yaml, sensor.<energy_prefix>_<base>; the card reads their change over a range from HA statistics.
const ENERGY = [
  { key: 'solar', base: 'solar_energy', label: 'Сонце', color: COLORS.solar },
  { key: 'battery', base: 'battery_energy', label: 'Батарея будинку', color: COLORS.battery },
  { key: 'night', base: 'grid_night_energy', label: 'Мережа, ніч', color: COLORS.night },
  { key: 'day', base: 'grid_day_energy', label: 'Мережа, день', color: COLORS.day },
];
const ENERGY_TOTAL = 'energy';
const COST_TOTAL = 'grid_cost';
const PERIODS = { session: 'Сеанс', day: 'День', month: 'Міс.', year: 'Рік' };
const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
// Charging sessions are found in the 5-minute statistics of the energy counter.
// HA keeps 5-minute statistics for 10 days by default, so older sessions are not listed (use День / Міс. / Рік).
const SESSION_LOOKBACK_DAYS = 10;
const SESSION_GAP_MIN = 60;   // a pause shorter than this does not split a session (for example, the car pauses)
const SESSION_MIN_KWH = 0.01; // per 5 minutes; less is noise, not charging
const NIGHT_START = 23;       // night tariff 23:00-07:00 (same as ev_accounting.yaml and ev_night.yaml)
const NIGHT_END = 7;
const isNightHour = (d = new Date()) => d.getHours() >= NIGHT_START || d.getHours() < NIGHT_END;
const fmtHM = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const fmtDM = (d) => `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}`;
const fmtDur = (ms) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} год ${pad2(m % 60)} хв` : `${m} хв`;
};

const pad2 = (n) => String(n).padStart(2, '0');
const fmtW = (w) => (w == null ? '—' : Math.abs(w) >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`);
const fmtKwh = (v) => (v == null ? '—' : `${v.toFixed(2)} kWh`);
const fmtUah = (v) => (v == null ? '—' : `${v.toFixed(2)} грн`);
const pct = (part, sum) => (sum > 0 ? Math.round((part / sum) * 100) : 0);

// Texts that change with the charger's state. Each of them sits in a "slot" that is always as high as its longest
// text at the current card width (see _slot), so the state never changes the height of the card.
const SLOTS = {
  mainhint: [
    'Зупиниться сама о 07:00. У години таймера «Зупинити» зупиняє лише на мить — щоб не заряджати, витягніть пістолет.',
    'Машина бере енергію з батареї будинку, хоча утримання ввімкнене. Перевірте сповіщення HA: межі SOC могли не записатися.',
  ],
  ckw: ['≈ 4.6 kW, межа 22 A; у зарядці поки 20 A'],
  nsub: ['увімкнено: таймер у зарядці 23:00–07:00; годинник +999 с', 'увімкнено; повернеться після разової зарядки; годинник +999 с'],
  hsub: ['вимкнено: батарея будинку може віддавати енергію машині', 'увімкнено, батарея 100 %, автовимкнення о 07:00'],
};

const STYLES = `
  ha-card { padding: 16px; container-type: inline-size; }
  /* view: charge and view: money side by side: the same height on a wide card, the spare room spread between the
     blocks. Under ~430 px (a phone) they stand one under the other, so each keeps its own height. */
  @container (min-width: 400px) {
    .body.charge, .body.money-only { min-height: 540px; display: flex; flex-direction: column; justify-content: space-between; }
    .body.money-only .mbody { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: space-evenly; }
  }
  .slot { display: grid; }
  .slot > * { grid-area: 1 / 1; min-width: 0; }
  .slot > i { visibility: hidden; font-style: normal; pointer-events: none; }
  .title { font-size: 1.15rem; font-weight: 600; margin-bottom: 12px; color: var(--primary-text-color); }
  .sep { border-top: 1px solid var(--divider-color, #ddd); margin: 16px -16px; }

  /* ---- state ---- */
  .status { display: flex; align-items: center; gap: 14px; min-height: 60px; margin-bottom: 14px; cursor: pointer; outline: none; }
  /* On a phone the line under the state may wrap when the power stands next to it. */
  @container (max-width: 399.9px) { .status { min-height: 64px; } }
  @container (max-width: 324px) { .status { min-height: 82px; } }
  .status:focus-visible { box-shadow: 0 0 0 2px var(--primary-color); border-radius: 12px; }
  .sicon { flex: none; width: 52px; height: 52px; border-radius: 14px; display: flex; align-items: center; justify-content: center; border: 2px solid var(--c); color: var(--c); }
  .sicon ha-icon { --mdc-icon-size: 30px; }
  .stext { flex: 1 1 auto; min-width: 0; }
  .shead { font-size: 1.15rem; font-weight: 700; color: var(--c); }
  .ssub { font-size: 0.9rem; color: var(--secondary-text-color); margin-top: 2px; }
  .spower { flex: none; font-size: 1.6rem; font-weight: 700; color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .spower:empty { display: none; }

  /* ---- where the power comes from ---- */
  .src { margin-bottom: 14px; }
  /* Not charging: the block stays (zeros, dimmed), so the card keeps its height. */
  .src { transition: opacity 0.2s; }
  .src.idle { opacity: 0.45; }
  .ehead { display: flex; justify-content: space-between; color: var(--secondary-text-color); margin-bottom: 6px; font-size: 0.9rem; }
  .ehead.cmp { font-size: 0.85rem; }
  .ehead.cmp[hidden] { display: none; }
  .ehead b { color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .bar { display: flex; gap: 3px; height: 12px; border-radius: 6px; overflow: hidden; background: var(--divider-color, #eee); }
  .bar span { min-width: 4px; transition: flex-grow 0.6s ease; }
  .legend { display: grid; grid-template-columns: 1fr auto auto; gap: 4px 12px; margin-top: 8px; font-size: 0.85rem; color: var(--secondary-text-color); }
  .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .legend b { color: var(--primary-text-color); font-variant-numeric: tabular-nums; text-align: right; }
  .legend em { font-style: normal; text-align: right; min-width: 3em; font-variant-numeric: tabular-nums; }
  .legend .hot, .legend .hot b { color: ${COLORS.warn}; }
  .hint .hot { color: ${COLORS.warn}; }

  /* ---- controls ---- */
  .main { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px; border-radius: 12px; border: 2px solid transparent; font: inherit; font-size: 1rem; font-weight: 600; cursor: pointer; color: var(--text-primary-color, #fff); background: var(--primary-color); }
  .main.stop { background: none; color: var(--primary-text-color); border-color: var(--divider-color, #ddd); }
  .main:disabled { opacity: 0.45; cursor: default; }
  .main:focus-visible, .stepper button:focus-visible, .tog:focus-visible, .seg button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
  .main ha-icon { --mdc-icon-size: 22px; }
  .hint { font-size: 0.85rem; color: var(--secondary-text-color); margin: 6px 2px 12px; }
  .crow { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--divider-color, #ddd); }
  .clabel { color: var(--primary-text-color); min-width: 0; }
  .clabel small { display: block; font-size: 0.8rem; color: var(--secondary-text-color); margin-top: 2px; }
  .stepper { display: flex; align-items: center; gap: 6px; flex: none; }
  .stepper button { width: 36px; height: 36px; border-radius: 10px; border: 1px solid var(--divider-color, #ddd); background: none; color: var(--primary-color); font: inherit; font-size: 1.3rem; line-height: 1; cursor: pointer; }
  .stepper button:disabled { opacity: 0.3; cursor: default; }
  .stepper b { min-width: 3.2em; text-align: center; font-size: 1.1rem; color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .stepper b.pending { color: var(--primary-color); }
  /* Off track: mid grey at half opacity, visible on light and dark cards (the divider colour was too faint). */
  .tog { flex: none; position: relative; width: 46px; height: 26px; border-radius: 13px; border: none; cursor: pointer; background: rgba(127, 127, 127, 0.5); transition: background 0.2s; }
  .tog::after { content: ''; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: left 0.2s; }
  .tog[aria-checked='true'] { background: ${COLORS.battery}; }
  .tog[aria-checked='true']::after { left: 23px; }
  .tog:disabled { opacity: 0.4; cursor: default; }

  /* ---- money ---- */
  .mhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
  .mhead .title { margin: 0; }
  .seg { display: flex; gap: 3px; flex: none; }
  .navbar .seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .navbar .seg button { padding: 5px 0; font-size: 0.8rem; }
  .seg button { background: none; border: 1px solid var(--divider-color, #ddd); color: var(--secondary-text-color); font: inherit; font-size: 0.75rem; border-radius: 7px; padding: 3px 7px; cursor: pointer; white-space: nowrap; }
  .seg button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  .money { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
  .mtile { border-radius: 12px; padding: 12px; border: 1px solid var(--divider-color, #ddd); min-width: 0; }
  .mtile .mlabel { display: flex; align-items: center; gap: 6px; font-size: 0.85rem; color: var(--secondary-text-color); }
  .mtile .mlabel ha-icon { --mdc-icon-size: 18px; color: var(--c); }
  .mtile .mbig { font-size: 1.6rem; font-weight: 700; color: var(--primary-text-color); margin: 6px 0 2px; font-variant-numeric: tabular-nums; }
  .mtile .msub { font-size: 0.85rem; color: var(--secondary-text-color); }
  .mtile .msub b { color: var(--c); }
  .note { font-size: 0.85rem; color: var(--secondary-text-color); margin-top: 10px; }
  /* The note line is always there (empty for day / month / year), so switching ranges does not move the card. */
  .note { min-height: 1.3em; }
  .tog.night[aria-checked='true'] { background: ${COLORS.night}; }
  .crow[hidden] { display: none; }
  .mbody { transition: opacity 0.2s; }
  .mbody.dim { opacity: 0.45; }
  /* Two rows: the range gets the full width (a session "13.11 23:00 → 14.11 06:09" must fit on a phone), the period buttons below. */
  .navbar { display: flex; flex-direction: column; align-items: stretch; gap: 8px; margin-top: 12px; padding-top: 8px; border-top: 1px solid var(--divider-color, #ddd); }
  .nav { display: flex; align-items: center; gap: 0; min-width: 0; flex: 1 1 auto; }
  .nav button { background: none; border: none; color: var(--primary-text-color); font: inherit; cursor: pointer; border-radius: 8px; padding: 4px 2px; display: flex; align-items: center; gap: 4px; flex: none; }
  .nav button:hover { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .nav button:disabled { opacity: 0.3; cursor: default; background: none; }
  .nav button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
  .nav .navdate { flex: 1 1 auto; min-width: 0; justify-content: center; font-weight: 600; font-size: 0.9rem; white-space: nowrap; overflow: hidden; }
  .nav .navdate span { overflow: hidden; text-overflow: ellipsis; }
  .nav ha-icon { --mdc-icon-size: 20px; flex: none; }
  .nav .navdate ha-icon { --mdc-icon-size: 17px; }
  @media (prefers-reduced-motion: reduce) { .bar span, .tog, .tog::after { transition: none; } }
`;

class EvChargerCard extends HTMLElement {
  constructor() {
    super();
    this._period = 'session';
    this._offset = 0;            // 0 = newest session / current day; -1 = previous ...
    this._sessions = null;       // [{ start, end, ongoing }], newest first
    this._vals = null;           // kWh / UAH for the shown range
    this._loading = false;
    this._token = 0;             // ignores answers of old requests
    this._statsTimer = null;
    this._wasCharging = null;
    this._pendingCurrent = null; // A, value shown before the charger confirms it
    this._sendTimer = null;
    this._busyUntil = 0;         // ms; main button is locked a short time after a click
    this._tick = null;           // refreshes "auto off at" text
  }

  connectedCallback() {
    if (!this._tick) this._tick = setInterval(() => this._built && this._update(), 30000);
    // New statistics appear every 5 minutes.
    if (!this._statsTimer) this._statsTimer = setInterval(() => this._refreshStats(), 5 * 60 * 1000);
    if (this._hass && this._config) this._refreshStats();
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    clearInterval(this._statsTimer);
    this._tick = null;
    this._statsTimer = null;
  }

  setConfig(config) {
    const view = config.view || 'all';
    if (!['all', 'charge', 'money'].includes(view)) throw new Error(`${ELEMENT}: unknown view "${view}". Use all, charge or money.`);
    this._config = { ...DEFAULTS, ...config, view };
    this._built = false;
    if (this._hass) {
      this._build();
      this._update();
    }
  }

  set hass(hass) {
    // HA calls this on EVERY state change in the house, so updates only touch what changed.
    this._hass = hass;
    if (!this._config) return;
    const first = !this._built;
    if (first) this._build();
    this._update();
    if (first) this._refreshStats();
  }

  getCardSize() {
    return this._config && this._config.view === 'money' ? 5 : this._config && this._config.view === 'charge' ? 6 : 10;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  static getStubConfig() {
    return {};
  }

  // ---------- state helpers ----------

  _st(id) {
    return id && this._hass ? this._hass.states[id] : undefined;
  }

  _num(id) {
    const st = this._st(id);
    if (!st) return null;
    const v = parseFloat(st.state);
    return Number.isFinite(v) ? v : null;
  }

  _watts(id) {
    const v = this._num(id);
    if (v == null) return null;
    return this._st(id).attributes.unit_of_measurement === 'kW' ? v * 1000 : v;
  }

  _call(domain, service, entityId, data = {}) {
    return this._hass.callService(domain, service, { entity_id: entityId, ...data });
  }

  // ---------- DOM helpers ----------

  _el(id) {
    return this.shadowRoot.getElementById(id);
  }

  _setText(id, text) {
    const el = this._el(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  _setAttr(id, name, value) {
    const el = this._el(id);
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  _setStyle(id, prop, value) {
    const el = this._el(id);
    if (el && el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
  }

  // One segment of a stacked bar. flex-grow gets a share of 100 (a sum below 1 would not fill the bar);
  // an empty segment is hidden, so no gap is left for it.
  _setSegment(id, part, sum) {
    const share = sum > 0 ? (part / sum) * 100 : 0;
    this._setStyle(id, 'flex-grow', share.toFixed(2));
    this._setStyle(id, 'display', share > 0 ? 'block' : 'none');
  }

  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  // ---------- build ----------

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    const c = this._config;
    const charge = c.view !== 'money';
    const money = c.view !== 'charge';
    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <ha-card><div class="body ${charge && money ? '' : charge ? 'charge' : 'money-only'}">
        ${charge ? this._chargeHtml() : ''}
        ${charge && money ? '<div class="sep"></div>' : ''}
        ${money ? this._moneyHtml() : ''}
      </div></ha-card>`;
    if (charge) this._bindCharge();
    if (money) this._bindMoney();
    this._built = true;
  }

  // A text with room for the longest text it can show: invisible copies of those share its grid cell.
  _slot(id) {
    return `<span class="slot"><span id="${id}"></span>${SLOTS[id].map((t) => `<i aria-hidden="true">${t}</i>`).join('')}</span>`;
  }

  _chargeHtml() {
    const c = this._config;
    const legend = [
      ['solar', 'Сонце', COLORS.solar],
      ['battery', 'Батарея будинку', COLORS.battery],
      ['grid', 'Мережа', COLORS.night],
    ];
    return `
      ${c.title ? `<div class="title">${c.title}</div>` : ''}
      <div class="status" id="st" tabindex="0" role="button" data-entity="${c.status}">
        <div class="sicon"><ha-icon id="sticon" icon="mdi:ev-station"></ha-icon></div>
        <div class="stext"><div class="shead" id="sthead"></div><div class="ssub" id="stsub"></div></div>
        <div class="spower" id="stpower"></div>
      </div>
      <div class="src idle" id="src">
        <div class="ehead"><span>Звідки енергія зараз</span></div>
        <div class="bar">${legend.map(([k, , col]) => `<span id="sb-${k}" style="background:${col};flex-grow:0;display:none"></span>`).join('')}</div>
        <div class="legend">${legend
          .map(([k, label, col]) => `<span id="sl-${k}"><i style="background:${col}"></i>${label}</span><b id="sv-${k}"></b><em id="sp-${k}"></em>`)
          .join('')}</div>
      </div>
      <button class="main" id="mainbtn"><ha-icon id="mainicon" icon="mdi:play"></ha-icon><span id="maintext"></span></button>
      <div class="hint">${this._slot('mainhint')}</div>
      <div class="crow">
        <div class="clabel">Струм зарядки<small>${this._slot('ckw')}</small></div>
        <div class="stepper">
          <button id="cminus" aria-label="Зменшити струм">−</button>
          <b id="cval">—</b>
          <button id="cplus" aria-label="Збільшити струм">+</button>
        </div>
      </div>
      <div class="crow" id="nrow" hidden>
        <div class="clabel">Заряджати за таймером<small>${this._slot('nsub')}</small></div>
        <button class="tog night" id="ntog" role="switch" aria-checked="false" aria-label="Заряджати за таймером"></button>
      </div>
      <div class="crow">
        <div class="clabel">Тримати батарею будинку<small>${this._slot('hsub')}</small></div>
        <button class="tog" id="htog" role="switch" aria-checked="false" aria-label="Тримати батарею будинку"></button>
      </div>`;
  }

  _moneyHtml() {
    return `
      <div class="title" id="mtitle"></div>
      <div class="mbody" id="mbody">
        <div class="money">
          <div class="mtile" style="--c:${COLORS.day}">
            <div class="mlabel"><ha-icon icon="mdi:cash"></ha-icon>Вартість</div>
            <div class="mbig" id="mcost">—</div>
            <div class="msub" id="mcostsub"></div>
          </div>
          <div class="mtile" style="--c:${COLORS.solar}">
            <div class="mlabel"><ha-icon icon="mdi:solar-power-variant"></ha-icon>Від сонця</div>
            <div class="mbig" id="msolar">—</div>
            <div class="msub" id="msolarsub"></div>
          </div>
        </div>
        <div><div class="ehead"><span>Усього в машину</span><b id="mtotal">—</b></div>
        <div class="ehead cmp" id="mcmp"${this._config.compare_energy && this._config.compare_energy !== this._counter(ENERGY_TOTAL) ? '' : ' hidden'}><span>За Deye</span><b id="mcmpval"></b></div>
        <div class="bar">${ENERGY.map((e) => `<span id="mb-${e.key}" style="background:${e.color};flex-grow:0;display:none"></span>`).join('')}</div>
        <div class="legend">${ENERGY.map(
          (e) => `<span id="ml-${e.key}"><i style="background:${e.color}"></i>${e.label}</span><b id="mv-${e.key}"></b><em id="mp-${e.key}"></em>`,
        ).join('')}</div></div>
        <div class="note" id="mnote"></div>
      </div>
      <div class="navbar">
        <div class="nav">
          <button id="nav-prev" aria-label="Назад"><ha-icon icon="mdi:chevron-left"></ha-icon></button>
          <button class="navdate" id="nav-date" title="Повернутися до останнього"><ha-icon id="nav-icon" icon="mdi:ev-plug-type1"></ha-icon><span id="nav-label"></span></button>
          <button id="nav-next" aria-label="Вперед"><ha-icon icon="mdi:chevron-right"></ha-icon></button>
        </div>
        <div class="seg">${Object.entries(PERIODS).map(([p, n]) => `<button data-p="${p}">${n}</button>`).join('')}</div>
      </div>`;
  }

  _bindCharge() {
    const c = this._config;
    const st = this._el('st');
    st.addEventListener('click', () => this._moreInfo(c.status));
    st.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && this._moreInfo(c.status));
    this._el('mainbtn').addEventListener('click', () => this._onMain());
    this._el('cminus').addEventListener('click', () => this._stepCurrent(-1));
    this._el('cplus').addEventListener('click', () => this._stepCurrent(1));
    this._el('htog').addEventListener('click', () => this._call('input_boolean', 'toggle', c.hold));
    this._el('ntog').addEventListener('click', () => this._call('input_boolean', 'toggle', c.night));
  }

  _bindMoney() {
    this._el('mtitle').textContent = this._config.money_title || ''; // user YAML: textContent, not innerHTML
    this._el('nav-prev').addEventListener('click', () => this._setRange(this._period, this._offset - 1));
    this._el('nav-next').addEventListener('click', () => this._setRange(this._period, Math.min(0, this._offset + 1)));
    this._el('nav-date').addEventListener('click', () => this._setRange(this._period, 0));
    this.shadowRoot.querySelectorAll('.seg [data-p]').forEach((b) => b.addEventListener('click', () => this._setRange(b.dataset.p, 0)));
  }

  // ---------- money: ranges and statistics ----------
  // All numbers come from HA statistics of the total counters (change over the range), so a session
  // that runs 23:00 -> 07:00 is counted as one piece, across midnight.

  _setRange(period, offset) {
    if (period === this._period && offset === this._offset) return;
    this._period = period;
    this._offset = offset;
    // The old numbers stay (dimmed) until the new ones arrive: clearing them to "—" made the card jump.
    this._refreshStats();
  }

  _range() {
    if (this._period === 'session') {
      const s = this._sessions && this._sessions[-this._offset];
      return s ? { start: s.start, end: s.end, session: s } : null;
    }
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    if (this._period === 'day') {
      start.setDate(start.getDate() + this._offset);
      end.setTime(start.getTime());
      end.setDate(end.getDate() + 1);
    } else if (this._period === 'month') {
      start.setDate(1);
      start.setMonth(start.getMonth() + this._offset);
      end.setTime(start.getTime());
      end.setMonth(end.getMonth() + 1);
    } else {
      start.setMonth(0, 1);
      start.setFullYear(start.getFullYear() + this._offset);
      end.setTime(start.getTime());
      end.setFullYear(end.getFullYear() + 1);
    }
    return { start, end };
  }

  _rangeLabel() {
    if (this._period === 'session') {
      const r = this._range();
      if (!r) return this._sessions ? 'Сеансів ще немає' : 'Шукаю сеанси…';
      const { session } = r;
      const start = session.shownStart || r.start;
      const end = session.shownEnd || r.end;
      const to = session.ongoing ? 'зараз' : fmtDM(start) === fmtDM(end) ? fmtHM(end) : `${fmtDM(end)} ${fmtHM(end)}`;
      return `${fmtDM(start)} ${fmtHM(start)} → ${to}`;
    }
    const { start } = this._range();
    if (this._period === 'month') return `${MONTHS[start.getMonth()]} ${start.getFullYear()}`;
    if (this._period === 'year') return String(start.getFullYear());
    if (this._offset === 0) return `Сьогодні, ${fmtDM(start)}`;
    if (this._offset === -1) return `Вчора, ${fmtDM(start)}`;
    return `${['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][start.getDay()]}, ${fmtDM(start)}.${start.getFullYear()}`;
  }

  _counter(base) {
    return `sensor.${this._config.energy_prefix}_${base}`;
  }

  async _refreshStats() {
    if (!this._hass || !this._config || this._config.view === 'charge' || !this._built) return;
    const token = ++this._token;
    this._loading = true;
    this._update();
    try {
      const sessions = await this._findSessions();
      if (token !== this._token) return;
      this._sessions = sessions;
      if (this._period === 'session' && -this._offset >= sessions.length) this._offset = 0;
      const r = this._range();
      const vals = r ? await this._fetchChanges(r.start, r.end) : null;
      if (token !== this._token) return;
      this._vals = vals;
      this._error = false;
    } catch (e) {
      if (token !== this._token) return;
      console.warn(`${ELEMENT}: statistics request failed`, e);
      this._error = true;
      this._vals = null; // do not show the previous range's numbers as if they were this one's
    }
    this._loading = false;
    this._update();
  }

  // Sessions = runs of 5-minute buckets where the car took energy; pauses up to SESSION_GAP_MIN join them.
  async _findSessions() {
    const id = this._counter(ENERGY_TOTAL);
    const now = new Date();
    const res = await this._hass.callWS({
      type: 'recorder/statistics_during_period',
      start_time: new Date(now.getTime() - SESSION_LOOKBACK_DAYS * 86400000).toISOString(),
      end_time: now.toISOString(),
      statistic_ids: [id],
      period: '5minute',
      types: ['change'],
    });
    const list = [];
    let cur = null;
    const rows = (res[id] || []).slice().sort((x, y) => new Date(x.start) - new Date(y.start));
    for (const row of rows) {
      if (!(row.change > SESSION_MIN_KWH)) continue;
      const start = new Date(row.start);
      const end = new Date(row.end);
      if (cur && start - cur.end <= SESSION_GAP_MIN * 60000) cur.end = end;
      else list.push((cur = { start, end, ongoing: false }));
    }
    // start / end stay on the 5-minute grid: the kWh and UAH come from statistics over exactly that range.
    // shownStart / shownEnd are the real times from the charger switch history (10 days in HA by default):
    // the 5-minute grid turned a 06:59:55 timer stop into "07:05".
    for (const x of list) Object.assign(x, { shownStart: x.start, shownEnd: x.end });
    await this._exactTimes(list, now).catch((e) => console.warn(`${ELEMENT}: switch history request failed`, e));
    list.reverse();
    // A session that is still running ends "now" (the newest statistics are up to 5-10 minutes old).
    const p = this._watts(this._config.power) || 0;
    if (p > this._config.charging_power) {
      const last = list[0];
      if (last && now - last.end <= SESSION_GAP_MIN * 60000) {
        last.end = now;
        last.ongoing = true;
      } else {
        list.unshift({ start: new Date(now.getTime() - 5 * 60000), end: now, ongoing: true });
      }
    }
    return list;
  }

  // The first "on" of the charger switch near a session's first bucket and the last "off" near its last one.
  async _exactTimes(list, now) {
    if (!list.length || !this._config.switch) return;
    const id = this._config.switch;
    const res = await this._hass.callWS({
      type: 'history/history_during_period',
      start_time: new Date(list[0].start.getTime() - 10 * 60000).toISOString(),
      end_time: now.toISOString(),
      entity_ids: [id],
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    });
    const changes = (res?.[id] || [])
      .map((x) => ({ on: x.s === 'on', t: new Date(1000 * (x.lc ?? x.lu)) }))
      .filter((x) => !Number.isNaN(x.t.getTime()));
    const B = 5 * 60000;
    for (const x of list) {
      const ons = changes.filter((c) => c.on && c.t >= x.start - B && c.t <= x.start.getTime() + B);
      const offs = changes.filter((c) => !c.on && c.t >= x.end - 2 * B && c.t <= x.end.getTime() + B);
      // Rounded to the nearest minute: the charger clock runs a few seconds fast, so its 07:00 timer stop
      // is 06:59:54 by HA time and showed as "06:59".
      const toMinute = (d) => new Date(Math.round(d.getTime() / 60000) * 60000);
      if (ons.length) x.shownStart = toMinute(ons[0].t);
      if (offs.length) x.shownEnd = toMinute(offs[offs.length - 1].t);
    }
  }

  async _fetchChanges(start, end) {
    const stop = new Date(Math.min(end.getTime(), Date.now()));
    if (stop <= start) return {};
    const one = (id) =>
      this._hass
        .callWS({
          type: 'recorder/statistic_during_period',
          statistic_id: id,
          fixed_period: { start_time: start.toISOString(), end_time: stop.toISOString() },
          types: ['change'],
        })
        .then((r) => (r && Number.isFinite(r.change) ? r.change : null));
    const keys = [...ENERGY.map((e) => [e.key, e.base]), ['total', ENERGY_TOTAL], ['cost', COST_TOTAL]];
    const cmp = this._config.compare_energy;
    // The comparison is optional: its failure must not hide the main numbers.
    const optional = (id) => (id ? one(id).catch(() => null) : null);
    const show = cmp && cmp !== this._counter(ENERGY_TOTAL);
    const compare = show ? optional(cmp) : null;
    const compareCost = show ? optional(this._config.compare_cost) : null;
    const values = await Promise.all(keys.map(([, base]) => one(this._counter(base))));
    const out = { compare: await compare, compareCost: await compareCost };
    keys.forEach(([k], i) => (out[k] = values[i]));
    return out;
  }

  // ---------- actions ----------

  async _onMain() {
    if (Date.now() < this._busyUntil) return;
    this._busyUntil = Date.now() + 3000;
    this._update();
    setTimeout(() => this._update(), 3100);
    const c = this._config;
    const on = this._st(c.switch)?.state === 'on';
    const hold = this._st(c.hold);
    try {
      if (on) {
        await this._call('switch', 'turn_off', c.switch);
        // The automation would also do this after 2 min; turning it off here gives the battery back at once.
        if (hold && hold.state === 'on') await this._call('input_boolean', 'turn_off', c.hold);
      } else {
        // "Start" is the charger's own one-off override: it charges at once even while the timer forbids it,
        // and the timer stays stored (it reads as off meanwhile). The packages (v0.4.7+) put the timer back
        // once the one-off charge is over, and leave it alone until then.
        await this._call('switch', 'turn_on', c.switch);
      }
    } catch (err) {
      this._setText('mainhint', `Помилка: ${err.message || err}`);
    }
  }

  _currentLimits() {
    const c = this._config;
    const a = this._st(c.current)?.attributes || {};
    const min = Math.max(c.min_current, Number.isFinite(a.min) ? a.min : c.min_current);
    const max = Math.min(c.max_current, Number.isFinite(a.max) ? a.max : c.max_current);
    const step = Number.isFinite(a.step) && a.step > 0 ? a.step : c.current_step;
    return { min, max, step };
  }

  _stepCurrent(dir) {
    const cur = this._pendingCurrent ?? this._num(this._config.current);
    if (cur == null) return;
    const { min, max, step } = this._currentLimits();
    const next = Math.min(max, Math.max(min, cur + dir * step));
    if (next === cur) return;
    this._pendingCurrent = next;
    this._pendingSince = Date.now();
    this._update();
    // Several quick clicks = one write to the charger.
    clearTimeout(this._sendTimer);
    this._sendTimer = setTimeout(() => {
      // _update() clears the pending value when it equals the current one (e.g. "+" then "−" within the
      // delay), so read it now: nothing pending or nothing changed = nothing to send (sending null failed
      // with "expected float at 'value'").
      const value = this._pendingCurrent;
      if (value == null || value === this._num(this._config.current)) {
        this._pendingCurrent = null;
        this._update();
        return;
      }
      this._call('number', 'set_value', this._config.current, { value }).catch((err) =>
        this._setText('mainhint', `Струм не змінено: ${err.message || err}`),
      );
    }, 700);
  }

  // ---------- update ----------

  _update() {
    if (!this._hass || !this._built) return;
    if (this._config.view !== 'money') this._updateCharge();
    if (this._config.view !== 'charge') this._updateMoney();
  }

  _updateCharge() {
    const c = this._config;
    const st = this._st(c.status);
    const online = !!st && !['unavailable', 'unknown'].includes(st.state) && st.attributes.online !== false;
    const swOn = this._st(c.switch)?.state === 'on';
    const power = this._watts(c.power) || 0;
    const charging = online && power > c.charging_power;
    const amps = this._num(c.measured_current);
    const volts = this._num(c.voltage);
    const holdSt = this._st(c.hold);
    const holdOn = holdSt?.state === 'on';
    const soc = this._num(c.battery_soc);
    const nightSt = this._st(c.night);
    const nightOn = nightSt?.state === 'on';
    // Charger status codes (integration attribute): 0 no car, 1 car connected, 2 charging, 4 charging forbidden.
    const code = st?.attributes.status_code;
    const noCar = online && code === '0';
    const waitsForNight = online && !noCar && !charging && nightOn && !isNightHour();
    // The timer stored in the charger (integration fork). "Start" overrides it: it then reads as off.
    const tSt = this._st(c.timer);
    const tKnown = !!tSt && !['unavailable', 'unknown'].includes(tSt.state);
    const tOn = tKnown && tSt.attributes.enabled === true;
    const tStart = tOn ? tSt.attributes.start : `${NIGHT_START}:00`;
    const tEnd = tOn ? tSt.attributes.end : `0${NIGHT_END}:00`;
    const oneOff = nightOn && tKnown && !tOn;
    // When charging starts or stops, the session list changes.
    if (this._wasCharging !== null && this._wasCharging !== (online && power > c.charging_power)) {
      setTimeout(() => this._refreshStats(), 1000);
    }
    this._wasCharging = online && power > c.charging_power;

    // State line
    let head, sub, color, icon;
    if (!online) {
      [head, sub, color, icon] = ['Зарядка не на зв’язку', 'Перевірте живлення зарядки і Wi-Fi.', COLORS.warn, 'mdi:lan-disconnect'];
    } else if (charging) {
      const parts = [];
      if (amps != null) parts.push(`${amps.toFixed(1)} A`);
      if (volts != null) parts.push(`${Math.round(volts)} V`);
      if (oneOff) parts.push('разова зарядка');
      else if (nightOn && tOn) parts.push(`за таймером до ${tEnd}`);
      [head, sub, color, icon] = ['Заряджає', parts.join(', '), COLORS.car, 'mdi:ev-plug-type1'];
    } else if (noCar) {
      [head, sub, color, icon] = ['Машина не підключена', st.state, COLORS.idle, 'mdi:ev-station'];
    } else if (waitsForNight) {
      [head, sub, color, icon] = ['Чекає таймера', `${st.state}; почне сама о ${tStart}`, COLORS.night, 'mdi:timer-outline'];
    } else if (swOn) {
      [head, sub, color, icon] = ['Увімкнено, але не заряджає', st.state, COLORS.idle, 'mdi:ev-station'];
    } else {
      [head, sub, color, icon] = ['Не заряджає', st.state, COLORS.idle, 'mdi:ev-station'];
    }
    this._setText('sthead', head);
    this._setText('stsub', sub);
    this._setText('stpower', charging ? fmtW(power) : '');
    this._setStyle('st', '--c', color);
    this._setAttr('sticon', 'icon', icon);

    // Where the power comes from now
    const src = this._el('src');
    if (src.classList.contains('idle') === charging) src.classList.toggle('idle', !charging);
    let warning = '';
    {
      const parts = {
        solar: charging ? Math.max(0, this._watts(c.solar_power) || 0) : 0,
        battery: charging ? Math.max(0, this._watts(c.battery_power) || 0) : 0,
        grid: charging ? Math.max(0, this._watts(c.grid_power) || 0) : 0,
      };
      const sum = parts.solar + parts.battery + parts.grid;
      for (const k of Object.keys(parts)) {
        this._setSegment(`sb-${k}`, parts[k], sum);
        this._setText(`sv-${k}`, fmtW(parts[k]));
        this._setText(`sp-${k}`, `${pct(parts[k], sum)} %`);
      }
      const hot = parts.battery > c.battery_warn;
      const lbl = this._el('sl-battery');
      if (lbl.classList.contains('hot') !== hot) {
        lbl.classList.toggle('hot', hot);
        this._el('sv-battery').classList.toggle('hot', hot);
      }
      if (hot) {
        warning = holdOn
          ? 'Машина бере енергію з батареї будинку, хоча утримання ввімкнене. Перевірте сповіщення HA: межі SOC могли не записатися.'
          : 'Машина бере енергію з батареї будинку. Увімкніть «Тримати батарею будинку».';
      }
    }

    // Main button. "Start" is always the charger's start: while the timer waits it is a one-off charge.
    const btn = this._el('mainbtn');
    const busy = Date.now() < this._busyUntil;
    const disabled = !online || busy || (!swOn && noCar);
    if (btn.disabled !== disabled) btn.disabled = disabled;
    if (btn.classList.contains('stop') !== swOn) btn.classList.toggle('stop', swOn);
    this._setAttr('mainicon', 'icon', swOn ? 'mdi:stop' : 'mdi:play');
    this._setText(
      'maintext',
      !online ? 'Зарядка не на зв’язку'
        : swOn ? 'Зупинити зарядку'
          : noCar ? 'Підключіть машину'
            : 'Почати зарядку',
    );
    let hint = warning; // the warning takes the place of the usual hint
    if (warning) {
      // shown as it is
    } else if (online && swOn && oneOff) {
      hint = `Разова зарядка. Коли закінчиться, HA за хвилину поверне таймер${holdOn ? ' і межі батареї в інверторі' : ''}.`;
    } else if (online && swOn && nightOn && tOn) {
      hint = `Зупиниться сама о ${tEnd}. У години таймера «Зупинити» зупиняє лише на мить — щоб не заряджати, витягніть пістолет.`;
    } else if (online && swOn && holdOn) {
      hint = 'Після зупинки межі батареї в інверторі повернуться самі.';
    } else if (online && noCar) {
      hint = nightOn && !isNightHour()
        ? `Зарядка почнеться сама о ${tStart}, якщо машина буде підключена.`
        : 'Зарядка почнеться сама, щойно підключите машину.';
    } else if (waitsForNight) {
      hint = `Почне сама о ${tStart}. «Почати зарядку» — разова зарядка зараз; таймер лишається.`;
    }
    if (!this._el('mainhint').textContent.startsWith('Помилка') && !this._el('mainhint').textContent.startsWith('Струм')) {
      this._setText('mainhint', hint);
      const el = this._el('mainhint');
      if (el.classList.contains('hot') !== !!warning) el.classList.toggle('hot', !!warning);
    }

    // Charge current
    const cur = this._num(c.current);
    if (this._pendingCurrent != null && (cur === this._pendingCurrent || Date.now() - this._pendingSince > 15000)) {
      this._pendingCurrent = null;
    }
    const shown = this._pendingCurrent ?? cur;
    const { min, max } = this._currentLimits();
    this._setText('cval', shown == null ? '—' : `${Math.round(shown)} A`);
    this._el('cval').classList.toggle('pending', this._pendingCurrent != null);
    // The ElectroS integration keeps its own target current in HA and sends it to the charger only with
    // the start command or while charging. Show the value really stored in the charger when it differs.
    const real = this._num(c.set_current);
    let ckw = shown == null ? 'зарядка не відповідає' : `≈ ${((shown * (volts || 230)) / 1000).toFixed(1)} kW, межа ${max} A`;
    if (shown != null && real != null && Math.round(real) !== Math.round(shown)) {
      // At rest the new value is sent with the next start; while charging, within seconds.
      ckw += `; у зарядці поки ${Math.round(real)} A`;
    }
    this._setText('ckw', ckw);
    const minus = this._el('cminus');
    const plus = this._el('cplus');
    const offMinus = shown == null || shown <= min;
    const offPlus = shown == null || shown >= max;
    if (minus.disabled !== offMinus) minus.disabled = offMinus;
    if (plus.disabled !== offPlus) plus.disabled = offPlus;

    // Charge by the timer
    const nrow = this._el('nrow');
    if (nrow.hidden !== !nightSt) nrow.hidden = !nightSt;
    if (nightSt) {
      this._setAttr('ntog', 'aria-checked', String(nightOn));
      let nsub;
      if (nightOn) {
        nsub = !tKnown
          ? `увімкнено: заряджає ${NIGHT_START}:00–0${NIGHT_END}:00`
          : tOn
            ? `увімкнено: таймер у зарядці ${tSt.state}`
            : charging
              ? 'увімкнено; повернеться після разової зарядки'
              : 'увімкнено; HA поставить таймер за хвилину';
      } else {
        nsub = tKnown && tOn
          ? `вимкнено; HA зараз зніме таймер ${tSt.state}`
          : 'вимкнено: заряджає одразу, як підключите машину';
      }
      const off = this._num(c.clock_offset);
      if (off != null && Math.abs(off) > c.clock_warn) nsub += `; годинник ${off > 0 ? '+' : '−'}${Math.round(Math.abs(off))} с`;
      this._setText('nsub', nsub);
    }

    // Hold home battery
    const tog = this._el('htog');
    this._setAttr('htog', 'aria-checked', String(holdOn));
    if (tog.disabled !== !holdSt) tog.disabled = !holdSt;
    let hsub;
    if (!holdSt) hsub = 'немає input_boolean.ev_battery_hold';
    else if (holdOn) {
      const t = this._st(c.hold_timer);
      const end = t && t.state === 'active' && t.attributes.finishes_at ? new Date(t.attributes.finishes_at) : null;
      hsub = `увімкнено${soc != null ? `, батарея ${Math.round(soc)} %` : ''}${end ? `, автовимкнення о ${pad2(end.getHours())}:${pad2(end.getMinutes())}` : ''}`;
    } else hsub = 'вимкнено: батарея будинку може віддавати енергію машині';
    this._setText('hsub', hsub);
  }

  _updateMoney() {
    // Switcher
    this._setText('nav-label', this._rangeLabel());
    this._setAttr('nav-icon', 'icon', this._period === 'session' ? 'mdi:ev-plug-type1' : 'mdi:calendar-blank-outline');
    const older = this._period === 'session' ? !this._sessions || -this._offset >= this._sessions.length - 1 : false;
    const prev = this._el('nav-prev');
    const next = this._el('nav-next');
    if (prev.disabled !== older) prev.disabled = older;
    if (next.disabled !== (this._offset === 0)) next.disabled = this._offset === 0;
    this.shadowRoot.querySelectorAll('.seg [data-p]').forEach((b) => {
      const on = b.dataset.p === this._period;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
    });
    const body = this._el('mbody');
    if (body.classList.contains('dim') !== this._loading) body.classList.toggle('dim', this._loading);
    // While a new range loads, keep the numbers and notes of the previous one (dimmed): no "—", no jumps.
    if (this._loading && this._vals) return;

    const vals = this._vals || {};
    const has = (k) => vals[k] != null;
    const known = ENERGY.some((e) => has(e.key));
    const v = {};
    for (const e of ENERGY) v[e.key] = Math.max(0, vals[e.key] || 0);
    const sum = ENERGY.reduce((s, e) => s + v[e.key], 0);
    const grid = v.night + v.day;
    const cost = has('cost') ? Math.max(0, vals.cost) : null;
    const total = has('total') ? Math.max(0, vals.total) : null;

    this._setText('mcost', fmtUah(cost ?? (known ? 0 : null)));
    this._setText('mcostsub', `за ${fmtKwh(grid)} з мережі`);
    this._setText('msolar', known ? fmtKwh(v.solar) : '—');
    this._setText('msolarsub', sum > 0 ? `безкоштовно, ${pct(v.solar, sum)} % від усього` : 'безкоштовно');
    const into = total ?? (known ? sum : null);
    const c = this._config;
    // Range estimate: energy from the wall x charging efficiency / consumption per 100 km.
    const km = into != null && c.consumption > 0 ? Math.round((into * c.charge_efficiency * 100) / c.consumption) : null;
    this._setText('mtotal', into == null ? '—' : km != null ? `${fmtKwh(into)} ≈ ${km} км` : fmtKwh(into));
    // "—" for ranges the inverter counter does not know (it started later); the row stays, so the height does too.
    const cmp = vals.compare > 0 ? vals.compare : null;
    this._setText('mcmpval', cmp == null ? '—' : vals.compareCost != null ? `${fmtKwh(cmp)} · ${fmtUah(Math.max(0, vals.compareCost))}` : fmtKwh(cmp));
    for (const e of ENERGY) {
      this._setSegment(`mb-${e.key}`, v[e.key], sum);
      this._setText(`mv-${e.key}`, known ? fmtKwh(v[e.key]) : '—');
      this._setText(`mp-${e.key}`, `${pct(v[e.key], sum)} %`);
    }
    const hot = v.battery > 0.05;
    const lbl = this._el('ml-battery');
    if (lbl.classList.contains('hot') !== hot) {
      lbl.classList.toggle('hot', hot);
      this._el('mv-battery').classList.toggle('hot', hot);
    }

    const notes = [];
    if (this._error) notes.push('Не вдалося прочитати статистику HA. Спробую ще раз за 5 хв.');
    const r = this._period === 'session' ? this._range() : null;
    if (r) notes.push(`Тривалість ${fmtDur((r.session.ongoing ? r.end : r.session.shownEnd || r.end) - (r.session.shownStart || r.start))}${r.session.ongoing ? ', ще триває (цифри оновлюються раз на 5 хв)' : ''}.`);
    if (this._period === 'session' && this._sessions && !this._sessions.length) {
      notes.push(`Сеанси шукаються за останні ${SESSION_LOOKBACK_DAYS} днів. Старіші — через День / Міс. / Рік.`);
    }
    if (!this._loading && this._vals && !known && this._period !== 'session') notes.push('За цей період даних немає.');
    if (total != null && total - sum > Math.max(0.05, total * 0.01)) {
      notes.push(`${fmtKwh(total - sum)} не розподілено за джерелами: тоді не було даних з інвертора.`);
    }
    this._setText('mnote', notes.join(' '));
  }
}

// =====================================================================================================
// Graph card and log card (same file, as gas-boiler-card). Both are read-only: they only read the
// recorder history (history/history_during_period, the call the HA history panel uses) and open
// more-info dialogs. The defaults are the fixed entity IDs of the fork and the Deye integration.
// =====================================================================================================

const GRAPH_ELEMENT = 'ev-charger-graph-card';
const LOG_ELEMENT = 'ev-charger-log-card';

const GRAPH_DEFAULTS = {
  title: 'Графік зарядки',
  switch: 'switch.electros_charging',          // on = charging; sessions come from its history
  status: 'sensor.electros_status',            // unavailable = the charger did not answer
  last_restart: 'sensor.electros_last_restart', // fork v1.9.0: when the charger last started up
  charger_power: 'sensor.electros_power',
  charger_voltage: 'sensor.electros_voltage',
  phase_power: 'sensor.deye_inverter_load_l3_power', // the charger is the only load on L3
  phase_voltage: 'sensor.deye_inverter_load_l3_voltage',
};

// Lines. axis 'p' = power (kW, left), 'v' = voltage (V, right). The Deye lines are dashed, so the two
// power lines (L3 is only ~3 % above the charger) can be told apart where they overlap.
// The order is the legend order, two per row: the charger in the first row, phase L3 in the second.
const G_SERIES = [
  { key: 'charger_power', label: 'Потужність зарядки', color: COLORS.car, axis: 'p' },
  { key: 'charger_voltage', label: 'Напруга зарядки', color: '#4aa8ff', axis: 'v' },
  { key: 'phase_power', label: 'Потужність L3', color: '#ff7a59', axis: 'p', dash: true },
  { key: 'phase_voltage', label: 'Напруга L3', color: '#8f6bff', axis: 'v', dash: true },
];
const G_DROP_COLOR = '#ff5252';    // strip: the charger did not answer
const G_RESTART_COLOR = '#ff9800'; // mark: the charger restarted
const G_STRIP_H = 6;
const G_PAD_MS = 10 * 60000;       // shown before and after a session
const G_JOIN_MS = 10 * 60000;      // a stop shorter than this does not split a session (restart, current change)
const G_MIN_SESSION_MS = 2 * 60000; // shorter "sessions" are a timer command's few seconds of charging
const G_NO_SESSION_H = 3;          // no session in the history: the last hours, live
const G_REFETCH_MS = 30 * 60 * 1000;
const G_REDRAW_MS = 30 * 1000;
// Chart geometry in CSS px; the viewBox width follows the real width (ResizeObserver), so text keeps its size.
const GCH = { h: 220, l: 34, r: 40, t: 4, b: 22 };
// Range buttons under the graph: a zoom of 1 / 3 / 6 hours (‹ › then step by that much), or the whole session.
const G_RANGES = [1, 3, 6, 'session'];

// Index of the last point at or before t (-1 if none). Points are sorted by time.
const gIdxAt = (pts, t) => {
  let lo = 0;
  let hi = pts.length - 1;
  if (hi < 0 || pts[0][0] > t) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};
const gValueAt = (pts, t) => {
  const i = gIdxAt(pts || [], t);
  return i < 0 ? null : pts[i][1];
};
const gNum = (s) => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : null;
};
const gEsc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const gBad = (s) => s == null || ['unavailable', 'unknown', ''].includes(s);
// Ukrainian plural: 1 обрив, 2 обриви, 5 обривів.
const plural = (n, one, few, many) => {
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};

// A smoothed copy of a series for drawing (as tech-eu-i-3-card): sampled every stepMs (straight lines
// between reports, the last value held), then a centred moving average over winMs. null stays a break.
// The values under the cursor and the totals use the raw series.
const gSmooth = (pts, t0, end, stepMs, winMs) => {
  if (!pts.length) return [];
  const start = Math.max(t0, pts[0][0]);
  const raw = [];
  let i = 0;
  for (let t = start; t <= end; t += stepMs) {
    while (i + 1 < pts.length && pts[i + 1][0] <= t) i++;
    const [ta, va] = pts[i];
    const next = pts[i + 1];
    if (va == null || ta > t) raw.push([t, null]);
    else if (next && next[1] != null && next[0] - ta < 60000) raw.push([t, va + ((next[1] - va) * (t - ta)) / (next[0] - ta)]);
    else raw.push([t, va]);
  }
  const half = Math.max(0, Math.round(winMs / stepMs / 2));
  return raw.map(([t, v], k) => {
    if (v == null) return [t, null];
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, k - half); j <= Math.min(raw.length - 1, k + half); j++) {
      if (raw[j][1] != null) {
        sum += raw[j][1];
        n++;
      }
    }
    return [t, sum / n];
  });
};

// SVG path of an evenly sampled series: points closer than gapMs are joined, null breaks the line.
const gPath = (pts, X, Y, gapMs) => {
  let d = '';
  let prev = null;
  for (const [t, v] of pts) {
    if (v == null) {
      prev = null;
      continue;
    }
    const cmd = prev != null && t - prev <= gapMs ? 'L' : 'M';
    d += `${cmd}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`;
    prev = t;
  }
  return d;
};

// Large view only: under the cursor a dot on each visible line and its value (as the boiler graph).
function gMarksSvg(marks, sel, x, w, bottom) {
  const pts = [];
  for (const m of marks) {
    const s = gValueAt(m.sm, sel);
    const raw = gValueAt(m.raw, sel);
    if (s == null || raw == null) continue;
    pts.push({ y: m.y(s), col: m.col, txt: m.fmt(raw) });
  }
  const left = x > w / 2;
  const order = pts.sort((a, b) => a.y - b.y);
  let prev = -Infinity;
  for (const p of order) {
    p.ty = Math.max(p.y + 4, prev + 17);
    prev = p.ty;
  }
  const over = prev - bottom;
  if (over > 0) for (const p of order) p.ty -= over;
  return order
    .map((p) => `<circle cx="${x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="${p.col}"/>` +
      `<text x="${(left ? x - 8 : x + 8).toFixed(1)}" y="${p.ty.toFixed(1)}" text-anchor="${left ? 'end' : 'start'}" fill="${p.col}">${p.txt}</text>`)
    .join('');
}

// Large view (⛶): the same card opened over the dashboard, as the boiler and TECH graph cards. It keeps
// the session on screen (the loaded data is handed over) and the hidden lines; ✕, Esc or a click outside closes it.
function gOpenBig(card) {
  if (card._bigCard) return;
  const ov = document.createElement('div');
  // The padding keeps clear of the notch / Dynamic Island and the home bar (safe-area insets).
  ov.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;box-sizing:border-box;' +
    'padding:max(2vh, env(safe-area-inset-top)) max(2vw, env(safe-area-inset-right)) max(2vh, env(safe-area-inset-bottom)) max(2vw, env(safe-area-inset-left));';
  const big = document.createElement(card.localName);
  big._big = true;
  big.style.cssText = 'display:block;width:min(1600px,100%);height:auto;max-height:100%;overflow:auto;border-radius:var(--ha-card-border-radius,12px);';
  big.setConfig(card._config);
  const draw = big._drawGraph;
  big._drawGraph = function () {
    draw.call(this);
    const chart = this.shadowRoot && this.shadowRoot.querySelector('svg.chart');
    if (!chart || !chart.getBoundingClientRect().height) return;
    const hc = this.shadowRoot.querySelector('ha-card');
    hc.style.height = 'auto';
    // The chart gets the height the window has left; a phone held upright: at most 0.8 of the width.
    const cr = chart.getBoundingClientRect();
    const hr = hc.getBoundingClientRect();
    const cs = getComputedStyle(ov);
    const avail = ov.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    let h = avail - (hr.height - cr.height);
    if (h < GCH.h) h = Math.max(140, avail - (cr.top - hr.top) - 40);
    else h = Math.max(GCH.h, Math.min(h, cr.width * 0.8));
    h = Math.round(h);
    if (Math.abs(h - (this._bigH || 0)) > 3) {
      this._bigH = h;
      requestAnimationFrame(() => this._drawGraph());
    }
  };
  const onResize = () => big._drawGraph();
  const ro = window.ResizeObserver ? new ResizeObserver(() => requestAnimationFrame(onResize)) : null;
  // After setConfig (it resets them): what the small card shows now.
  big._sessions = card._sessions;
  big._sessAt = card._sessAt;
  big._lastSw = card._lastSw;
  big._idx = card._idx;
  big._range = card._range;
  big._end = card._end;
  big._cache = card._cache;
  big._off = new Set(card._off);
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    ov.remove();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (ro) ro.disconnect();
    card._bigCard = null;
    card._off = new Set(big._off);
    card._idx = big._idx;
    card._range = big._range;
    card._end = big._end;
    card._drawGraph();
    card._ensureData();
  };
  big._bigClose = close;
  ov.addEventListener('click', (e) => {
    if (e.target === ov) close();
  });
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  ov.appendChild(big);
  document.body.appendChild(ov);
  if (ro) ro.observe(ov);
  card._bigCard = big;
  if (card._hass) big.hass = card._hass;
}

const GRAPH_STYLES = `
  :host { display: block; height: 100%; }
  ha-card { display: block; height: 100%; box-sizing: border-box; padding: 16px; container-type: inline-size; color: var(--primary-text-color); }
  .top { display: flex; align-items: baseline; gap: 10px; margin-bottom: 10px; }
  .title { font-size: 1.15rem; font-weight: 600; }
  .title:empty { display: none; }
  .ptime { color: var(--primary-color); font-weight: 600; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
  .expand { align-self: center; display: flex; padding: 4px; margin: -4px -6px -4px auto; border: none; border-radius: 50%; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
  .expand:hover { color: var(--primary-text-color); background: var(--secondary-background-color, rgba(127,127,127,0.15)); }
  ha-card.bigview { position: relative; }
  .bigview .top, .bigview .pinfo, .bigview .psum, .bigview .nav { max-width: 600px; margin-left: auto; margin-right: auto; zoom: 1.2; }
  .bigview svg.chart text { font-size: 13px; }
  @media (max-height: 600px), (max-width: 600px) { .bigview .top, .bigview .pinfo, .bigview .psum, .bigview .nav { zoom: 1; } }
  .bigview svg.chart .mk text { font-size: 15px; font-weight: 600; paint-order: stroke; stroke: var(--card-background-color, #1c1c1c); stroke-width: 3px; stroke-linejoin: round; }
  .bigview svg.chart .mk circle { stroke: var(--card-background-color, #1c1c1c); stroke-width: 1.5; }
  .bigview .expand { position: absolute; top: 12px; right: 12px; margin: 0; }
  .pinfo { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 16px; font-size: 0.85rem; color: var(--secondary-text-color); margin-bottom: 6px; }
  @container (max-width: 320px) { .pinfo { grid-template-columns: 1fr; } }
  /* Two columns on a narrow card: the line names always take two lines («Потужність / зарядки») instead of
     being cut; always, so the card does not jump when a value gets shorter under the cursor. */
  .pinfo br { display: none; }
  @container (min-width: 320.1px) and (max-width: 460px) {
    .pinfo br { display: inline; }
    .pinfo { column-gap: 12px; }
    .pinfo [data-line] { align-items: center; gap: 4px; }
    .pinfo span:has(br) { padding-left: 20px; text-indent: -20px; line-height: 1.2; }
  }
  .pinfo div { display: flex; justify-content: space-between; gap: 8px; min-width: 0; }
  .pinfo span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pinfo [data-line] { cursor: pointer; border-radius: 6px; padding: 1px 4px; margin: 0 -4px; }
  .pinfo [data-line]:hover { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .pinfo .off { opacity: 0.35; }
  .pinfo .off span { text-decoration: line-through; }
  .pinfo b { color: var(--primary-text-color); font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* Line keys drawn the way the lines look: solid or dashed; strips as a short bar. */
  .pinfo i { display: inline-block; width: 14px; height: 0; border-top: 2px solid; margin: 0 6px 3px 0; vertical-align: middle; }
  .pinfo i.dash { border-top-style: dashed; }
  .pinfo i.strip { height: ${G_STRIP_H}px; border: none; border-radius: 1px; margin-bottom: 1px; }
  svg.chart { width: 100%; height: auto; display: block; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  svg.chart text { fill: var(--secondary-text-color); font-size: 11px; font-family: inherit; }
  svg.chart .grid { stroke: var(--divider-color, #ddd); stroke-width: 1; }
  svg.chart .tick { stroke-dasharray: 2 4; }
  svg.chart .track { fill: var(--divider-color, #ddd); }
  svg.chart .cursor { stroke: var(--primary-color); stroke-width: 1.5; stroke-dasharray: 5 4; }
  svg.chart .curtime rect { fill: var(--primary-color); }
  svg.chart .curtime text { fill: var(--text-primary-color, #fff); font-weight: 600; }
  #chartbox { position: relative; min-height: ${GCH.h}px; }
  .graph-msg { position: absolute; top: 45%; left: 50%; transform: translate(-50%, -50%); white-space: nowrap; padding: 4px 12px; border-radius: 8px; font-size: 0.85rem; pointer-events: none; color: var(--secondary-text-color); background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #ddd); }
  .graph-msg:empty { display: none; }
  .graph.loading svg.chart, .graph.loading .pinfo, .graph.loading .psum { opacity: 0.35; transition: opacity 0.2s; }
  .graph.nodata .pinfo, .graph.nodata .psum { visibility: hidden; }
  /* Session summary under the chart: four tiles (as the boiler card's day tiles), always all four, so the
     card keeps its height and nothing breaks mid-phrase on a phone; two per row on a narrow card. */
  .psum { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 8px; }
  @container (max-width: 440px) { .psum { grid-template-columns: repeat(2, 1fr); } }
  .psum .st { min-width: 0; padding: 6px 8px; border-radius: 8px; background: var(--secondary-background-color, rgba(127, 127, 127, 0.12)); }
  .psum .k { font-size: 0.75rem; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .psum .v { font-size: 0.95rem; font-weight: 700; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  .psum .bad .v { color: ${G_DROP_COLOR}; }
  .nav { display: flex; align-items: center; gap: 0; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--divider-color, #ddd); }
  .nav button { background: none; border: none; color: var(--primary-text-color); font: inherit; cursor: pointer; border-radius: 8px; padding: 4px 2px; display: flex; align-items: center; gap: 4px; flex: none; --mdc-icon-size: 20px; }
  .nav button:hover:not(:disabled) { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .nav button:disabled { opacity: 0.3; cursor: default; }
  .nav button:focus-visible, .pinfo [data-line]:focus-visible, .expand:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
  .nav .navdate { flex: 1 1 auto; min-width: 0; justify-content: center; font-weight: 600; font-size: 0.9rem; white-space: nowrap; overflow: hidden; --mdc-icon-size: 17px; }
  .nav .navdate span { overflow: hidden; text-overflow: ellipsis; }
  /* Own full-width row; the buttons share it equally (as the boiler graph's range buttons). */
  .ranges { display: flex; gap: 6px; margin-top: 8px; }
  .ranges button { flex: 1 1 0; min-width: 0; white-space: nowrap; font: inherit; font-size: 0.8rem; padding: 4px 2px; border-radius: 8px; cursor: pointer; border: 1px solid var(--divider-color, #ddd); background: none; color: var(--primary-text-color); }
  .ranges button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  .ranges button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
  .bigview .ranges { max-width: 600px; margin-left: auto; margin-right: auto; zoom: 1.2; }
  @media (max-height: 600px), (max-width: 600px) { .bigview .ranges { zoom: 1; } }
`;

class EvChargerGraphCard extends HTMLElement {
  setConfig(config) {
    this._config = { ...GRAPH_DEFAULTS, ...config };
    // A request still running for the old config must not write its result: the generation tells.
    this._gen = (this._gen || 0) + 1;
    this._sessions = null;  // [{ start, end, ongoing, clipped }], newest first; null = not loaded yet
    this._sessAt = 0;       // when the session list was last loaded
    this._sessLoading = false;
    this._sessError = false;
    this._idx = 0;          // 0 = the newest session
    this._range = 'session'; // or 1 / 3 / 6 hours
    this._end = null;        // hours: the end of the window on screen, null = live (up to now)
    this._cache = new Map(); // view key -> { hist, at, error, loading }
    this._off = new Set();   // lines and strips hidden by a tap on their name
    this._selT = null;
    this._geo = null;
    this._drawnAt = 0;
    this._pinfoHtml = '';
    this._built = false;
    if (this._hass) this._render();
  }

  set hass(hass) {
    // HA calls this on EVERY state change in the house, so updates only touch what changed.
    this._hass = hass;
    if (this._config) this._render();
    if (this._bigCard) this._bigCard.hass = hass;
  }

  getCardSize() {
    return 8;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 6 };
  }

  static getStubConfig() {
    return {};
  }

  _el(id) {
    return this.shadowRoot.getElementById(id);
  }

  _setText(id, text) {
    const el = this._el(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  _setClass(id, cls, on) {
    const el = this._el(id);
    if (el && el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `
      <style>${GRAPH_STYLES}</style>
      <ha-card class="${this._big ? 'bigview' : ''}">
        <div class="top"><div class="title" id="title"></div><span class="ptime" id="ptime"></span>
          <button class="expand" id="expand" aria-label="${this._big ? 'Закрити' : 'Розгорнути'}"><ha-icon icon="${this._big ? 'mdi:close' : 'mdi:arrow-expand'}"></ha-icon></button></div>
        <div class="graph nodata" id="graph">
          <div class="pinfo" id="pinfo"></div>
          <div id="chartbox"><svg class="chart" id="chart"></svg><div class="graph-msg" id="graph-msg">Завантаження історії…</div></div>
          <div class="psum" id="psum"></div>
        </div>
        <div class="nav">
          <button id="nav-prev" aria-label="Попередній сеанс"><ha-icon icon="mdi:chevron-left"></ha-icon></button>
          <button class="navdate" id="nav-date" title="Повернутися до останнього сеансу"><ha-icon icon="mdi:ev-plug-type1"></ha-icon><span id="nav-label"></span></button>
          <button id="nav-next" aria-label="Наступний сеанс"><ha-icon icon="mdi:chevron-right"></ha-icon></button>
        </div>
        <div class="ranges" id="ranges">${G_RANGES.map((r) => `<button data-r="${r}">${r === 'session' ? 'Сеанс' : `${r} год`}</button>`).join('')}</div>
      </ha-card>`;
    this._el('title').textContent = this._config.title || ''; // user YAML: textContent, not innerHTML
    const box = this._el('chartbox');
    if (this._ro) this._ro.disconnect();
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(() => {
        const w = Math.round(box.clientWidth);
        if (w > 0 && w !== this._cw) {
          this._cw = w;
          this._drawGraph();
        }
      });
      this._ro.observe(box);
    }
    box.addEventListener('pointerdown', (e) => this._pick(e));
    box.addEventListener('pointermove', (e) => this._pick(e));
    // Mouse: leaving the chart shows "now" again. Touch: the picked moment stays until tapped elsewhere.
    box.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      this._selT = null;
      this._showPoint();
    });
    const toggle = (e) => {
      // A tap on a name hides that line (or strip), another tap shows it again.
      const item = e.target.closest('[data-line]');
      if (!item) return;
      const k = item.dataset.line;
      if (this._off.has(k)) this._off.delete(k);
      else this._off.add(k);
      this._drawGraph();
    };
    this._el('pinfo').addEventListener('click', toggle);
    this._el('pinfo').addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(e)));
    this._el('expand').addEventListener('click', () => (this._big ? this._bigClose() : gOpenBig(this)));
    this._el('nav-prev').addEventListener('click', () => (this._range === 'session' ? this._go(this._idx + 1) : this._step(-1)));
    this._el('nav-next').addEventListener('click', () => (this._range === 'session' ? this._go(this._idx - 1) : this._step(1)));
    this._el('nav-date').addEventListener('click', () => (this._range === 'session' ? this._go(0) : this._step(0)));
    this._el('ranges').addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (b) this._setRange(b.dataset.r === 'session' ? 'session' : Number(b.dataset.r));
    });
    this._built = true;
  }

  _render() {
    if (!this._built) this._build();
    const sw = this._hass.states[this._config.switch]?.state;
    // The charger started or stopped: the session list changed. Drops (unavailable) do not count.
    if (sw === 'on' || sw === 'off') {
      if (this._lastSw && this._lastSw !== sw) this._sessAt = 0;
      this._lastSw = sw;
    }
    if (!this._sessLoading && Date.now() - this._sessAt > G_REFETCH_MS) this._loadSessions();
    else if (!this._geo) this._drawGraph();
    this._appendLive();
  }

  _go(idx) {
    const n = this._sessions ? this._sessions.length : 0;
    const i = Math.max(0, Math.min(idx, Math.max(0, n - 1)));
    if (i === this._idx) return;
    this._idx = i;
    this._selT = null;
    this._drawGraph();
    this._ensureData();
  }

  // Zoom in / out. To hours: around the moment picked on the chart, else the end of the session on screen
  // (the running one: live). Back to «Сеанс»: the session around the middle of the hours on screen.
  _setRange(r) {
    if (r === this._range) return;
    const v = this._view();
    const now = Date.now();
    if (r === 'session') {
      if (v && this._sessions) {
        const mid = (v.t0 + v.t1) / 2;
        let i = this._sessions.findIndex((x) => mid >= x.start - G_PAD_MS && mid <= x.end + G_PAD_MS);
        if (i < 0) i = this._sessions.findIndex((x) => x.start <= mid);
        if (i >= 0) this._idx = i;
      }
      this._end = null;
    } else {
      const H = r * 3600000;
      let end = null;
      if (this._selT != null) end = this._selT + H / 2;
      else if (v && !v.live) end = this._range === 'session' && v.session ? v.session.end + G_PAD_MS / 2 : v.t1;
      this._end = end == null || end >= now - 60000 ? null : Math.round(end / 60000) * 60000;
    }
    this._range = r;
    this._selT = null;
    this._drawGraph();
    this._ensureData();
  }

  // Hours: one window back / forward; 0 = back to live.
  _step(dir) {
    const H = this._range * 3600000;
    const now = Date.now();
    if (dir === 0) this._end = null;
    else if (dir < 0) this._end = Math.max((this._end ?? now) - H, now - SESSION_LOOKBACK_DAYS * 86400000 + H);
    else if (this._end != null) this._end = this._end + H >= now - 60000 ? null : this._end + H;
    this._selT = null;
    this._drawGraph();
    this._ensureData();
  }

  // ---------- data ----------

  _history(ids, start, end, extra = {}) {
    return this._hass.callWS({
      type: 'history/history_during_period',
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
      entity_ids: ids,
      minimal_response: true,
      no_attributes: true,
      ...extra,
    });
  }

  // Sessions = runs of the charger switch "on" in the recorder history (10 days by default).
  // unavailable (a missed poll) keeps the run going; a stop shorter than G_JOIN_MS joins two runs.
  async _loadSessions() {
    if (!this._hass.callWS) return;
    this._sessLoading = true;
    this._sessAt = Date.now();
    const gen = this._gen;
    const now = Date.now();
    const from = now - SESSION_LOOKBACK_DAYS * 86400000;
    const id = this._config.switch;
    try {
      const res = await this._history([id], from, now, { significant_changes_only: false });
      if (gen !== this._gen) return;
      const rows = (res[id] || []).map((x) => [(x.lc || x.lu) * 1000, x.s]);
      const list = [];
      let cur = null;
      for (const [t, s] of rows) {
        if (s === 'on' && !cur) {
          const last = list[list.length - 1];
          if (last && t - last.end < G_JOIN_MS) {
            cur = list.pop();
          } else {
            cur = { start: t, clipped: t <= from + 1000 };
          }
        } else if (s === 'off' && cur) {
          cur.end = t;
          list.push(cur);
          cur = null;
        }
      }
      if (cur) list.push({ ...cur, end: now, ongoing: true });
      const prev = this._sessions && this._sessions[this._idx];
      this._sessions = list.filter((x) => x.ongoing || x.end - x.start >= G_MIN_SESSION_MS).reverse();
      // The newest stays the newest (a new session shows at once); an older one on screen stays on screen
      // when a new session at the top shifts the indexes.
      const keep = prev && this._idx > 0 ? this._sessions.findIndex((x) => x.start === prev.start) : -1;
      this._idx = keep >= 0 ? keep : Math.min(this._idx, Math.max(0, this._sessions.length - 1));
      this._sessError = false;
    } catch (e) {
      if (gen !== this._gen) return;
      console.warn(`${GRAPH_ELEMENT}: switch history`, e);
      this._sessError = true;
    } finally {
      if (gen === this._gen) this._sessLoading = false;
    }
    this._drawGraph();
    this._ensureData();
  }

  // The time window on screen: a session with G_PAD_MS on both sides; the running one ends now.
  _view() {
    const now = Date.now();
    if (this._range !== 'session') {
      const H = this._range * 3600000;
      const t1 = this._end ?? now;
      return { key: `h${this._range}:${this._end ?? 'live'}`, t0: t1 - H, t1, live: this._end == null, session: null, hours: this._range };
    }
    if (!this._sessions) return null;
    const s = this._sessions[this._idx];
    if (!s) return { key: 'live', t0: now - G_NO_SESSION_H * 3600000, t1: now, live: true, session: null };
    const t1 = s.ongoing ? now : Math.min(now, s.end + G_PAD_MS);
    return { key: s.ongoing ? `live:${s.start}` : String(s.start), t0: s.start - G_PAD_MS, t1, live: !!s.ongoing, session: s };
  }

  // W, whatever unit the sensor reports (the Deye integration may report kW).
  _toW(key) {
    const unit = this._hass.states[this._config[key]]?.attributes?.unit_of_measurement;
    return unit === 'kW' ? (v) => (v == null ? null : v * 1000) : (v) => v;
  }

  async _ensureData() {
    const v = this._view();
    if (!v || !this._hass.callWS) return;
    const have = this._cache.get(v.key);
    if (have && (have.loading || (!v.live && have.hist) || (v.live && Date.now() - have.at < G_REFETCH_MS))) return;
    const entry = { loading: true, at: Date.now(), hist: have && have.hist, error: false };
    this._cache.set(v.key, entry);
    const gen = this._gen;
    const c = this._config;
    const keys = [...G_SERIES.map((s) => s.key), 'status', 'last_restart'].filter((k) => c[k]);
    const ids = [...new Set(keys.map((k) => c[k]))];
    try {
      const res = await this._history(ids, v.t0, v.live ? Date.now() : v.t1);
      if (gen !== this._gen) return;
      const hist = {};
      for (const k of keys) {
        const rows = res[c[k]] || [];
        // Compressed states: s = state, lu = last_updated in SECONDS, lc = last_changed if different.
        const t = (x) => (x.lc || x.lu) * 1000;
        if (k === 'status') hist.status = rows.map((x) => [t(x), !gBad(x.s)]);
        else if (k === 'last_restart') hist.restarts = [...new Set(rows.map((x) => Date.parse(x.s)).filter(Number.isFinite))].sort((a, b) => a - b);
        else {
          const w = G_SERIES.find((s) => s.key === k).axis === 'p' ? this._toW(k) : (x) => x;
          hist[k] = rows.map((x) => [t(x), w(gNum(x.s))]);
        }
      }
      entry.hist = hist;
    } catch (e) {
      if (gen !== this._gen) return;
      console.warn(`${GRAPH_ELEMENT}: history`, e);
      entry.error = true;
    }
    entry.loading = false;
    entry.at = Date.now();
    this._drawGraph();
  }

  // New states between loads, for the live view: the right edge follows the charger.
  _appendLive() {
    const v = this._view();
    const e = v && v.live && this._cache.get(v.key);
    if (!e || !e.hist) return;
    const c = this._config;
    let added = false;
    for (const s of G_SERIES) {
      const st = c[s.key] && this._hass.states[c[s.key]];
      const pts = e.hist[s.key];
      if (!st || !pts) continue;
      const t = Date.parse(st.last_changed);
      const last = pts[pts.length - 1];
      if (Number.isFinite(t) && (!last || t > last[0])) {
        pts.push([t, (s.axis === 'p' ? this._toW(s.key) : (x) => x)(gNum(st.state))]);
        added = true;
      }
    }
    const st = c.status && this._hass.states[c.status];
    if (st && e.hist.status) {
      const t = Date.parse(st.last_changed);
      const last = e.hist.status[e.hist.status.length - 1];
      if (Number.isFinite(t) && (!last || t > last[0])) {
        e.hist.status.push([t, !gBad(st.state)]);
        added = true;
      }
    }
    const rs = c.last_restart && this._hass.states[c.last_restart];
    const rt = rs && Date.parse(rs.state);
    if (Number.isFinite(rt) && e.hist.restarts && !e.hist.restarts.includes(rt)) {
      e.hist.restarts.push(rt);
      added = true;
    }
    if (!added) return;
    if (Date.now() - this._drawnAt > G_REDRAW_MS) this._drawGraph();
    else if (this._selT == null) this._showPoint();
  }

  // ---------- drawing ----------

  _navLabel(v) {
    if (v.hours) {
      if (v.live) return `Останні ${v.hours} год`;
      const a = new Date(v.t0);
      return `${fmtDM(a)} ${fmtHM(a)}–${fmtHM(new Date(v.t1))}`;
    }
    if (!this._sessions) return this._sessError ? 'Історія недоступна' : 'Шукаю сеанси…';
    if (!v.session) return `Сеансів за ${SESSION_LOOKBACK_DAYS} днів немає · останні ${G_NO_SESSION_H} год`;
    const s = v.session;
    const a = new Date(s.start);
    const b = new Date(s.end);
    const to = s.ongoing ? 'зараз' : fmtDM(a) === fmtDM(b) ? fmtHM(b) : `${fmtDM(b)} ${fmtHM(b)}`;
    return `${s.clipped ? '≤ ' : ''}${fmtDM(a)} ${fmtHM(a)} → ${to}`;
  }

  _drawGraph() {
    if (!this._built || !this._hass) return;
    this._drawnAt = Date.now();
    const v = this._view();
    const n = this._sessions ? this._sessions.length : 0;
    const hours = this._range !== 'session';
    this._el('nav-prev').disabled = hours ? false : !this._sessions || this._idx >= n - 1;
    this._el('nav-next').disabled = hours ? this._end == null : this._idx === 0;
    for (const b of this._el('ranges').children) {
      const on = b.dataset.r === String(this._range);
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
    }
    this._setText('nav-label', v ? this._navLabel(v) : this._navLabel({}));
    const e = v && this._cache.get(v.key);
    const hist = e && e.hist;
    const err = (this._sessError && !this._sessions) || (e && e.error && !hist);
    this._setText('graph-msg', err ? 'Історія недоступна' : hist ? '' : 'Завантаження історії…');
    this._setClass('graph', 'nodata', !hist && !this._geo);
    this._setClass('graph', 'loading', !hist && !!this._geo);
    if (!hist) return;

    const W = this._cw || this._el('chartbox').clientWidth || 400;
    const { t0, t1 } = v;
    const GH = this._big ? this._bigH || GCH.h : GCH.h;
    const pw = W - GCH.l - GCH.r;
    const top = GCH.t + G_STRIP_H + 4; // strip row, then the plot
    const ph = GH - top - GCH.b;
    const X = (t) => GCH.l + ((t - t0) / (t1 - t0)) * pw;
    this._geo = { t0, t1, pw, w: W, live: v.live };
    this._hist = hist;
    if (this._selT != null && (this._selT < t0 || this._selT > t1)) this._selT = null;

    const visible = G_SERIES.filter((s) => this._config[s.key] && !this._off.has(s.key));
    const inWin = (pts) => (pts || []).slice(Math.max(0, gIdxAt(pts || [], t0)));
    const data = {};
    let pMax = 0;
    let vLo = Infinity;
    let vHi = -Infinity;
    for (const s of visible) {
      data[s.key] = inWin(hist[s.key]).filter(([t]) => t <= t1);
      for (const [t, val] of data[s.key]) {
        if (val == null || t < t0) continue;
        if (s.axis === 'p') pMax = Math.max(pMax, val);
        else if (val > 100) {
          // A voltage below 100 V is no data (inverter off-grid start, a bad read), not a real dip to scale to.
          vLo = Math.min(vLo, val);
          vHi = Math.max(vHi, val);
        }
      }
    }
    const pTop = Math.max(1, Math.ceil(pMax / 1000)); // kW
    const pStep = pTop > 6 ? 2 : 1;
    const pHi = Math.ceil(pTop / pStep) * pStep;
    if (!Number.isFinite(vLo)) { vLo = 210; vHi = 250; }
    vLo = Math.floor(vLo / 5) * 5;
    vHi = Math.ceil(vHi / 5) * 5;
    if (vHi - vLo < 20) {
      const mid = Math.round((vLo + vHi) / 2 / 5) * 5;
      vLo = mid - 10;
      vHi = mid + 10;
    }
    const YP = (w) => top + ((pHi - Math.min(Math.max(w / 1000, 0), pHi)) / pHi) * ph;
    const YV = (x) => top + ((vHi - Math.min(Math.max(x, vLo), vHi)) / (vHi - vLo)) * ph;
    const hasP = visible.some((s) => s.axis === 'p');
    const hasV = visible.some((s) => s.axis === 'v');

    let svg = '';
    // Grid follows the kW axis (left); the V axis (right) gets its own labels.
    if (hasP || !hasV) {
      for (let k = 0; k <= pHi; k += pStep) {
        const y = YP(k * 1000).toFixed(1);
        svg += `<line class="grid" x1="${GCH.l}" x2="${W - GCH.r}" y1="${y}" y2="${y}"/>`;
        if (hasP) svg += `<text x="${GCH.l - 6}" y="${+y + 4}" text-anchor="end">${k}${k === pHi ? ' kW' : ''}</text>`;
      }
    }
    if (hasV) {
      const vStep = vHi - vLo > 40 ? 10 : 5;
      for (let x = vLo; x <= vHi; x += vStep) {
        const y = YV(x).toFixed(1);
        if (!hasP) svg += `<line class="grid" x1="${GCH.l}" x2="${W - GCH.r}" y1="${y}" y2="${y}"/>`;
        svg += `<text x="${W - GCH.r + 5}" y="${+y + 4}">${x}${x === vHi ? ' V' : ''}</text>`;
      }
    }
    // Time labels on round times: the smallest step that leaves ~48 px per "HH:MM".
    const pxPerMin = pw / ((t1 - t0) / 60000);
    const stepMin = [5, 10, 15, 30, 60, 120, 180, 240, 360].find((m) => m * pxPerMin >= 48) || 360;
    const d = new Date(t0);
    d.setHours(0, 0, 0, 0);
    while (d.getTime() < t0) d.setMinutes(d.getMinutes() + stepMin);
    for (; d.getTime() <= t1; d.setMinutes(d.getMinutes() + stepMin)) {
      const x = X(d.getTime());
      if (x < GCH.l + 12 || x > W - GCH.r - 12) continue;
      svg += `<line class="grid tick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${top}" y2="${top + ph}"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${GH - 6}" text-anchor="middle">${fmtHM(d)}</text>`;
    }

    // Strip row along the top: where the charger did not answer; restarts as a mark through the plot.
    svg += `<rect class="track" x="${GCH.l}" y="${GCH.t}" width="${pw}" height="${G_STRIP_H}" rx="1" opacity="0.6"/>`;
    if (this._config.status && !this._off.has('drop')) {
      for (const [a, b] of this._drops(hist, t0, t1)) {
        const xa = X(a);
        svg += `<rect x="${xa.toFixed(1)}" y="${GCH.t}" width="${Math.max(X(b) - xa, 1.5).toFixed(1)}" height="${G_STRIP_H}" fill="${G_DROP_COLOR}"/>`;
      }
    }
    if (this._config.last_restart && !this._off.has('restart')) {
      for (const t of (hist.restarts || []).filter((x) => x >= t0 && x <= t1)) {
        const x = X(t).toFixed(1);
        svg += `<line x1="${x}" x2="${x}" y1="${GCH.t}" y2="${top + ph}" stroke="${G_RESTART_COLOR}" stroke-width="1.5" stroke-dasharray="3 3"/>`;
        svg += `<rect x="${(+x - 2).toFixed(1)}" y="${GCH.t - 1}" width="4" height="${G_STRIP_H + 2}" rx="1" fill="${G_RESTART_COLOR}"/>`;
      }
    }

    // Lines, lightly smoothed (~1 min, more on a long session): the charger reports every 5 s and the
    // raw lines are a thick zig-zag. The values under the cursor use the raw data.
    const end = Math.min(t1, Date.now());
    const stepMs = Math.max(5000, (t1 - t0) / pw);
    const marks = [];
    for (const s of visible) {
      const y = s.axis === 'p' ? YP : YV;
      const raw = s.axis === 'v' ? data[s.key].map(([t, x]) => [t, x != null && x > 100 ? x : null]) : data[s.key];
      const sm = gSmooth(raw, t0, end, stepMs, Math.max(60000, 3 * stepMs));
      const dash = s.dash ? ' stroke-dasharray="6 3"' : '';
      svg += `<path d="${gPath(sm, X, y, stepMs * 1.5)}" fill="none" stroke="${s.color}" stroke-width="1.6" stroke-linejoin="round"${dash}/>`;
      marks.push({ sm, raw, y, col: s.color, fmt: s.axis === 'p' ? (w) => `${(w / 1000).toFixed(2)} kW` : (x) => `${x.toFixed(0)} V` });
    }
    this._marksData = this._big ? { marks, bottom: top + ph + 4 } : null;
    svg += `<line class="cursor" id="cursor" x1="0" x2="0" y1="${GCH.t}" y2="${top + ph}" visibility="hidden"/>`;
    svg += '<g class="mk" id="mk"></g>';
    const pillW = this._big ? 44 : 38;
    svg += `<g class="curtime" id="curtime" visibility="hidden"><rect y="${GH - 18}" width="${pillW}" height="16" rx="4"/><text y="${GH - 6}" text-anchor="middle"></text></g>`;
    const chart = this._el('chart');
    chart.setAttribute('viewBox', `0 0 ${W} ${GH}`);
    chart.innerHTML = svg;
    this._mkHtml = null;
    this._summary(v, hist);
    this._showPoint();
  }

  // Runs where the charger did not answer, clipped to [t0, t1]: [[start, end], ...].
  _drops(hist, t0, t1) {
    const out = [];
    const pts = hist.status || [];
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][1]) continue;
      let j = i;
      while (j + 1 < pts.length && !pts[j + 1][1]) j++;
      const a = Math.max(t0, pts[i][0]);
      const b = Math.min(t1, j + 1 < pts.length ? pts[j + 1][0] : Math.min(t1, Date.now()));
      if (b > a) out.push([a, b]);
      i = j;
    }
    return out;
  }

  // Under the chart: how long, how much energy (from the charger power), drops and restarts in the session.
  _summary(v, hist) {
    const s = v.session;
    const a = s ? s.start : v.t0;
    const b = s ? (s.ongoing ? Date.now() : s.end) : Math.min(v.t1, Date.now());
    let kwh = null;
    const pts = hist.charger_power || [];
    let chargingMs = 0;
    if ((s || v.hours) && pts.length) {
      kwh = 0;
      for (let i = Math.max(0, gIdxAt(pts, a)); i < pts.length && pts[i][0] < b; i++) {
        const w = pts[i][1];
        if (w == null) continue;
        const x0 = Math.max(a, pts[i][0]);
        const x1 = Math.min(b, i + 1 < pts.length ? pts[i + 1][0] : b);
        if (x1 > x0) kwh += (w * (x1 - x0)) / 3600000 / 1000;
        if (x1 > x0 && w > DEFAULTS.charging_power) chargingMs += x1 - x0;
      }
    }
    const drops = this._config.status ? this._drops(hist, a, b) : null;
    const ms = drops ? drops.reduce((x, [p, q]) => x + q - p, 0) : 0;
    const restarts = this._config.last_restart ? (hist.restarts || []).filter((t) => t >= a && t <= b).length : null;
    const tile = (k, val, bad = false) => `<div class="st${bad ? ' bad' : ''}"><div class="k">${k}</div><div class="v">${val}</div></div>`;
    const html =
      // Hours: how long it charged inside the window (the window itself is in the date line).
      (v.hours ? tile('Заряджала', kwh == null ? '—' : fmtDur(chargingMs)) : tile('Тривалість', s ? fmtDur(b - a) : '—')) +
      tile('Енергія', kwh == null ? '—' : `≈ ${kwh.toFixed(1)} kWh`) +
      tile('Обриви зв’язку', drops == null ? '—' : drops.length ? `${drops.length} × · ${ms < 60000 ? `${Math.round(ms / 1000)} с` : fmtDur(ms)}` : 'Немає', !!(drops && drops.length)) +
      tile('Перезапуски', restarts == null ? '—' : String(restarts), !!restarts);
    if (html !== this._sumHtml) {
      this._sumHtml = html;
      this._el('psum').innerHTML = html; // numbers and our own words only
    }
  }

  // Cursor x → time. Vertical scrolling still works (touch-action: pan-y).
  _pick(e) {
    if (!this._geo) return;
    const r = this._el('chart').getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * this._geo.w;
    const f = Math.min(Math.max((vx - GCH.l) / this._geo.pw, 0), 1);
    this._selT = this._geo.t0 + f * (this._geo.t1 - this._geo.t0);
    this._showPoint();
  }

  // Values at the picked moment (or now / the session end) above the chart.
  _showPoint() {
    const hist = this._hist;
    const g = this._geo;
    if (!hist || !g) return;
    const sel = this._selT;
    const t = sel != null ? sel : g.live ? Date.now() : Math.min(g.t1, (this._view()?.session?.end ?? g.t1)) - 1;
    const cursor = this._el('cursor');
    const ct = this._el('curtime');
    const x = sel == null ? null : GCH.l + ((sel - g.t0) / (g.t1 - g.t0)) * g.pw;
    if (cursor && ct) {
      if (sel == null) {
        cursor.setAttribute('visibility', 'hidden');
        ct.setAttribute('visibility', 'hidden');
      } else {
        cursor.setAttribute('x1', x.toFixed(1));
        cursor.setAttribute('x2', x.toFixed(1));
        cursor.setAttribute('visibility', 'visible');
        const half = this._big ? 22 : 19;
        const cx = Math.min(Math.max(x, GCH.l + half), g.w - GCH.r - half);
        ct.querySelector('rect').setAttribute('x', (cx - half).toFixed(1));
        const txt = ct.querySelector('text');
        txt.setAttribute('x', cx.toFixed(1));
        txt.textContent = fmtHM(new Date(sel));
        ct.setAttribute('visibility', 'visible');
      }
    }
    this._setText('ptime', sel != null ? fmtHM(new Date(sel)) : g.live ? 'Зараз' : fmtHM(new Date(t + 1)));
    const mk = this._el('mk');
    if (mk) {
      const md = this._marksData;
      const html = sel == null || !md ? '' : gMarksSvg(md.marks, sel, x, g.w, md.bottom);
      if (html !== this._mkHtml) {
        this._mkHtml = html;
        mk.innerHTML = html;
      }
    }
    const off = (k) => (this._off.has(k) ? ' off' : '');
    const item = (k, key, val) => `<div data-line="${k}" class="${off(k)}" tabindex="0" role="button"><span>${key}</span><b>${val}</b></div>`;
    let html = '';
    for (const s of G_SERIES) {
      if (!this._config[s.key]) continue;
      const val = gValueAt(hist[s.key], t);
      const txt = val == null ? '—' : s.axis === 'p' ? fmtW(val) : `${val.toFixed(1)} V`;
      html += item(s.key, `<i class="${s.dash ? 'dash' : ''}" style="color:${s.color}"></i>${s.label.replace(' ', ' <br>')}`, txt);
    }
    if (this._config.status) {
      const ok = gValueAt(hist.status, t);
      // The strip's key: is the charger answering at this moment.
      html += item('drop', `<i class="strip" style="background:${G_DROP_COLOR}"></i>Зв’язок`, ok == null ? '—' : ok ? 'Є' : `<span style="color:${G_DROP_COLOR}">Немає</span>`);
    }
    if (this._config.last_restart) {
      const n = (hist.restarts || []).filter((x) => x >= g.t0 && x <= g.t1).length;
      html += item('restart', `<i class="strip" style="background:${G_RESTART_COLOR}"></i>Перезапуск`, String(n));
    }
    if (html !== this._pinfoHtml) {
      this._pinfoHtml = html;
      this._el('pinfo').innerHTML = html; // our own labels and numbers only
    }
  }
}

// ---------- log card ----------

const LOG_DEFAULTS = {
  title: 'Журнал зарядки',
  status: 'sensor.electros_status',
  last_event: 'sensor.electros_last_event',
  last_restart: 'sensor.electros_last_restart',
  last_command: 'sensor.electros_last_command',
  hours: 48,    // modes, charger events and commands: how far back
  days: 10,     // errors (restarts, long drops, failed commands, error events): the recorder's default 10 days
  max_items: 60,
  filter: 'all',
};
const LOG_FILTERS = [
  { key: 'all', label: 'Усе' },
  { key: 'modes', label: 'Режими' },
  { key: 'events', label: 'Події' },
  { key: 'commands', label: 'Команди' },
  { key: 'errors', label: 'Помилки' },
];
const LOG_MIN_MS = 60 * 1000; // shorter steps (a missed poll, a status flicker) are left out of the modes
const LOG_REFETCH_MS = 30 * 60 * 1000;
// Colours of the charger statuses (state texts of the fork's status sensor, see STATUS_TEXT in its const.py).
const LOG_STATUS = {
  'Очікування авто': { color: '#9e9e9e' },
  'Авто підключено': { color: COLORS.battery },
  'Заряджає': { color: COLORS.car },
  'Зарядку заблоковано': { color: COLORS.night },
  'Офлайн': { color: '#9e9e9e' },
  'Помилка зарядки': { color: COLORS.warn, bad: true },
  'Низька напруга мережі': { color: COLORS.warn, bad: true },
  "Помилка зв'язку": { color: COLORS.warn, bad: true },
  'Витік струму': { color: COLORS.warn, bad: true },
};
// Charger event codes (fork EVENT_TEXT). These repeat the status line or the restart line, so «Усе»
// leaves them out (they stay under «Події»): 0-2, 4 = statuses; 23-25 = the start-up after a restart.
const LOG_EVENT_DUP = new Set(['0', '1', '2', '4', '23', '24', '25']);
const LOG_EVENT_BAD = new Set(['3', '5', '6', '16', '32', '64']);

const LOG_STYLES = `
  :host { display: block; height: 100%; }
  ha-card { display: block; height: 100%; box-sizing: border-box; padding: 16px; container-type: inline-size; color: var(--primary-text-color); }
  .lwrap { display: flex; flex-direction: column; height: 100%; }
  .title { font-size: 1.15rem; font-weight: 600; margin-bottom: 10px; }
  .title:empty { display: none; }
  .filters { display: flex; gap: 4px; margin-bottom: 8px; }
  .filters button { flex: 1 1 auto; min-width: 0; white-space: nowrap; font: inherit; font-size: 0.78rem; padding: 4px 2px; border-radius: 8px; cursor: pointer; border: 1px solid var(--divider-color, #ddd); background: none; color: var(--primary-text-color); }
  /* A phone-narrow card: smaller words, so all five fit whole («Команди», not «Кома…»). */
  @container (max-width: 340px) { .filters { gap: 3px; } .filters button { font-size: 0.7rem; padding: 4px 1px; } }
  .filters button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  .filters button:focus-visible, .row:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
  /* The list fills the card and scrolls: next to other cards in one row it takes their height. */
  .log { flex: 1 1 0; min-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; margin: 0 -4px; }
  .day { font-size: 0.8rem; font-weight: 600; color: var(--secondary-text-color); padding: 8px 8px 2px; }
  .day:first-child { padding-top: 0; }
  .row { display: grid; grid-template-columns: auto auto 1fr auto; align-items: center; gap: 8px; padding: 5px 8px; font-size: 0.9rem; cursor: pointer; border-radius: 6px; }
  .row:hover { background: var(--secondary-background-color, rgba(127, 127, 127, 0.12)); }
  .row.now { background: var(--secondary-background-color, rgba(127, 127, 127, 0.12)); font-weight: 600; }
  .row i { width: 8px; height: 8px; border-radius: 2px; }
  /* Whole words on a phone: a long line wraps instead of ending with «…». */
  .row .txt { min-width: 0; overflow-wrap: break-word; }
  .row .txt small { color: var(--secondary-text-color); font-size: 0.8rem; font-weight: 400; }
  .row .d { font-size: 0.8rem; white-space: nowrap; color: var(--secondary-text-color); display: flex; --mdc-icon-size: 18px; }
  .row .num { font-variant-numeric: tabular-nums; }
  .row.ev i { border-radius: 50%; }
  .row.bad i { background: ${COLORS.warn}; border-radius: 50%; }
  .row.bad .d, .row.bad .txt small.e { color: ${COLORS.warn}; }
  .row .ok { color: ${COLORS.solar}; }
  .msg { padding: 8px; color: var(--secondary-text-color); }
`;

// Read-only log of the charger: its modes (status history: «Заряджає», «Зарядку заблоковано», «Немає
// зв'язку»), the charger's own event log (timer allow / forbid, errors), restarts and the commands HA
// sent, newest first and mixed by time. Short drops (missed polls) are counted on the mode they broke.
// A tap on a line opens that sensor's dialog.
class EvChargerLogCard extends HTMLElement {
  setConfig(config) {
    this._config = { ...LOG_DEFAULTS, ...config };
    const f = this._config.filter;
    this._filter = LOG_FILTERS.some((x) => x.key === f) ? f : 'all';
    this._raw = null;
    this._at = 0;
    this._drawnAt = 0;
    this._loading = false;
    this._error = false;
    this._seen = {};
    this._gen = (this._gen || 0) + 1;
    this._html = '';
    this._built = false;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._render();
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 4 };
  }

  static getStubConfig() {
    return {};
  }

  _render() {
    if (!this._built) this._build();
    // A new event, restart or command (rare): read the history again, at most every 15 s.
    let changed = false;
    for (const k of ['last_event', 'last_restart', 'last_command']) {
      const st = this._config[k] && this._hass.states[this._config[k]];
      const u = st ? st.last_updated : null;
      if (this._seen[k] !== undefined && u !== this._seen[k]) changed = true;
      this._seen[k] = u;
    }
    if (Date.now() - this._at > LOG_REFETCH_MS || (changed && Date.now() - this._at > 15000)) {
      this._load();
      return;
    }
    // Durations tick: redraw at most every 30 s, or at once when the status changed.
    if (this._appendLive() || Date.now() - this._drawnAt > 30000) this._draw();
  }

  _build() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      const open = (el) => {
        if (!el || !el.dataset.entity) return;
        this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: el.dataset.entity }, bubbles: true, composed: true }));
      };
      this.shadowRoot.addEventListener('click', (e) => {
        const f = e.target.closest('[data-filter]');
        if (f) {
          this._filter = f.dataset.filter;
          this._draw();
          return;
        }
        open(e.target.closest('[data-entity]'));
      });
      this.shadowRoot.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = e.target.closest('[data-entity]');
        if (!el) return;
        e.preventDefault();
        open(el);
      });
    }
    this.shadowRoot.innerHTML = `
      <style>${LOG_STYLES}</style>
      <ha-card>
        <div class="lwrap">
          <div class="title" id="title"></div>
          <div class="filters" id="filters">${LOG_FILTERS.map((x) => `<button data-filter="${x.key}">${x.label}</button>`).join('')}</div>
          <div class="log" id="log"><div class="msg">Завантаження історії…</div></div>
        </div>
      </ha-card>`;
    this.shadowRoot.getElementById('title').textContent = this._config.title || '';
    this._built = true;
  }

  async _load() {
    if (this._loading || !this._hass.callWS) return;
    this._loading = true;
    this._at = Date.now();
    const gen = this._gen;
    const c = this._config;
    const end = Date.now();
    const iso = (t) => new Date(t).toISOString();
    const hStart = end - Math.max(1, Number(c.hours) || 48) * 3600000;
    const dStart = Math.min(hStart, end - Math.max(1, Number(c.days) || 10) * 86400000);
    // Attributes and all changes for the event and command sensors: the same text again changes only
    // the attributes (event time, command sent_at).
    const hist = (id, start, attrs) => (id
      ? this._hass.callWS({
        type: 'history/history_during_period', start_time: iso(start), end_time: iso(end), entity_ids: [id],
        minimal_response: !attrs, no_attributes: !attrs, significant_changes_only: false,
      }).then((r) => r[id] || [])
      : Promise.resolve([]));
    try {
      const [status, events, restarts, commands] = await Promise.all([
        hist(c.status, dStart, false),
        hist(c.last_event, hStart, true),
        hist(c.last_restart, dStart, false),
        hist(c.last_command, dStart, true),
      ]);
      if (gen !== this._gen) return;
      const t = (x) => (x.lc || x.lu) * 1000;
      this._raw = { hStart, dStart, status: status.map((x) => [t(x), gBad(x.s) ? null : x.s]), events: [], restarts: [], commands: [] };
      // Events: one line per new (charger time, code); the same event seen again (a poll after a drop,
      // other attributes) is not repeated. The first row is the event before the window: skipped.
      let a = {};
      let lastKey = null;
      events.forEach((x, i) => {
        if (x.a) a = x.a; // compressed states may leave out unchanged attributes
        if (gBad(x.s) || a.code == null) return;
        const key = `${a.time}|${a.code}`;
        if (key === lastKey) return;
        lastKey = key;
        if (i === 0 && x.lu * 1000 <= hStart + 1000) return;
        this._raw.events.push({ t: x.lu * 1000, text: x.s, code: String(a.code) });
      });
      const rs = new Set();
      for (const x of restarts) {
        const v = Date.parse(x.s);
        if (Number.isFinite(v) && v >= dStart && !rs.has(v)) {
          rs.add(v);
          this._raw.restarts.push({ t: v });
        }
      }
      a = {};
      const seenCmd = new Set();
      for (const x of commands) {
        if (x.a) a = x.a;
        const sent = Date.parse(a.sent_at);
        if (gBad(x.s) || !Number.isFinite(sent) || sent < dStart || seenCmd.has(sent)) continue;
        seenCmd.add(sent);
        this._raw.commands.push({ t: sent, text: x.s, delivered: a.delivered !== false });
      }
      this._error = false;
    } catch (err) {
      if (gen !== this._gen) return;
      console.warn(`${LOG_ELEMENT}: history`, err);
      this._error = true;
    } finally {
      if (gen === this._gen) {
        this._loading = false;
        this._draw();
      }
    }
  }

  // New status states between full loads. True if something was added.
  _appendLive() {
    if (!this._raw || !this._config.status) return false;
    const st = this._hass.states[this._config.status];
    if (!st) return false;
    const t = Date.parse(st.last_changed);
    const pts = this._raw.status;
    const last = pts[pts.length - 1];
    if (!Number.isFinite(t) || (last && t <= last[0])) return false;
    pts.push([t, gBad(st.state) ? null : st.state]);
    return true;
  }

  // Runs of the same status. Steps shorter than LOG_MIN_MS are dropped; a short «no answer» step is
  // counted as a drop on the run it broke, so the night with 90 missed polls stays one line.
  _modeEntries() {
    const steps = [];
    for (const [t, text] of this._raw.status) {
      const last = steps[steps.length - 1];
      if (last && last.text === text) continue;
      steps.push({ t, text });
    }
    const out = [];
    steps.forEach((s, i) => {
      const next = steps[i + 1];
      const short = next && next.t - s.t < LOG_MIN_MS;
      const last = out[out.length - 1];
      if (short) {
        if (s.text == null && last) last.drops++;
        return;
      }
      if (last && last.text === s.text) return;
      out.push({ t: s.t, text: s.text, drops: 0 });
    });
    const now = Date.now();
    return out.map((r, i) => {
      const info = r.text == null ? { color: COLORS.warn, bad: true } : LOG_STATUS[r.text] || { color: '#9e9e9e' };
      return {
        kind: 'mode',
        ...r,
        color: info.color,
        bad: !!info.bad,
        current: i + 1 === out.length,
        dur: (i + 1 < out.length ? out[i + 1].t : now) - r.t,
        clipped: i === 0 && r.t <= this._raw.dStart + 1000, // the state at the window start began earlier
      };
    });
  }

  _entries() {
    const f = this._filter;
    const h = this._raw.hStart;
    const list = [];
    if (this._config.status && f !== 'events' && f !== 'commands') {
      for (const m of this._modeEntries()) {
        // Errors reach back `days`; everything else `hours`.
        if (f === 'errors' ? m.bad : m.t >= h || m.current || (f === 'all' && m.bad)) list.push(m);
      }
    }
    if (f === 'all' || f === 'events' || f === 'errors') {
      for (const e of this._raw.events) {
        const bad = LOG_EVENT_BAD.has(e.code);
        if (f === 'errors' ? bad : f === 'events' || bad || !LOG_EVENT_DUP.has(e.code)) list.push({ kind: 'event', ...e, bad });
      }
    }
    if (f === 'all' || f === 'errors') for (const r of this._raw.restarts) list.push({ kind: 'restart', ...r, bad: true });
    if (f === 'all' || f === 'commands' || f === 'errors') {
      for (const c of this._raw.commands) {
        if (f === 'errors' ? !c.delivered : f === 'commands' || c.t >= h || !c.delivered) list.push({ kind: 'command', ...c, bad: !c.delivered });
      }
    }
    // Newest first; at the same moment a restart / command / event above the mode it came in.
    return list.sort((x, y) => y.t - x.t || (x.kind === 'mode' ? 1 : -1)).slice(0, Math.max(1, Number(this._config.max_items) || 60));
  }

  _draw() {
    this._drawnAt = Date.now();
    for (const b of this.shadowRoot.querySelectorAll('[data-filter]')) {
      const on = b.dataset.filter === this._filter;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
    }
    let html;
    if (!this._raw) {
      html = `<div class="msg">${this._error ? 'Історія недоступна' : 'Завантаження історії…'}</div>`;
    } else {
      const list = this._entries();
      if (!list.length) {
        html = `<div class="msg">${this._filter === 'errors' ? 'Помилок за цей час немає' : 'Немає даних за цей час'}</div>`;
      } else {
        let day = '';
        html = '';
        for (const e of list) {
          const d = this._dayLabel(e.t);
          if (d !== day) {
            html += `<div class="day">${d}</div>`;
            day = d;
          }
          html += this._row(e);
        }
      }
    }
    if (html !== this._html) {
      this._html = html;
      this.shadowRoot.getElementById('log').innerHTML = html;
    }
  }

  _dayLabel(t) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = new Date(t);
    day.setHours(0, 0, 0, 0);
    const diff = Math.round((today - day) / 86400000);
    return diff === 0 ? 'Сьогодні' : diff === 1 ? 'Вчора' : `${fmtDM(day)}`;
  }

  // One line: time, colour mark, text, duration or icon. Texts come from HA states: escaped.
  _row(e) {
    const c = this._config;
    const time = fmtHM(new Date(e.t));
    const open = (id) => `data-entity="${gEsc(id)}" tabindex="0" role="button"`;
    const icon = (name, cls = '') => `<span class="d${cls}"><ha-icon icon="${name}"></ha-icon></span>`;
    if (e.kind === 'mode') {
      const text = e.text == null ? 'Немає зв’язку із зарядкою' : e.text;
      const drops = e.drops ? ` <small class="e">· ${e.drops} ${plural(e.drops, 'обрив', 'обриви', 'обривів')}</small>` : '';
      // The current mode is the highlighted row: its duration needs no «триває», which left no room for the text on a phone.
      const dur = e.dur < LOG_MIN_MS ? '<1 хв' : fmtDur(e.dur);
      return `<div class="row${e.current ? ' now' : ''}${e.bad ? ' bad' : ''}" ${open(c.status)}>` +
        `<span class="num">${e.clipped ? '≤ ' : ''}${time}</span><i style="background:${e.color}"></i>` +
        `<span class="txt${e.drops ? ' wrap' : ''}">${gEsc(text)}${drops}</span><span class="d num">${dur}</span></div>`;
    }
    if (e.kind === 'restart') {
      return `<div class="row bad" ${open(c.last_restart)}><span class="num">${time}</span><i></i>` +
        `<span class="txt">Перезапуск зарядки</span>${icon('mdi:restart-alert')}</div>`;
    }
    if (e.kind === 'command') {
      return `<div class="row ev${e.bad ? ' bad' : ''}" ${open(c.last_command)}><span class="num">${time}</span><i style="background:var(--primary-color)"></i>` +
        `<span class="txt"><small>HA:</small> ${gEsc(e.text)}${e.bad ? ' <small class="e">— не дійшла</small>' : ''}</span>` +
        `${e.bad ? icon('mdi:close-circle') : icon('mdi:check', ' ok')}</div>`;
    }
    const col = e.code === '20' ? COLORS.solar : e.code === '21' ? COLORS.night : 'var(--secondary-text-color)';
    return `<div class="row ev${e.bad ? ' bad' : ''}" ${open(c.last_event)}><span class="num">${time}</span><i style="background:${col}"></i>` +
      `<span class="txt"><small>Зарядка:</small> ${gEsc(e.text)}</span>${e.bad ? icon('mdi:alert-circle') : '<span></span>'}</div>`;
  }
}

if (!customElements.get(ELEMENT)) {
  customElements.define(ELEMENT, EvChargerCard);
}
if (!customElements.get(GRAPH_ELEMENT)) {
  customElements.define(GRAPH_ELEMENT, EvChargerGraphCard);
}
if (!customElements.get(LOG_ELEMENT)) {
  customElements.define(LOG_ELEMENT, EvChargerLogCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: ELEMENT,
  name: 'EV Charger Card',
  description: 'ElectroS EV charger: state, source of power now, start / stop, current, charging by the charger timer, hold home battery, kWh and UAH by source per session / day / month / year (view: all | charge | money)',
});
window.customCards.push({
  type: GRAPH_ELEMENT,
  name: 'EV Charger Graph Card',
  description: 'Power and voltage of the charger and of the inverter phase L3 per charging session, with the times the charger did not answer and its restarts',
});
window.customCards.push({
  type: LOG_ELEMENT,
  name: 'EV Charger Log Card',
  description: 'Charger modes, its own events, restarts and the commands HA sent, newest first; errors in red',
});

console.info(`%c ${ELEMENT} ${CARD_VERSION} `, 'background:#f5b400;color:#000;border-radius:3px');
