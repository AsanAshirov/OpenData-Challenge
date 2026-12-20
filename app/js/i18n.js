// Interface language: Russian, Uzbek (Latin), English. Every string of the Tashkent screen lives here: [ru, uz, en].
// Numbers follow the language: 1 234,5 in Russian and Uzbek, 1,234.5 in English.

export const LANGS = ['ru', 'uz', 'en'];
const read = () => { try { const v = localStorage.getItem('sp_lang'); return LANGS.includes(v) ? v : null; } catch { return null; } };
let cur = new URLSearchParams(location.search).get('lang');
if (!LANGS.includes(cur)) cur = read() || 'ru';
export const lang = () => cur;
export function setLang(l) {
  if (!LANGS.includes(l)) return;
  cur = l; try { localStorage.setItem('sp_lang', l); } catch { /* private window */ }
  document.documentElement.lang = l;
}

const LOC = { ru: 'ru-RU', uz: 'ru-RU', en: 'en-US' };
const nf = {};
const fmt = d => (nf[cur + d] ||= new Intl.NumberFormat(LOC[cur], { maximumFractionDigits: d, minimumFractionDigits: d }));
export const nInt = v => (v == null || isNaN(v) ? '—' : fmt(0).format(Math.round(v)));
export const n1 = v => (v == null || isNaN(v) ? '—' : fmt(1).format(v));
const BIG = { ru: [' млн', ' тыс.'], uz: [' mln', ' ming'], en: ['M', 'K'] };
export const nK = v => (v == null || isNaN(v) ? '—' : v >= 1e6 ? n1(v / 1e6) + BIG[cur][0] : v >= 1e4 ? nInt(v / 1e3) + BIG[cur][1] : nInt(v));
export const pct = v => (v == null || isNaN(v) ? '—' : n1(100 * v) + '%');

// name of a district in the interface language; short = without the word "district"
export const dName = d => (d ? d['name_' + cur] || d.name_ru : '');
export const dShort = d => dName(d).replace(/ский район$/, '').replace(/ район$/, '').replace(/ tumani$/, '').replace(/ district$/, '');

