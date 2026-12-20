// Data model: loading, urgency index, map layers, recommendations, simulator.
// Every number shown in the UI is computed here from open data; estimates are marked as such.

import { nInt, n1, nK } from './i18n.js';
// numbers follow the interface language (i18n.js): 1 234,5 in Russian and Uzbek, 1,234.5 in English
export const fmtInt = nInt;
export const fmt1 = n1;
export const fmtK = nK;

// Adjustable planning norms. Defaults are assumptions, shown and editable in the UI.
export const SETTINGS = {
  schoolSize: 1200,      // places in one typical new school
  kgSize: 250,           // places in one typical new kindergarten
  kgTarget: 0.8,         // target share of children 3-6 in kindergarten
  occupancy: 0.85,       // share of new apartments that are occupied
  perApt: 4.0,           // residents per occupied apartment
  kwPerApt: 1.5,         // electric load per apartment, kW (norm, adjustable)
  green: 100,            // school load, % of first-shift places: up to this = green
  yellow: 130,           // up to this = yellow (approve with conditions)
  baseYear: 2026,
};

// Single-hue sequential ramp (vermilion) on paper, light -> dark: darker = worse.
export const RAMP = ['#f5e3d8', '#efc3ac', '#e59a7b', '#d9704f', '#c24b2c', '#8f2f17'];
export const NODATA = '#e2ddd1';
// Agricultural census layers: one green hue, light -> dark: darker = more.
export const AGRO_RAMP = ['#eef1e0', '#d5dfb8', '#b2c68a', '#89a85f', '#5f873d', '#3a6122'];

export function kinderNeed(d, year = 2030, S = SETTINGS) {
  const kids = year >= 2030 ? d.kids_3_6_2030 : d.kids_3_6 + (d.kids_3_6_2030 - d.kids_3_6) * (year - S.baseYear) / (2030 - S.baseYear);
  return kids * S.kgTarget;
}
export function kinderHave(d) { return d.preschool_places ?? d.preschool_attendees; }
export function kinderGap(d, year = 2030, S = SETTINGS) { return Math.max(0, kinderNeed(d, year, S) - kinderHave(d)); }
export function kinderGapPct(d) {
  if (!d.kids_3_6_2030) return null;
  const need = kinderNeed(d); return need ? 100 * kinderGap(d) / need : null;
}
export function studentsIn(d, year, S = SETTINGS) {
  if (d.students == null) return null;
  const t = Math.min(1, Math.max(0, (year - S.baseYear) / (2030 - S.baseYear)));
  return d.students + (d.students_2030 - d.students) * t;
}

export const COMPONENTS = [
  { key: 'school', label: 'Школы: загрузка к 2030', w: 35, get: d => d.school_load_2030 },
  { key: 'kinder', label: 'Детсады: нехватка мест к 2030', w: 20, get: kinderGapPct },
  { key: 'health', label: 'Поликлиники: жителей на одну', w: 15, get: d => d.health_gap ?? null, optional: true },
  { key: 'growth', label: 'Рост населения', w: 15, get: d => d.growth_pct ?? (d.school_age ? 100 * (d.school_age_2030 / d.school_age - 1) : null) },
  { key: 'gas', label: 'Газ и отопление в жилье', w: 15, get: d => d.gas_2024 == null ? null : 100 - (d.gas_2024 + (d.heating_2025 ?? d.gas_2024)) / 2 },
];

