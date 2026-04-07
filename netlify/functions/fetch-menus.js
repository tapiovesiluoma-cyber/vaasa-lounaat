import { schedule } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import { parse as parseHTML } from 'node-html-parser';

// ── Kaavya Cuisine kovakoodattu menu ─────────────────────────────────────────
const KAAVYA_MENU = {
  1: [
    { name: 'Kerala Curry',  desc: 'Kanaa, sipulia ja tomaattia kookosmaidossa' },
    { name: 'Dahi Ghost',    desc: 'Lampaan lihaa valmistettuna sipulissa, tomaatissa sekä jugurtissa' },
    { name: 'Cholay',        desc: 'Kikherneitä, perunaa ja sipulia sekä tomaattia intialaisissa mausteissa' },
  ],
  2: [
    { name: 'Palak Chicken', desc: 'Kanaa vihreän pinaatin, tomaatin, sipulin ja kerman kera' },
    { name: 'Madras Beef',   desc: 'Naudanlihaa, tomaattia, sipulia sekä kookosmaitoa Madras currykastikkeessa' },
    { name: 'Butter Paneer', desc: 'Intialaista kotijuustoa, cashewpähkinöitä, sipulia sekä kermaa tomaattikastikkeessa' },
  ],
  3: [
    { name: 'Shahi Murgh',   desc: 'Grillattua tandorikanaa, cashewpähkinöitä ja sipulia tomaattikastikkeessa' },
    { name: 'Shrimp Masala', desc: 'Katkarapuja ja cashewpähkinöitä tomaattisipulikastikkeessa' },
    { name: 'Veg Kofta',     desc: 'Kasvispyöryköitä sekä cashewpähkinöitä tomaattisipulikastikkeessa' },
  ],
  4: [
    { name: 'Karai Chicken', desc: 'Kanaa ja paprikaa tomaattisipulikastikkeessa' },
    { name: 'Fish Butter',   desc: 'Lohta, sipulia, cashewpähkinöitä sekä kermaa tomaattikastikkeessa' },
    { name: 'Veg Curry',     desc: 'Kasvissekoitus tomaattisipulikastikkeessa' },
  ],
  5: [
    { name: 'Butter Chicken', desc: 'Grillattua tandoorikanaa, cashewpähkinöitä, sipulia ja kermaa tomaattikastikkeessa' },
    { name: 'Lamb Karai',     desc: 'Lammasta ja paprikaa tomaattisipulikastikkeessa' },
    { name: 'Palak Paneer',   desc: 'Intialaista kotijuustoa ja vihreää pinaattia kermasipulitomaattikastikkeessa' },
  ],
};

// ── Apufunktiot ──────────────────────────────────────────────────────────────

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

function dietLabel(code) {
  const map = {
    LACTOSE_FREE: 'L', GLUTEN_FREE: 'G', VEGAN: 'VE', VEGETARIAN: 'K',
    LOW_LACTOSE: 'VL', DAIRY_FREE: 'M', NUT_FREE: 'P', SPICY: 'T',
  };
  return map[code] ?? code;
}

async function fetchUrl(url) {
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VaasaLounaat/1.0)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.text();
}

// ── Parserit ─────────────────────────────────────────────────────────────────

function parseRaflaamo(html, date) {
  const week = isoWeek(date);
  const DAY_KEYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const dayKey = DAY_KEYS[date.getDay()];

  const scriptRe = /<script>([\s\S]*?ApolloSSRDataTransport[\s\S]*?)<\/script>/g;
  let scriptMatch;
  while ((scriptMatch = scriptRe.exec(html)) !== null) {
    const pushRe = /\.push\((\{[\s\S]*\})\)\s*$/;
    const pushMatch = scriptMatch[1].match(pushRe);
    if (!pushMatch) continue;

    const jsonStr = pushMatch[1].replace(/\bundefined\b/g, 'null');
    let data;
    try { data = JSON.parse(jsonStr); } catch { continue; }

    const rehydrate = data?.rehydrate ?? {};
    for (const entry of Object.values(rehydrate)) {
      const restaurant = entry?.data?.getRestaurant;
      if (!restaurant) continue;

      for (const group of (restaurant.lunchMenuGroups ?? [])) {
        const weekMenu = (group.weeklyLunchMenu ?? []).find(w => w.weekNumber === week);
        if (!weekMenu) continue;

        const dayNode = (weekMenu.dailyMenuAvailabilities ?? {})[dayKey];
        if (!dayNode) return { found: false, hours: null, dishes: [] };

        let hours = null;
        const avail = dayNode.availability;
        if (avail?.start && avail?.end) hours = `Lounas klo ${avail.start}–${avail.end}`;

        if (dayNode.exceptionallyNoLunch) return { found: false, hours, dishes: [] };

        const dishes = [];
        for (const section of (dayNode.menu?.menuSections ?? [])) {
          for (const p of (section.portions ?? [])) {
            const name = p.name?.default ?? '';
            if (!name) continue;
            dishes.push({
              name,
              desc: p.shortDescription?.default ?? '',
              allergens: Array.isArray(p.diet) ? p.diet.map(dietLabel).join(', ') : '',
            });
          }
        }

        return { found: dishes.length > 0, hours, dishes };
      }
    }
  }

  return { found: false, hours: null, dishes: [] };
}