const D = {
  // header
  'hd.sub': ['Ташкент по переписи 2026', 'Toshkent — 2026-yilgi aholi ro‘yxati asosida', 'Tashkent by the 2026 census'],
  'hd.tab.city': ['Ташкент', 'Toshkent', 'Tashkent'],
  'hd.tab.country': ['Вся страна', 'Butun mamlakat', 'Whole country'],
  'hd.tour': ['▶ Тур', '▶ Tur', '▶ Tour'],
  'hd.data': ['Данные', 'Ma’lumotlar', 'Data'],
  'hd.method': ['Методика', 'Uslubiyot', 'Method'],
  'hd.sheet': ['Аналитический лист', 'Tahliliy varaq', 'Analysis sheet'],
  'hd.public': ['Для жителей', 'Aholi uchun', 'For residents'],
  'load.city': ['Загружается город: здания, улицы, школы…', 'Shahar yuklanmoqda: binolar, ko‘chalar, maktablar…', 'Loading the city: buildings, streets, schools…'],
  'load.fail': ['Нет данных города (app/data/tk). Соберите их: python pipeline/build_tashkent.py', 'Shahar ma’lumotlari yo‘q (app/data/tk). Yig‘ish: python pipeline/build_tashkent.py', 'City data is missing (app/data/tk). Build it: python pipeline/build_tashkent.py'],
  'ru.only': ['', 'Bu bo‘lim hozircha rus tilida.', 'This section is in Russian for now.'],

  // topics
  'rail.title': ['Показать на карте', 'Xaritada ko‘rsatish', 'Show on the map'],
  'g.walk': ['Пешком за 15 минут', 'Piyoda 15 daqiqada', 'Within a 15-minute walk'],
  'g.people': ['Люди', 'Odamlar', 'People'],
  'g.sat': ['Со спутника', 'Sun’iy yo‘ldoshdan', 'From satellite'],
  'g.env': ['Среда', 'Muhit', 'Environment'],
  'tp.school': ['Школа', 'Maktab', 'School'],
  'tp.kindergarten': ['Детский сад', 'Bog‘cha', 'Kindergarten'],
  'tp.clinic': ['Поликлиника', 'Poliklinika', 'Clinic'],
  'tp.park': ['Парк', 'Park', 'Park'],
  'tp.m15': ['Всё рядом', 'Hammasi yaqin', 'Everything nearby'],
  'tp.pop': ['Жители', 'Aholi', 'Residents'],
  'tp.flow': ['Путь в школу', 'Maktabga yo‘l', 'Way to school'],
  'tp.new': ['Новая застройка', 'Yangi qurilish', 'New development'],
  'tp.like': ['Похожие места', 'O‘xshash joylar', 'Similar places'],
  'tp.heat': ['Жара', 'Issiqlik', 'Heat'],

  // map bar
  'bar.area': ['Анализ области', 'Hudud tahlili', 'Analyse an area'],
  'bar.area.tip': ['Обведите любой участок — получите по нему полный отчёт', 'Istalgan hududni belgilang — u bo‘yicha to‘liq hisobot olasiz', 'Outline any area to get a full report on it'],
  'bar.city': ['Весь город', 'Butun shahar', 'Whole city'],
  'bar.more': ['Ещё', 'Yana', 'More'],
  'bar.done': ['Готово', 'Tayyor', 'Done'],
  'bar.cancel': ['Отмена', 'Bekor qilish', 'Cancel'],
  'bar.topic': ['Тема', 'Mavzu', 'Topic'],
  'bar.topic.tip': ['Что показать на карте', 'Xaritada nimani ko‘rsatish', 'What the map shows'],
  'bar.x3d': ['3D-слои', '3D qatlamlar', '3D layers'],
  'bar.x3d.off': ['Собрать слои', 'Qatlamlarni yig‘ish', 'Close layers'],
  'bar.x3d.tip': ['Квадрат 1 км раскладывается на шесть слоёв: здания, улицы и школы, жители, минуты пешком, зелень, спутник', '1 km kvadrat olti qatlamga ajraladi: binolar, ko‘cha va maktablar, aholi, piyoda daqiqalar, yashillik, sun’iy yo‘ldosh', 'A 1 km square is pulled apart into six layers: buildings, streets and schools, residents, minutes on foot, greenery, satellite'],
  'bar.orbit': ['Облёт', 'Aylanib uchish', 'Fly around'],
  'bar.orbit.tip': ['Камера медленно обходит место по кругу', 'Kamera joyni sekin aylanib chiqadi', 'The camera slowly circles the place'],
  'bar.more.tip': ['Линейка, новый ЖК, спутниковый снимок, слои карты', 'Chizg‘ich, yangi turar joy, sun’iy yo‘ldosh surati, xarita qatlamlari', 'Ruler, new housing, satellite image, map layers'],
  'pl.bld': ['Здания', 'Binolar', 'Buildings'],
  'pl.bld.s': ['{n} · контуры и высоты', '{n} · kontur va balandliklar', '{n} · footprints and heights'],
  'pl.roads': ['Улицы, школы, сады, клиники', 'Ko‘chalar, maktab, bog‘cha, klinika', 'Streets, schools, kindergartens, clinics'],
  'pl.roads.s': ['{km} км улиц · школы {s} · сады {k} · клиники {c}', '{km} km ko‘cha · maktab {s} · bog‘cha {k} · klinika {c}', '{km} km of streets · schools {s} · kindergartens {k} · clinics {c}'],
  'pl.pop': ['Жители', 'Aholi', 'Residents'],
  'pl.pop.s': ['≈ {n} чел. · перепись 2026', '≈ {n} kishi · 2026-yil ro‘yxati', '≈ {n} people · census 2026'],
  'pl.walk.school': ['Пешком до школы', 'Maktabgacha piyoda', 'On foot to a school'],
  'pl.walk.kindergarten': ['Пешком до детского сада', 'Bog‘chagacha piyoda', 'On foot to a kindergarten'],
  'pl.walk.clinic': ['Пешком до поликлиники', 'Poliklinikagacha piyoda', 'On foot to a clinic'],
  'pl.walk.park': ['Пешком до парка', 'Parkkacha piyoda', 'On foot to a park'],
  'pl.walk.s': ['{p} жителей — дальше 15 минут', 'aholining {p} — 15 daqiqadan uzoq', '{p} of residents are beyond 15 minutes'],
  'pl.green': ['Зелень и вода', 'Yashillik va suv', 'Greenery and water'],
  'pl.green.s': ['под кронами {p} жилой территории', 'turar joy hududining {p} daraxt soyasida', '{p} of residential land under tree canopy'],
  'pl.sat': ['Спутник', 'Sun’iy yo‘ldosh', 'Satellite'],
  'pl.sat.s': ['Sentinel-2 · 2025', 'Sentinel-2 · 2025', 'Sentinel-2 · 2025'],
  'r.area.sq': ['Квадрат 1 км', '1 km kvadrat', '1 km square'],
  'more.sat': ['Спутниковый снимок', 'Sun’iy yo‘ldosh surati', 'Satellite image'],
  'more.explode': ['Разобрать на слои', 'Qatlamlarga ajratish', 'Pull the layers apart'],
  'more.collapse': ['Собрать слои', 'Qatlamlarni yig‘ish', 'Put the layers back'],
  'more.orbit': ['Облёт', 'Aylanib uchish', 'Fly around'],
  'more.ruler': ['Линейка', 'Chizg‘ich', 'Ruler'],
  'more.site': ['Проверить новый ЖК', 'Yangi turar joyni tekshirish', 'Check new housing'],
  'more.layers': ['Слои карты', 'Xarita qatlamlari', 'Map layers'],
  'ly.bld': ['Здания', 'Binolar', 'Buildings'],
  'ly.roads': ['Улицы', 'Ko‘chalar', 'Streets'],
  'ly.green': ['Зелень', 'Yashil hududlar', 'Green areas'],
  'ly.water': ['Вода', 'Suv', 'Water'],
  'ly.poi': ['Школы, сады, клиники', 'Maktab, bog‘cha, klinikalar', 'Schools, kindergartens, clinics'],
  'ly.cells': ['Жители (столбцы)', 'Aholi (ustunlar)', 'Residents (columns)'],

  // one line under the map: what to click now
  'hint.city': ['Нажмите на район — откроются его здания', 'Tumanni bosing — binolari ochiladi', 'Click a district to open its buildings'],
  'hint.district': ['Нажмите на здание — пешие маршруты · на школу — её зона 15 минут', 'Binoni bosing — piyoda yo‘llar · maktabni bosing — 15 daqiqalik hududi', 'Click a building for walking routes · a school for its 15-minute zone'],
  'hint.like': ['Нажмите на любой квартал — найдём похожие по спутнику', 'Istalgan mavzeni bosing — sun’iy yo‘ldosh bo‘yicha o‘xshashlarini topamiz', 'Click any block to find the places that look like it from space'],
  'hint.area': ['Ставьте точки по контуру участка · двойной щелчок — готово · Esc — отмена', 'Hudud chegarasi bo‘ylab nuqtalar qo‘ying · ikki marta bosish — tayyor · Esc — bekor qilish', 'Click points around the area · double-click to finish · Esc to cancel'],
  'hint.measure': ['Щёлкайте по карте, чтобы измерить путь · Esc — закончить', 'Masofani o‘lchash uchun xaritani bosing · Esc — tugatish', 'Click the map to measure a path · Esc to finish'],
  'hint.place': ['Щёлкните место нового жилого комплекса', 'Yangi turar joy majmuasi o‘rnini bosing', 'Click where the new housing will stand'],
  'hint.building': ['Собираю слои квадрата…', 'Kvadrat qatlamlari yig‘ilmoqda…', 'Building the layers of the square…'],
  'gl.lost': ['Видеокарте не хватило памяти для карты. Закройте лишние вкладки и обновите страницу (F5).', 'Videokartada xarita uchun xotira yetmadi. Ortiqcha varaqlarni yoping va sahifani yangilang (F5).', 'The graphics card ran out of memory for the map. Close other tabs and reload the page (F5).'],
  'hint.exploded': ['Шесть слоёв одного квадрата · потяните карту, чтобы повернуть', 'Bir kvadratning olti qatlami · burish uchun xaritani torting', 'Six layers of one square · drag the map to turn it'],

  // report
  'u.ppl': ['чел.', 'kishi', 'people'],
  'u.min': ['мин', 'daq', 'min'],
  'u.ha': ['га', 'ga', 'ha'],
  'u.m': ['м', 'm', 'm'],
  'u.km': ['км', 'km', 'km'],
  'r.meta.city': ['{pop} жителей · 12 районов · перепись 2026', '{pop} aholi · 12 tuman · 2026-yil ro‘yxati', '{pop} residents · 12 districts · 2026 census'],
  'r.meta.district': ['{pop} жителей · перепись 2026', '{pop} aholi · 2026-yil ro‘yxati', '{pop} residents · 2026 census'],
  'r.meta.area': ['{ha} га · ≈ {pop} жителей', '{ha} ga · ≈ {pop} aholi', '{ha} ha · ≈ {pop} residents'],
  'r.area': ['Выделенная область', 'Tanlangan hudud', 'Selected area'],
  'r.passport': ['Все цифры переписи по району', 'Tuman bo‘yicha barcha ro‘yxat raqamlari', 'All census figures for the district'],
  'r.ov': ['В 15 минутах пешком', 'Piyoda 15 daqiqa ichida', 'Within a 15-minute walk'],
  'r.ov.note': ['доля жителей · отметка — весь город', 'aholi ulushi · belgi — butun shahar', 'share of residents · tick = whole city'],
  'r.ov.all': ['Всё сразу', 'Hammasi birga', 'All four'],
  'r.list': ['Районы', 'Tumanlar', 'Districts'],
  'r.list.tip': ['нажмите, чтобы открыть', 'ochish uchun bosing', 'click to open'],
  'r.how': ['Как посчитано', 'Qanday hisoblangan', 'How it is calculated'],
  'act.print': ['Печать / PDF', 'Chop etish / PDF', 'Print / PDF'],
  'act.geojson': ['Скачать контур', 'Chegarani yuklab olish', 'Download outline'],
  'act.clear': ['Очистить', 'Tozalash', 'Clear'],
  'act.close': ['закрыть', 'yopish', 'close'],
  'act.redraw': ['Обвести заново', 'Qayta belgilash', 'Draw again'],
  'few': ['мало данных', 'ma’lumot kam', 'too few cells'],

  // walking access
  'from.school': ['от школы', 'maktabdan', 'from a school'],
  'from.kindergarten': ['от детского сада', 'bog‘chadan', 'from a kindergarten'],
  'from.clinic': ['от поликлиники', 'poliklinikadan', 'from a clinic'],
  'from.park': ['от парка', 'parkdan', 'from a park'],
  'acc.big': ['жителей живут дальше 15 минут пешком {from}', 'aholi {from} piyoda 15 daqiqadan uzoqda yashaydi', 'of residents live more than a 15-minute walk {from}'],
  'acc.t1': ['человек', 'kishi', 'people'],
  'acc.t2': ['медиана пути пешком', 'piyoda yo‘l medianasi', 'median walk'],
  'acc.n.school': ['школ на карте OSM', 'OSM xaritasidagi maktablar', 'schools on the OSM map'],
  'acc.n.kindergarten': ['детских садов на карте OSM', 'OSM xaritasidagi bog‘chalar', 'kindergartens on the OSM map'],
  'acc.n.clinic': ['клиник и больниц на карте OSM', 'OSM xaritasidagi klinika va shifoxonalar', 'clinics and hospitals on the OSM map'],
  'acc.n.park': ['парков и зелёных зон', 'park va yashil hududlar', 'parks and green areas'],
  'acc.shift': ['школьников во второй смене · реестр', 'ikkinchi smenadagi o‘quvchilar · reyestr', 'pupils on a second shift · registry'],
  'acc.prop': ['Где не хватает школ', 'Maktab yetishmaydigan joylar', 'Where schools are missing'],
  'acc.prop.n': ['{n} точек', '{n} ta nuqta', '{n} spots'],
  'acc.prop.row': ['ещё в 15 минутах от школы', 'yana maktabdan 15 daqiqa ichida', 'more within 15 minutes of a school'],
  'acc.row': ['≈ {n} чел.', '≈ {n} kishi', '≈ {n} people'],

  'm15.big': ['жителей: школа, сад, поликлиника и парк — всё в 15 минутах', 'aholi uchun maktab, bog‘cha, poliklinika va park — hammasi 15 daqiqada', 'of residents have a school, kindergarten, clinic and park within 15 minutes'],
  'm15.t1': ['человек: рядом ничего или только одно из четырёх', 'kishi: yaqinida hech narsa yo‘q yoki to‘rttadan bittasi', 'people have none or only one of the four'],
  'm15.t2': ['не хватает чаще всего: {what}', 'eng ko‘p yetishmaydi: {what}', 'most often missing: {what}'],
  'm15.t3': ['живут в 300 м от парка', 'parkdan 300 m ichida yashaydi', 'live within 300 m of a park'],

  'pop.big': ['жителей по переписи 2026', '2026-yilgi ro‘yxat bo‘yicha aholi', 'residents in the 2026 census'],
  'pop.t1': ['детей 7–17 лет', '7–17 yoshli bolalar', 'children aged 7–17'],
  'pop.t2': ['детей 3–6 лет', '3–6 yoshli bolalar', 'children aged 3–6'],
  'pop.t3': ['жителей на гектар жилых кварталов', 'turar joy mavzelarida gektariga aholi', 'residents per hectare of housing'],
  'pop.t4': ['рост населения в год', 'yillik aholi o‘sishi', 'population growth a year'],
  'pop.row': ['дети 7–17: {p}', '7–17 yosh: {p}', 'aged 7–17: {p}'],

  'flow.big': ['детей идут до школы дольше 15 минут', 'bola maktabgacha 15 daqiqadan ko‘p yuradi', 'children walk more than 15 minutes to school'],
  'flow.t1': ['детей 7–17 лет всего', 'jami 7–17 yoshli bolalar', 'children aged 7–17 in all'],
  'flow.t2': ['из них дальше 30 минут', 'shundan 30 daqiqadan uzoq', 'of them beyond 30 minutes'],
  'flow.t3': ['детей на самом загруженном участке улицы', 'eng gavjum ko‘cha bo‘lagidagi bolalar', 'children on the busiest street segment'],
  'flow.t3d': ['детей идут в одну школу', 'bola bitta maktabga boradi', 'children walk to one school'],
  'flow.row': ['{p} из {n} детей', '{n} boladan {p}', '{p} of {n} children'],

  'new.big': ['застройки изменилось после 2017 года', 'qurilgan hudud 2017-yildan keyin o‘zgargan', 'of built-up land changed since 2017'],
  'new.t1': ['застроенной территории', 'qurilgan hududning', 'of the built-up area'],
  'new.t2': ['этих мест дальше 15 минут от школы', 'bu joylar maktabdan 15 daqiqadan uzoq', 'of these places are beyond 15 minutes from a school'],
  'new.t3': ['в остальной застройке', 'qolgan qurilishda', 'in the rest of the built-up area'],
  'new.years': ['Когда началось изменение, га', 'O‘zgarish boshlangan yil, ga', 'Year the change began, ha'],
  'new.play': ['▶ По годам', '▶ Yillar bo‘yicha', '▶ Play the years'],
  'new.stop': ['■ Стоп', '■ To‘xtatish', '■ Stop'],
  'new.upto': ['до {y} года', '{y}-yilgacha', 'up to {y}'],
  'new.census': ['Перепись подтверждает: четыре района с самой большой новой застройкой — те же, где быстрее всего растёт население.', 'Ro‘yxat buni tasdiqlaydi: yangi qurilish eng ko‘p bo‘lgan to‘rt tuman — aholisi eng tez o‘sayotgan tumanlar bilan bir xil.', 'The census agrees: the four districts with the most new development are the four whose population grows fastest.'],
  'new.row': ['{p} застройки района', 'tuman qurilishining {p}', '{p} of the district’s built-up area'],
  'new.area': ['изменилось после 2017 года', '2017-yildan keyin o‘zgargan', 'changed since 2017'],

  'like.none.big': ['Нажмите на любой квартал', 'Istalgan mavzeni bosing', 'Click any block'],
  'like.none.lbl': ['Покажем места, которые со спутника выглядят так же: та же плотность, высота, зелень.', 'Sun’iy yo‘ldoshdan xuddi shunday ko‘rinadigan joylarni ko‘rsatamiz: zichlik, balandlik, yashillik bir xil.', 'We will show the places that look the same from space: the same density, height and greenery.'],
  'like.big': ['человек живут в похожих кварталах', 'kishi o‘xshash mavzelarda yashaydi', 'people live in similar blocks'],
  'like.t1': ['из них дальше 15 минут от школы · город: {c}', 'shundan maktabdan 15 daqiqadan uzoqda · shahar: {c}', 'of them beyond 15 minutes from a school · city: {c}'],
  'like.t2': ['этих мест изменились после 2017 года', 'bu joylar 2017-yildan keyin o‘zgargan', 'of these places changed since 2017'],
  'like.t3': ['площадь похожих мест', 'o‘xshash joylar maydoni', 'area of similar places'],
  'like.sample': ['образец', 'namuna', 'sample'],
  'like.row': ['{p} всех похожих', 'barcha o‘xshashlarning {p}', '{p} of all similar'],
  'like.reset': ['Сбросить образец', 'Namunani bekor qilish', 'Clear the sample'],

  'heat.big': ['жителей живут там, где летом на 2 °C жарче медианы города', 'aholi yozda shahar medianasidan 2 °C issiqroq joyda yashaydi', 'of residents live where summer is 2 °C hotter than the city median'],
  'heat.t1': ['под кронами деревьев', 'daraxt soyasi ostida', 'under tree canopy'],
  'heat.t2': ['летом к медиане города, в среднем', 'yozda shahar medianasiga nisbatan, o‘rtacha', 'summer against the city median, on average'],
  'heat.t3': ['самый жаркий район', 'eng issiq tuman', 'the hottest district'],
  'heat.row': ['кроны {c}', 'daraxt soyasi {c}', 'canopy {c}'],

  // area report
  'area.need': ['Нужно хотя бы три точки', 'Kamida uchta nuqta kerak', 'At least three points are needed'],
  'area.empty': ['В этой области по модели нет жителей', 'Model bo‘yicha bu hududda aholi yo‘q', 'The model has no residents in this area'],
  'area.inside': ['Внутри области', 'Hudud ichida', 'Inside the area'],
  'area.kids': ['детей 7–17 лет', '7–17 yoshli bolalar', 'children aged 7–17'],
  'area.density': ['жителей на гектар', 'gektariga aholi', 'residents per hectare'],
  'area.school': ['школ', 'maktab', 'schools'],
  'area.kg': ['детских садов', 'bog‘cha', 'kindergartens'],
  'area.clinic': ['клиник и больниц', 'klinika va shifoxona', 'clinics and hospitals'],
  'area.perSchool': ['детей на школу', 'bir maktabga bola', 'children per school'],
  'area.heat': ['летом к медиане города', 'yozda shahar medianasiga nisbatan', 'summer against the city median'],
  'area.canopy': ['под кронами деревьев', 'daraxt soyasi ostida', 'under tree canopy'],
  'area.worse': ['Хуже, чем по городу', 'Shahardagidan yomonroq', 'Worse than the city'],
  'area.better': ['Лучше, чем по городу', 'Shahardagidan yaxshiroq', 'Better than the city'],
  'area.same': ['Близко к среднему по городу', 'Shahar o‘rtachasiga yaqin', 'Close to the city average'],

  // what is selected on the map
  'kind.school': ['Школа', 'Maktab', 'School'],
  'kind.kindergarten': ['Детский сад', 'Bog‘cha', 'Kindergarten'],
  'kind.clinic': ['Клиника', 'Klinika', 'Clinic'],
  'kind.hospital': ['Больница', 'Shifoxona', 'Hospital'],
  'kind.park': ['Парк', 'Park', 'Park'],
  'sel.building': ['Здание', 'Bino', 'Building'],
  'sel.point': ['Точка на карте', 'Xaritadagi nuqta', 'Point on the map'],
  'sel.noname': ['без названия в OSM', 'OSMda nomi yo‘q', 'unnamed in OSM'],
  'sel.beyond30': ['дальше 30 мин', '30 daqiqadan uzoq', 'beyond 30 min'],
  'sel.nostreet': ['нет улицы рядом', 'yaqinida ko‘cha yo‘q', 'no street nearby'],
  'sel.over75': ['больше 75 мин', '75 daqiqadan ko‘p', 'over 75 min'],
  'sel.meta': ['≈ {h} м · {f} эт. · ≈ {p} жителей в 300 м', '≈ {h} m · {f} qavat · 300 m ichida ≈ {p} aholi', '≈ {h} m · {f} floors · ≈ {p} residents within 300 m'],
  'sel.site': ['Поставить здесь новый ЖК', 'Shu yerga yangi turar joy qo‘yish', 'Place new housing here'],
  's.nearest': ['ближайшая для', 'eng yaqin bo‘lgan aholi', 'the nearest one for'],
  's.in15': ['из них в 15 минутах', 'shundan 15 daqiqa ichida', 'of them within 15 minutes'],
  's.kids': ['идут сюда пешком, дети 7–17', 'bu yerga piyoda keladi, 7–17 yosh', 'children aged 7–17 who walk here'],
  's.zone': ['На карте — улицы в 5, 10 и 15 минутах пешком от входа.', 'Xaritada — kirishdan 5, 10 va 15 daqiqalik piyoda ko‘chalar.', 'On the map: streets within 5, 10 and 15 minutes on foot from the entrance.'],
  'p.title': ['Здесь не хватает школы · точка {n}', 'Bu yerda maktab yetishmaydi · {n}-nuqta', 'A school is missing here · spot {n}'],
  'p.gain': ['окажутся в 15 минутах от школы', 'maktabdan 15 daqiqa ichida bo‘ladi', 'would be within 15 minutes of a school'],
  'p.note': ['Это место дефицита, а не готовый участок: землю и нормы надо проверять.', 'Bu yetishmovchilik joyi, tayyor yer uchastkasi emas: yer va me’yorlarni tekshirish kerak.', 'This marks the shortage, not a ready plot: land and norms have to be checked.'],
  'ruler': ['Линейка', 'Chizg‘ich', 'Ruler'],
  'ruler.line': ['по прямой', 'to‘g‘ri chiziq bo‘yicha', 'in a straight line'],
  'ruler.walk': ['пешком, 80 м в минуту', 'piyoda, daqiqasiga 80 m', 'on foot, 80 m a minute'],
  'site.title': ['Новый ЖК · {a} кв., {f} эт.', 'Yangi turar joy · {a} xonadon, {f} qavat', 'New housing · {a} flats, {f} floors'],
  'site.big': ['школ в 15 минутах: по прямой {a}, по улицам — {b}', '15 daqiqadagi maktablar: to‘g‘ri chiziqda {a}, ko‘chalar bo‘ylab — {b}', 'schools within 15 minutes: {a} as the crow flies, {b} along the streets'],
  'site.wait': ['Считаем пешую доступность…', 'Piyoda yetib borish hisoblanmoqda…', 'Working out the walking reach…'],
  'site.remove': ['Убрать ЖК', 'Turar joyni olib tashlash', 'Remove the housing'],
  'site.load': ['Нагрузка на школы и сады', 'Maktab va bog‘chalarga yuklama', 'Load on schools and kindergartens'],
  'site.crow': ['по прямой до 1,2 км', 'to‘g‘ri chiziqda 1,2 km gacha', 'within 1.2 km, straight'],
  'site.net': ['по улицам', 'ko‘chalar bo‘ylab', 'along streets'],
  'lg.schools': ['Школы', 'Maktablar', 'Schools'],
  'lg.kgs': ['Детские сады', 'Bog‘chalar', 'Kindergartens'],
  'lg.clinics': ['Клиники и больницы', 'Klinika va shifoxonalar', 'Clinics and hospitals'],

  // pointer
  'tip.routes': ['нажмите: маршруты пешком', 'bosing: piyoda yo‘llar', 'click for walking routes'],
  'tip.zone': ['нажмите: зона 15 минут', 'bosing: 15 daqiqalik hudud', 'click for the 15-minute zone'],
  'tip.bld': ['Здание, ≈ {h} м', 'Bino, ≈ {h} m', 'Building, ≈ {h} m'],
  'tip.in15': ['В 15 минутах: {n} из 4', '15 daqiqa ichida: 4 tadan {n} tasi', 'Within 15 minutes: {n} of 4'],
  'tip.like': ['нажмите: этот квартал станет образцом', 'bosing: bu mavze namuna bo‘ladi', 'click to use this block as the sample'],
  'tip.kids': ['Идут сюда: ≈ {n} детей', 'Bu yerga keladi: ≈ {n} bola', 'Walk here: ≈ {n} children'],
  'tip.prop': ['Здесь не хватает школы', 'Bu yerda maktab yetishmaydi', 'A school is missing here'],
  'tip.res': ['{n} жителей', '{n} aholi', '{n} residents'],

  // legend
  'lg.walk': ['Минут пешком', 'Piyoda, daqiqa', 'Minutes on foot'],
  'lg.m15': ['Сколько из 4 рядом', '4 tadan nechtasi yaqin', 'How many of 4 nearby'],
  'lg.pop': ['Жителей на гектар', 'Gektariga aholi', 'Residents per hectare'],
  'lg.flow': ['Детей на улице', 'Ko‘chadagi bolalar', 'Children on a street'],
  'lg.heat': ['Жарче медианы, °C', 'Medianadan farqi, °C', 'Against median, °C'],
  'lg.new': ['Начало изменений', 'O‘zgarish boshlangan', 'Change began in'],
  'lg.like': ['Сходство с образцом', 'Namunaga o‘xshashlik', 'Likeness to sample'],

  // how it is calculated: one short paragraph per topic
  'how.acc': ['Путь считается по улицам и проходам OpenStreetMap, 80 м в минуту; 15 минут — это 1 200 м. Жители — перепись 2026 по району, распределённая по объёму зданий (модель). Школы, сады и клиники — точки OpenStreetMap, а не реестр: в OSM {osm} школ, в реестре {reg}.',
    'Yo‘l OpenStreetMap ko‘chalari va o‘tish joylari bo‘ylab hisoblanadi, daqiqasiga 80 m; 15 daqiqa — 1 200 m. Aholi — tuman bo‘yicha 2026-yil ro‘yxati, binolar hajmiga ko‘ra taqsimlangan (model). Maktab, bog‘cha va klinikalar — OpenStreetMap nuqtalari, reyestr emas: OSMda {osm} ta maktab, reyestrda {reg} ta.',
    'Walks follow the streets and passages of OpenStreetMap at 80 m a minute; 15 minutes is 1,200 m. Residents are the 2026 census of each district spread by building volume (a model). Schools, kindergartens and clinics are OpenStreetMap points, not the registry: OSM has {osm} schools, the registry {reg}.'],
  'how.m15': ['Для каждого здания считаем, сколько из четырёх есть в 15 минутах пешком: школа, детский сад, клиника или больница, парк от 0,5 га.',
    'Har bir bino uchun to‘rttadan nechtasi piyoda 15 daqiqa ichida ekanini hisoblaymiz: maktab, bog‘cha, klinika yoki shifoxona, 0,5 gektardan katta park.',
    'For every building we count how many of the four are within a 15-minute walk: a school, a kindergarten, a clinic or hospital, a park of 0.5 ha or more.'],
  'how.pop': ['Столбец — жители ячейки 90 м: население района по переписи 2026, распределённое по объёму жилых зданий (модель). Возрастные группы — перепись.',
    'Ustun — 90 m katakdagi aholi: 2026-yil ro‘yxati bo‘yicha tuman aholisi turar joy binolari hajmiga ko‘ra taqsimlangan (model). Yosh guruhlari — ro‘yxatdan.',
    'A column is the residents of a 90 m cell: the 2026 census of the district spread by the volume of housing (a model). Age groups come from the census.'],
  'how.flow': ['Модель: каждый ребёнок 7–17 лет идёт в ближайшую школу по улицам. Толщина линии — сколько детей проходит по участку, столб школы — сколько детей к ней идёт. Реальное прикрепление к школам может отличаться.',
    'Model: 7–17 yoshli har bir bola ko‘chalar bo‘ylab eng yaqin maktabga boradi. Chiziq qalinligi — bo‘lakdan o‘tadigan bolalar soni, maktab ustuni — unga keladigan bolalar soni. Maktabga haqiqiy biriktirish farq qilishi mumkin.',
    'A model: every child aged 7–17 walks to the nearest school along the streets. Line width is the number of children on a segment, a school’s column the number who walk to it. Real school assignment may differ.'],
  'how.new': ['AlphaEarth Foundations (Google DeepMind) описывает каждый участок земли за год 64 числами. Участок считается изменившимся, если описания 2017 и 2025 годов сильно расходятся и там сейчас стоят здания. Слой видит, что поверхность изменилась, но не что построили — жильё, склад или дорогу. Год — когда изменение началось. Жителей здесь не считаем: модель расселения новые кварталы почти не видит ({a} человек на ячейку против {b} в остальной застройке).',
    'AlphaEarth Foundations (Google DeepMind) har bir yer uchastkasini yil davomida 64 ta son bilan tavsiflaydi. 2017 va 2025-yil tavsiflari keskin farq qilsa va u yerda hozir binolar bo‘lsa, uchastka o‘zgargan hisoblanadi. Qatlam sirt o‘zgarganini ko‘radi, lekin nima qurilganini emas — uy, ombor yoki yo‘l. Yil — o‘zgarish boshlangan vaqt. Bu yerda aholini sanamaymiz: joylashuv modeli yangi mavzelarni deyarli ko‘rmaydi (katakka {a} kishi, qolgan qurilishda {b}).',
    'AlphaEarth Foundations (Google DeepMind) describes every patch of land over a year with 64 numbers. A patch counts as changed when its 2017 and 2025 descriptions differ strongly and buildings stand there today. The layer sees that the surface changed, not what was built: housing, a warehouse or a road. The year is when the change began. We do not count residents here: the residents model barely sees new quarters ({a} people per cell against {b} elsewhere).'],
  'how.like': ['У каждой ячейки 90 м есть спутниковое описание AlphaEarth за 2025 год — 64 числа. Столбцами показаны 5% ячеек города, чьё описание ближе всего к образцу.',
    'Har bir 90 m katakning 2025-yil uchun AlphaEarth sun’iy yo‘ldosh tavsifi bor — 64 ta son. Ustunlar bilan tavsifi namunaga eng yaqin bo‘lgan shahar kataklarining 5% i ko‘rsatilgan.',
    'Every 90 m cell has an AlphaEarth satellite description for 2025: 64 numbers. The columns are the 5% of city cells whose description is closest to the sample.'],
  'how.heat': ['Температура поверхности летом по снимкам Landsat 2021–2026 (модель 10 м проекта Centrum Heat), разница с медианой города. Кроны деревьев — доля площади ячейки 90 м.',
    'Yozgi sirt harorati Landsat 2021–2026 suratlari bo‘yicha (Centrum Heat loyihasining 10 m modeli), shahar medianasidan farqi. Daraxt soyasi — 90 m katak maydonining ulushi.',
    'Summer surface temperature from Landsat 2021–2026 (the 10 m model of the Centrum Heat project), as the difference from the city median. Canopy is the share of a 90 m cell under trees.'],
  'how.area': ['Жители — ячейки 90 м, центр которых попал в контур: перепись 2026 по району, распределённая по объёму зданий. Дети — доля 7–17 лет в районе по переписи. Школы, сады и клиники — точки OpenStreetMap внутри контура.',
    'Aholi — markazi chegara ichiga tushgan 90 m kataklar: tuman bo‘yicha 2026-yil ro‘yxati, binolar hajmiga ko‘ra taqsimlangan. Bolalar — ro‘yxat bo‘yicha tumandagi 7–17 yoshlilar ulushi. Maktab, bog‘cha va klinikalar — chegara ichidagi OpenStreetMap nuqtalari.',
    'Residents are the 90 m cells whose centre falls inside the outline: the 2026 census of the district spread by building volume. Children use the census share of ages 7–17 in the district. Schools, kindergartens and clinics are the OpenStreetMap points inside the outline.'],
  'new.t1a': ['площади области', 'hudud maydonining', 'of the area'],
  'pop.big.a': ['жителей в области · модель', 'hududdagi aholi · model', 'residents in the area · model'],
  'r.ov.note1': ['доля жителей', 'aholi ulushi', 'share of residents'],
  'area.green': ['Зелень', 'Yashillik', 'Greenery'],
  'like.miss': ['Здесь нет жилых кварталов — нажмите на застройку', 'Bu yerda turar joy yo‘q — qurilgan joyni bosing', 'No housing here — click a built-up block'],
  'st.prev': ['Назад', 'Orqaga', 'Back'],
  'st.next': ['Далее →', 'Keyingi →', 'Next →'],
  'st.done': ['Готово', 'Tayyor', 'Done'],
  'lg.s': ['Школы', 'Maktab', 'Schools'],
  'lg.k': ['Сады', 'Bog‘cha', 'Kindergartens'],
  'lg.c': ['Клиники', 'Klinika', 'Clinics'],
  'src.line': ['Перепись 2026 · © OpenStreetMap (ODbL) · AlphaEarth, Google DeepMind (CC BY 4.0)', '2026-yil ro‘yxati · © OpenStreetMap (ODbL) · AlphaEarth, Google DeepMind (CC BY 4.0)', '2026 census · © OpenStreetMap (ODbL) · AlphaEarth, Google DeepMind (CC BY 4.0)'],
};

export function t(key, vars) {
  const e = D[key];
  let s = e ? e[LANGS.indexOf(cur)] || e[0] : key;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
export const has = key => key in D;
// add strings from another module (the tour, the dialogs)
export function addStrings(o) { Object.assign(D, o); }
