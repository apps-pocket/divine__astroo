'use strict';
// Sends one kind of daily notification (panchang, horoscope or tara) to everyone who allowed it.
// It builds every message with the same code as the website (index.html), so the texts always match the site.
const path = require('path');
const { chromium } = require('playwright');
const webpush = require('web-push');

const KIND = (process.env.KIND || '').trim();
const APPS = process.env.APPS_SCRIPT_URL;
const KEY = process.env.PUSH_KEY;
if (!['panchang', 'horoscope', 'tara'].includes(KIND)) { console.error('KIND must be panchang, horoscope or tara'); process.exit(1); }
for (const k of ['APPS_SCRIPT_URL', 'PUSH_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) {
  if (!process.env[k]) { console.error('Missing secret: ' + k); process.exit(1); }
}
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://apps-pocket.github.io/divine__astroo/', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);

async function call(body) {
  const r = await fetch(APPS, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { throw new Error('Apps Script did not return JSON (status ' + r.status + '). Check the web app deployment.'); }
}

(async () => {
  const list = await call({ type: 'pushlist', key: KEY });
  if (!list.ok) throw new Error('Could not read the subscribers. Check PUSH_KEY and that the web app is deployed with the new Code.gs.');
  const wants = s => KIND === 'panchang' ? s.pan == 1 : KIND === 'horoscope' ? (s.hor == 1 && s.sign >= 0) : (s.tara == 1 && s.nak >= 0);
  const subs = list.subs.filter(wants);

  // group people by language and city, so each message set is built once
  const groups = new Map();
  for (const s of subs) {
    const lat = Math.round(Number(s.lat) * 100) / 100, lon = Math.round(Number(s.lon) * 100) / 100, k = s.lang + '|' + lat + '|' + lon + '|' + s.city;
    if (!groups.has(k)) groups.set(k, { lang: s.lang === 'hi' ? 'hi' : 'en', loc: { name: s.city || 'New Delhi', lat, lon }, items: [] });
    groups.get(k).items.push(s);
  }

  let sent = 0, failed = 0; const gone = [];
  if (subs.length) {
    const browser = await chromium.launch();
    const page = await (await browser.newContext()).newPage();
    await page.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort()); // no internet for the page
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof notifyPack === 'function');
    for (const g of groups.values()) {
      const pack = await page.evaluate(([loc, lang]) => notifyPack(loc, lang), [g.loc, g.lang]);
      for (let i = 0; i < g.items.length; i += 20) {
        await Promise.all(g.items.slice(i, i + 20).map(async s => {
          const m = KIND === 'panchang' ? pack.panchang : KIND === 'horoscope' ? pack.horoscope[s.sign] : pack.tara[s.nak];
          if (!m) return;
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(m), { TTL: 21600, urgency: 'normal' });
            sent++;
          } catch (e) {
            if (e && (e.statusCode === 404 || e.statusCode === 410)) gone.push(s.id); else failed++;
          }
        }));
      }
    }
    await browser.close();
  }
  if (gone.length) await call({ type: 'pushgone', key: KEY, ids: gone });
  // only counts are printed, never personal data
  console.log(`kind=${KIND} subscribers=${subs.length} sent=${sent} removed=${gone.length} failed=${failed}`);
  if (subs.length && sent === 0 && failed > 0) process.exit(1);
})().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