function parseMamasKitchen(html, date) {
  const doc = parseHTML(html);
  const week = isoWeek(date);

  const weekEl = doc.querySelector('.current-week');
  if (weekEl) {
    const pageWeek = parseInt(weekEl.textContent.replace(/\D/g, ''));
    if (pageWeek !== week) return { found: false, hours: null, dishes: [] };
  }

  const DAY_CLASSES = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const dayClass = DAY_CLASSES[date.getDay()];

  const menuWeek = doc.querySelector('.menu-week');
  if (!menuWeek) return { found: false, hours: null, dishes: [] };

  const dayEl = menuWeek.querySelector(`.menu-day.${dayClass}`);
  if (!dayEl) return { found: false, hours: null, dishes: [] };

  const dishes = [];
  for (const foodEl of dayEl.querySelectorAll('p.food-name')) {
    const detailsEl = foodEl.querySelector('span.details');
    const allergens = detailsEl ? detailsEl.textContent.trim() : '';
    // node-html-parser: childNodes[0] on tekstisolmu ennen span-elementtiä
    const allText = foodEl.textContent.trim();
    const allergenText = detailsEl ? detailsEl.textContent.trim() : '';
    const nameText = allergenText ? allText.replace(allergenText, '').trim() : allText;
    if (nameText.length > 1) dishes.push({ name: nameText, desc: '', allergens });
  }

  return { found: dishes.length > 0, hours: 'Lounas ma–pe 10:30–14:30', dishes };
}

function parseVallonia(html, date) {
  const doc = parseHTML(html);
  const FI_BASE = ['Sunnuntai','Maanantai','Tiistai','Keskiviikko','Torstai','Perjantai','Lauantai'];
  const todayBase = FI_BASE[date.getDay()];

  // Etsi strong-elementti jonka teksti alkaa tämän päivän nimellä
  const strongs = doc.querySelectorAll('strong');
  const dayStrong = strongs.find(s =>
    s.textContent.trim().toLowerCase().startsWith(todayBase.toLowerCase())
  );

  if (!dayStrong) return { found: false, hours: null, dishes: [] };

  // Kerää teksti tämän strong:in jälkeen, kunnes seuraava päivä-strong
  const dishes = [];
  let node = dayStrong.nextSibling ?? dayStrong.parentNode?.nextSibling;

  // Iteroi sisarsolmuja ja niiden sisältöä
  const allTextNodes = [];
  const body = doc.querySelector('body') ?? doc;
  const rawHtml = body.innerHTML ?? '';

  // Etsitään päivän osuus tekstissä
  const escapedDay = todayBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dayPattern = new RegExp(`${escapedDay}[^<]*`, 'i');
  const afterDay = rawHtml.split(dayPattern)[1];
  if (!afterDay) return { found: false, hours: null, dishes: [] };

  // Etsi seuraavan päivän alkua
  const nextDayRe = new RegExp(`(${FI_BASE.filter(d => d !== todayBase).map(d => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[\\s\\-]`, 'i');
  const beforeNext = afterDay.split(nextDayRe)[0];

  // Poista HTML-tagit, jaa riveihin
  const text = beforeNext.replace(/<[^>]+>/g, '\n');
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 3);

  for (const line of lines) {
    if (!FI_BASE.some(day => line.toLowerCase().startsWith(day.toLowerCase()))) {
      dishes.push({ name: line, desc: '', allergens: '' });
    }
  }

  return { found: dishes.length > 0, hours: 'Lounas ma–pe 11–14', dishes };
}