export const LAYERS = {
  index: { label: 'Индекс срочности', get: d => d._index, fmt: v => Math.round(v) + ' из 100',
    note: 'Сумма показателей с весами; веса меняются справа. Выше — срочнее.' },
  school: { label: 'Школы: учатся во второй смене', get: d => d.shift2plus_pct, fmt: v => fmt1(v) + '%',
    note: 'Доля учеников не в первой смене. 11 136 школ, data.egov.uz' },
  school2030: { label: 'Школы: загрузка к 2030', get: d => d.school_load_2030, fmt: v => Math.round(v) + '%',
    note: 'Ученики в 2030 (по возрастам переписи) к местам первой смены' },
  kinder: { label: 'Детсады: нехватка мест к 2030', get: kinderGapPct, fmt: v => Math.round(v) + '%',
    note: 'Не хватает до охвата 80% детей 3–6 лет. Ходят сейчас — перепись 2026' },
  gas: { label: 'Газ: жильё без сетевого газа', get: d => d.gas_2024 == null ? null : 100 - d.gas_2024, fmt: v => fmt1(v) + '%',
    note: 'Доля квартир и домов без природного газа, 2024 (SIAT 1243)' },
  health: { label: 'Поликлиники: жителей на одну', get: d => d.people_per_primary, fmt: v => fmtInt(v) + ' чел.',
    note: 'Семейные поликлиники, пункты и ЦМП, реестр Минздрава 2026; жители — перепись' },
  growth: { label: 'Рост населения, % в год', get: d => d.growth_pct, fmt: v => fmt1(v) + '%',
    note: 'Средний темп за последние 3–5 лет, SIAT (пересчёт на перепись)' },
  housing: { label: 'Стройка: ввод жилья 2021–2025', get: d => d.housing_m2_per_person_5y, fmt: v => fmt1(v) + ' м² на жителя',
    note: 'Введено жилья за 5 лет на одного жителя, SIAT 4549' },
  census_gap: { label: 'Перепись против учёта Минздрава', get: d => d.census_vs_moh_pct, fmt: v => (v > 0 ? '+' : '') + fmt1(v) + '%',
    note: 'Насколько перепись насчитала больше жителей, чем учитывает реестр Минздрава 2026. Часть расхождений — смена границ районов' },
  migration: { label: 'Трудовая миграция', get: d => d.absent_work_per_1000, fmt: v => Math.round(v) + ' на 1000',
    note: 'Временно отсутствуют по работе, на 1000 жителей. Перепись 2026' },
};

// --- agricultural census 2026 (field `agro`): land and crops for 2025, livestock on 15 January 2026
const sotka = (ha, people) => (people ? 100 * ha / people : null);           // 1 hectare = 100 sotka
const sum = o => Object.values(o || {}).reduce((a, v) => a + (v || 0), 0);
export const ruralPop = d => d.pop * (1 - (d.pop_urban_pct ?? 0) / 100);
export const sownHa = d => (d.agro ? sum(d.agro.crops) : null);
const agro = (label, get, fmt, note) => ({ group: 'agro', ramp: AGRO_RAMP, more: true, label, fmt, note, get: d => (d.agro ? get(d) : null) });
Object.assign(LAYERS, {
  agro_cattle: agro('Скот: голов КРС на 100 жителей', d => 100 * d.agro.stock.cattle / d.pop, v => fmt1(v),
    'Крупный рогатый скот всех хозяйств на 15.01.2026, на 100 жителей по переписи'),
  agro_hh_share: agro('Скот у семей: доля хозяйств населения', d => (d.agro.stock.cattle >= 5000 ? 100 * d.agro.hh.cattle / d.agro.stock.cattle : null), v => fmt1(v) + '%',
    'Доля дехканских и приусадебных хозяйств в поголовье КРС. Города и районы, где скота меньше 5 000 голов, не показаны'),
  agro_sown: agro('Посевы: соток на жителя', d => sotka(sownHa(d), d.pop), v => fmt1(v) + ' сот.',
    'Посевная площадь всех хозяйств в 2025 году на одного жителя'),
  agro_hh_land: agro('Огороды: соток на сельского жителя', d => (ruralPop(d) >= 2000 ? sotka(d.agro.hh.sown, ruralPop(d)) : null), v => fmt1(v) + ' сот.',
    'Посевы дехканских и приусадебных хозяйств на одного сельского жителя. Города без села не показаны'),
  agro_orchard: agro('Сады и виноградники: соток на жителя', d => sotka((d.agro.trees.fruit || 0) + (d.agro.trees.grapes || 0), d.pop), v => fmt1(v) + ' сот.',
    'Плодово-ягодные насаждения и виноградники всех хозяйств на одного жителя'),
  agro_sheep: agro('Овцы и козы на 100 жителей', d => 100 * d.agro.stock.sheep / d.pop, v => fmt1(v),
    'Овцы и козы всех хозяйств на 15.01.2026, на 100 жителей по переписи'),
});

export function percentileRanks(vals) {
  const idx = vals.map((v, i) => [v, i]).filter(x => x[0] != null && !isNaN(x[0])).sort((a, b) => a[0] - b[0]);
  const out = new Array(vals.length).fill(null); const n = idx.length;
  let i = 0;
  while (i < n) { // average rank for ties
    let j = i; while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const pr = n > 1 ? ((i + j) / 2) / (n - 1) : 0.5;
    for (let k = i; k <= j; k++) out[idx[k][1]] = pr;
    i = j + 1;
  }
  return out;
}