function parsePaninisKitchen(jsonStr, date) {
  let data;
  try { data = JSON.parse(jsonStr); } catch { return { found: false, hours: null, dishes: [] }; }

  if (data.status !== 200 || !Array.isArray(data.data)) {
    return { found: false, hours: null, dishes: [] };
  }

  const dateStr = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const dayData = data.data.find(entry => entry.date === dateStr);
  if (!dayData) return { found: false, hours: null, dishes: [] };

  const start = dayData.start.substring(0, 5);
  const end   = dayData.end.substring(0, 5);
  const hours = `Lounas klo ${start}–${end}`;

  if (!dayData.list) {
    const msg = dayData.message?.fi || 'Ei lounastarjoilua tänään.';
    return { found: false, hours, dishes: [], noDataMsg: msg };
  }

  const dishes = [];
  for (const row of dayData.list) {
    const price = row.price ? `${row.price} €` : '';
    row.items.forEach((item, idx) => {
      const name = item.item.fi || item.item.sv || '';
      const allergens = item.allergies?.length
        ? item.allergies.map(a => a.toUpperCase()).join(' ')
        : '';
      if (name) dishes.push({ name, desc: idx === 0 ? price : '', allergens });
    });
  }

  return { found: dishes.length > 0, hours, dishes };
}

function parseLounastauko(html, date) {
  const doc = parseHTML(html);

  const day   = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const dateStr = `${day}.${month}.${date.getFullYear()}`;

  // Etsi span.date joka vastaa päivämäärää
  let targetDate = null;
  for (const span of doc.querySelectorAll('span.date')) {
    if (span.textContent.trim() === dateStr) { targetDate = span; break; }
  }
  if (!targetDate) return { found: false, hours: null, dishes: [] };

  // Kävele ylös kunnes löytyy .top ja .list
  let container = targetDate;
  while (container && container.parentNode) {
    container = container.parentNode;
    if (container.querySelector && container.querySelector('.top') && container.querySelector('.list')) break;
  }
  if (!container || !container.querySelector) return { found: false, hours: null, dishes: [] };

  const ts = container.querySelector('.time-start');
  const te = container.querySelector('.time-end');
  const hours = ts && te
    ? `Lounas klo ${ts.textContent.trim()}–${te.textContent.trim()}`
    : 'Lounas klo 10–14:30';

  const dishes = [];
  for (const block of container.querySelectorAll('.lunch-block')) {
    const nameEl     = block.querySelector('.name');
    const priceEl    = block.querySelector('.lunch-price');
    const allergyEls = block.querySelectorAll('.item-allergy');
    if (!nameEl) continue;
    const name      = nameEl.textContent.trim();
    const price     = priceEl ? priceEl.textContent.trim() : '';
    const allergens = Array.from(allergyEls).map(a => a.textContent.trim().toUpperCase()).join(' ');
    if (name) dishes.push({ name, desc: price, allergens });
  }

  return { found: dishes.length > 0, hours, dishes };
}

// ── Ravintolakohtaiset hakufunktiot ──────────────────────────────────────────

async function fetchRaflaamo(date) {
  const url = 'https://www.raflaamo.fi/fi/ravintola/vaasa/trattoria-puistikko-vaasa/menu/lounas';
  const html = await fetchUrl(url);
  const result = parseRaflaamo(html, date);
  result.url = url;
  return result;
}

async function fetchMamasKitchen(date) {
  const url = 'https://www.mamaskitchen.fi/lounas/';
  const html = await fetchUrl(url);
  const result = parseMamasKitchen(html, date);
  result.url = 'https://www.mamaskitchen.fi/lounas/';
  return result;
}

async function fetchVallonia(date) {
  const url = 'https://www.vallonia.fi/ravintola/viikon-lounas';
  const html = await fetchUrl(url);
  const result = parseVallonia(html, date);
  result.url = url;
  return result;
}

async function fetchPaninisKitchen(date) {
  const url = 'https://www.paniniskitchen.fi/lunchlist.json.php';
  const jsonStr = await fetchUrl(url);
  const result = parsePaninisKitchen(jsonStr, date);
  result.url = 'https://www.paniniskitchen.fi';
  return result;
}

async function fetchLounastauko(date) {
  const week = isoWeek(date);
  const weekUrl = `https://www.lounastauko.fi/ravintola/vasklot_matservering/${date.getFullYear()}/${week}`;
  const html = await fetchUrl(weekUrl);
  const result = parseLounastauko(html, date);
  result.url = 'https://www.lounastauko.fi/restaurang/vasklot_matservering';
  return result;
}

function fetchKaavya(date) {
  const dow = date.getDay();
  const dishes = KAAVYA_MENU[dow] ?? [];
  return {
    found: dishes.length > 0,
    hours: 'Lounas ma–pe klo 11–15',
    dishes: dishes.map(d => ({ name: d.name, desc: d.desc, allergens: '' })),
    url: 'https://www.kaavyacuisine.fi/menu-1',
    noDataMsg: (dow === 0 || dow === 6)
      ? 'Kaavya Cuisine ei ole auki viikonloppuisin.'
      : 'Lounaslistaa ei löydy valitulle päivälle.',
  };
}

// HEJM jätetään fallbackiksi — PDF-parsinta on liian monimutkainen Node.js:llä ilman lisätöitä
async function fetchHejm(date) {
  return {
    found: false,
    hours: 'Lounas klo 11:00–14:30',
    dishes: [],
    url: 'https://restauranthejm.com',
    noDataMsg: 'HEJM-menu haetaan suoraan ravintolan sivuilta.',
  };
}

// ── Kaikkien ravintoloiden haku ──────────────────────────────────────────────

async function fetchAllMenus(date) {
  const fetchers = [
    { name: 'Trattoria Puistikko', fn: () => fetchRaflaamo(date) },
    { name: 'Restaurant HEJM',     fn: () => fetchHejm(date) },
    { name: 'Kaavya Cuisine',      fn: () => Promise.resolve(fetchKaavya(date)) },
    { name: "Mama's Kitchen",      fn: () => fetchMamasKitchen(date) },
    { name: 'Vallonia',            fn: () => fetchVallonia(date) },
    { name: "Panini's Kitchen",    fn: () => fetchPaninisKitchen(date) },
    { name: 'Vaskiluodon ruokala', fn: () => fetchLounastauko(date) },
  ];

  const results = await Promise.allSettled(fetchers.map(f => f.fn()));

  const restaurants = {};
  fetchers.forEach((f, i) => {
    const res = results[i];
    if (res.status === 'fulfilled') {
      restaurants[f.name] = res.value;
    } else {
      restaurants[f.name] = {
        found: false,
        hours: null,
        dishes: [],
        error: res.reason?.message ?? 'Verkkovirhe',
      };
    }
  });

  return restaurants;
}

function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayDate() {
  const now = new Date();
  // Käytetään Suomen aikavyöhykkeen mukaista päivämäärää (UTC+2/UTC+3)
  const fi = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Helsinki' }));
  return fi;
}

// ── Netlify Function handler ─────────────────────────────────────────────────

async function fetchAndStore(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);

  const restaurants = await fetchAllMenus(date);
  const payload = { date: dateStr, restaurants, fetchedAt: new Date().toISOString() };

  try {
    const store = getStore('lunch-menus');
    await store.setJSON(`menus-${dateStr}`, payload);
  } catch (err) {
    console.error('Blobs-tallennus epäonnistui:', err.message);
  }

  return payload;
}

// GET-handler: palauttaa datan Blobsista tai hakee sen
export async function handler(event) {
  // CORS-headerit
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=3600',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers };
  }

  try {
    const params = event.queryStringParameters ?? {};
    const dateStr = params.date ?? toISODate(todayDate());

    // Validoi päivämäärä
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Virheellinen päivämäärä. Käytä muotoa YYYY-MM-DD.' }),
      };
    }

    // Tarkista Blobs-cache
    try {
      const store = getStore('lunch-menus');
      const cached = await store.get(`menus-${dateStr}`, { type: 'json' });
      if (cached) {
        return {
          statusCode: 200,
          headers: { ...headers, 'X-Cache': 'HIT' },
          body: JSON.stringify(cached),
        };
      }
    } catch (err) {
      console.warn('Blobs-lukeminen epäonnistui:', err.message);
    }

    // Ei cachessa — hae ja tallenna
    const payload = await fetchAndStore(dateStr);
    return {
      statusCode: 200,
      headers: { ...headers, 'X-Cache': 'MISS' },
      body: JSON.stringify(payload),
    };
  } catch (err) {
    console.error('fetch-menus virhe:', err);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message }),
    };
  }
}

// ── Scheduled function: hakee tämän päivän datan klo 07:00 UTC (ma–pe) ──────
export const scheduledHandler = schedule('0 7 * * 1-5', async () => {
  try {
    const dateStr = toISODate(todayDate());
    console.log(`Scheduled fetch for ${dateStr}`);
    await fetchAndStore(dateStr);
    console.log('Scheduled fetch complete.');
  } catch (err) {
    console.error('Scheduled fetch error:', err);
  }
  return { statusCode: 200 };
});