export function computeIndex(districts, weights) {
  const comps = COMPONENTS.filter(c => !c.optional || districts.some(d => c.get(d) != null));
  const pr = {};
  for (const c of comps) pr[c.key] = percentileRanks(districts.map(c.get));
  districts.forEach((d, i) => {
    let s = 0, w = 0; d._comp = {};
    for (const c of comps) {
      const p = pr[c.key][i]; if (p == null) continue;
      d._comp[c.key] = p * 100; const wi = weights[c.key] ?? c.w; s += wi * p; w += wi;
    }
    d._index = w ? 100 * s / w : null;
  });
  const order = districts.filter(d => d._index != null).sort((a, b) => b._index - a._index);
  order.forEach((d, i) => d._rank = i + 1);
  return comps;
}

export function quantileBreaks(vals, k = RAMP.length) {
  const v = vals.filter(x => x != null && !isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return [];
  const br = []; for (let i = 1; i < k; i++) br.push(v[Math.floor(i * v.length / k)]);
  return br;
}
export function colorFor(v, breaks, ramp = RAMP) {
  if (v == null || isNaN(v)) return NODATA;
  let i = 0; while (i < breaks.length && v >= breaks[i]) i++;
  return ramp[i];
}

export function priority(d) {
  if (d._rank == null) return { label: 'нет данных', color: NODATA };
  if (d._rank <= 30) return { label: 'Приоритет: высокий', color: 'var(--critical)', icon: '!' };
  if (d._rank <= 100) return { label: 'Приоритет: средний', color: 'var(--warning)', icon: '•' };
  return { label: 'Приоритет: низкий', color: 'var(--good)', icon: '✓' };
}

export function recommendations(d, nat, S = SETTINGS) {
  const r = [];
  if (d.seat_gap_2030 > 0) {
    const n = Math.ceil(d.seat_gap_2030 / S.schoolSize);
    r.push({ hot: d.school_load_2030 > S.yellow, title: `Школы: ≈ ${fmtInt(d.seat_gap_2030)} мест до учёбы в одну смену к 2030 году`,
      text: `Это ≈ ${n} ${plural(n, 'школа', 'школы', 'школ')} по ${fmtInt(S.schoolSize)} мест. Сейчас во второй смене учатся ${fmt1(d.shift2plus_pct)}% школьников (${fmtInt(d.seat_gap_now)} чел.).` });
  }
  const kg = kinderGap(d, 2030, S);
  if (kg > 50) {
    const n = Math.ceil(kg / S.kgSize);
    r.push({ hot: kinderGapPct(d) > 25, title: `Детские сады: ≈ ${fmtInt(kg)} мест до охвата ${Math.round(S.kgTarget * 100)}% к 2030 году`,
      text: `Это ≈ ${n} ${plural(n, 'сад', 'сада', 'садов')} по ${S.kgSize} мест. Сейчас ходят ${fmtInt(d.preschool_attendees)} детей, детей 3–6 лет ≈ ${fmtInt(d.kids_3_6)}.` });
  }
  if (d.people_per_primary && nat.primaryMedian && d.people_per_primary > 1.4 * nat.primaryMedian) {
    r.push({ hot: d.people_per_primary > 2 * nat.primaryMedian, title: `Поликлиники: ${fmtInt(d.people_per_primary)} жителей на одну`,
      text: `Медиана по районам — ${fmtInt(nat.primaryMedian)}. Чтобы выйти на медиану, нужно ещё ≈ ${fmtInt(Math.ceil(d.pop / nat.primaryMedian - d.primary_care))} семейных поликлиник или пунктов (сейчас ${fmtInt(d.primary_care)}).` });
  }
  if (d.census_vs_moh_pct != null && d.census_vs_moh_pct > 15) {
    r.push({ hot: true, title: `Перепись: жителей на ${fmt1(d.census_vs_moh_pct)}% больше, чем в учёте Минздрава`,
      text: `Реестр Минздрава считает ${fmtInt(d.moh_pop)} жителей, перепись — ${fmtInt(d.pop)} (+${fmtInt(d.pop - d.moh_pop)}). Нормативы поликлиник и врачей стоит пересчитать на данные переписи. Проверить, не менялись ли границы района.` });
  }
  if (d.growth_pct != null && d.growth_pct > 3 && d.demo_last) {
    const dl = d.demo_last, mig = dl.net_migration ?? 0, nat_ = dl.natural_increase ?? 0;
    r.push({ hot: d.growth_pct > 5, title: `Население растёт на ${fmt1(d.growth_pct)}% в год`,
      text: `В ${dl.year} году: рождений минус смертей +${fmtInt(nat_)}, переехали ${mig >= 0 ? '+' : ''}${fmtInt(mig)}. ${mig > nat_ ? 'Рост в основном за счёт переезда — новостройки обгоняют школы и поликлиники.' : 'Рост в основном за счёт рождаемости.'}` });
  }
  if (d.gas_2024 != null && d.gas_2024 < 60) {
    r.push({ hot: d.gas_2024 < 25, title: `Газ: ${fmt1(100 - d.gas_2024)}% жилья без сетевого газа`,
      text: `Это ≈ ${fmtK(d.no_gas_people)} человек (оценка). ${d.gas_2010 != null ? `В 2010 году газ был в ${fmt1(d.gas_2010)}% жилья. ` : ''}Варианты: газификация, сжиженный газ, солнечные коллекторы, тепловые насосы.` });
  }
  if (d.absent_work_per_1000 != null && nat.migrationMedian && d.absent_work_per_1000 > 1.5 * nat.migrationMedian) {
    r.push({ hot: false, title: `Трудовая миграция: ${Math.round(d.absent_work_per_1000)} на 1000 жителей уехали на заработки`,
      text: `В ${fmt1(d.absent_work_per_1000 / nat.migrationMedian)} раза выше медианы по районам. Семьи без кормильца — адресная поддержка через махаллю (${fmtInt(d.mahallas)} махаллей).` });
  }
  if (!r.length) r.push({ hot: false, low: true, title: 'Острого дефицита по открытым данным не видно', text: 'Район можно использовать как ориентир для соседей.' });
  return r;
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

export function simulate(d, inp, S = SETTINGS) {
  const residents = inp.apts * S.occupancy * S.perApt;
  const newSchool = residents * (d.share_7_17 ?? 0.195);
  const newKids = residents * (d.share_3_6 ?? 0.086);
  const newKg = newKids * S.kgTarget;
  const baseStudents = studentsIn(d, inp.year, S);
  const seats = (d.shift1 ?? 0) + (inp.schoolSeats || 0);
  const loadBefore = d.shift1 ? 100 * baseStudents / d.shift1 : null;
  const loadAfter = seats ? 100 * (baseStudents + newSchool) / seats : null;
  const kgNeedBase = kinderNeed(d, inp.year, S);
  const kgHave = kinderHave(d) + (inp.kgSeats || 0);
  const kgGapAfter = Math.max(0, kgNeedBase + newKg - kgHave);
  const mw = inp.apts * S.kwPerApt / 1000;
  const ownSchool = (inp.schoolSeats || 0) >= newSchool;
  const ownKg = (inp.kgSeats || 0) >= newKg;
  const conditions = [];
  if (!ownSchool && loadAfter > S.green) conditions.push(`школа на ${fmtInt(Math.ceil(newSchool / 50) * 50)} мест в составе ЖК`);
  if (!ownKg && kgGapAfter > 0) conditions.push(`детский сад на ${fmtInt(Math.ceil(newKg / 10) * 10)} мест`);
  let level;
  if (loadAfter <= S.green && kgGapAfter <= 0) level = 'green';
  else if (loadAfter <= S.yellow || (ownSchool && (ownKg || kgGapAfter <= 0))) level = conditions.length ? 'yellow' : 'green';
  else level = 'red';
  if (level === 'yellow' && !conditions.length) level = 'green';
  return { residents, newSchool, newKids, newKg, baseStudents, loadBefore, loadAfter, kgGapAfter, mw, conditions, level, ownSchool, ownKg };
}

export async function loadAll() {
  const get = async (u, opt = false) => {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    catch (e) { if (opt) return null; throw e; }
  };
  const [ind, poly, pts, reg] = await Promise.all([
    get('data/districts.json'), get('data/districts.geojson', true), get('data/district_points.geojson', true), get('data/regions.geojson', true)]);
  const ds = ind.districts;
  const mig = ds.map(d => d.absent_work_per_1000).filter(v => v != null).sort((a, b) => a - b);
  ind.meta.national.migrationMedian = mig[Math.floor(mig.length / 2)];
  const pp = ds.map(d => d.people_per_primary).filter(v => v != null).sort((a, b) => a - b);
  ind.meta.national.primaryMedian = pp[Math.floor(pp.length / 2)];
  const sa = ds.reduce((s, d) => s + (d.school_age || 0), 0), p = ds.reduce((s, d) => s + d.pop, 0);
  ind.meta.national.share_7_17 = sa / p;
  ind.meta.national.age = ['age_0_4', 'age_5_9', 'age_10_14', 'age_15_19'].map(k => ds.reduce((s, d) => s + d[k], 0) / p);
  return { meta: ind.meta, districts: ds, byId: Object.fromEntries(ds.map(d => [d.id, d])), poly, pts, reg };
}
