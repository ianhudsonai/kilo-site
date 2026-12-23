// The site check: serves this folder on localhost, opens it in headless Chromium the way visitors do, and checks what they see
// and what the waitlist form sends. The waitlist server is never called: its address answers with a fake reply, and any other
// request that leaves localhost fails the run.
//
//   node tests/check.mjs            (Playwright from the repo or the global npm root, as cloud containers have it)
//
// Prints one line per check and ends with `CHECK OK` (exit 0) or `CHECK FAILED` (exit 1).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WAITLIST = 'https://phxtuwyynocsxgeflajz.supabase.co/rest/v1/rpc/';

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
}

const TYPES = { '.webm': 'video/webm', '.mp4': 'video/mp4', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain', '.json': 'application/json', '.ico': 'image/x-icon' };

/** GitHub Pages' rules that matter here: a folder serves its index.html, and a folder without a trailing slash redirects to one. */
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!url.pathname.endsWith('/')) { res.writeHead(301, { location: url.pathname + '/' + url.search }).end(); return; }
      file = path.join(file, 'index.html');
    }
    if (!fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const SHORT_LINKS = { ig: 'ig-kiloapp', elas: 'ig-elas', treino: 'ig-treino', tt: 'tt-kiloapp', ttelas: 'tt-elas', tttreino: 'tt-treino', ian: 'ig-ian' };
const PHONE = { width: 390, height: 844 };

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const TIMEOUT = 5000;
const results = [];

/**
 * A fresh visitor: phone-sized unless told otherwise, with the waitlist faked. `reply` is what the join call answers;
 * `sent` collects every join call's body, `left` every leave call's body, `asked` every address the page asked for (with the
 * Referer it sent) and `leaks` every request that tried to leave localhost.
 */
async function visitor({ viewport = PHONE, reply = { ok: true }, reducedMotion = 'no-preference', colorScheme = 'light', javaScriptEnabled = true } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion, colorScheme, javaScriptEnabled, serviceWorkers: 'block' });
  const sent = [], left = [], asked = [], leaks = [];
  await context.route('**/*', async route => {
    const url = route.request().url();
    asked.push(url + ' ' + (await route.request().headerValue('referer') || ''));
    if (url.startsWith(base)) return route.continue();
    // Umami's script gets an empty stand-in: the checks never count a visit on the real counter.
    if (url === 'https://cloud.umami.is/script.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (url === WAITLIST + 'join_waitlist') {
      sent.push(JSON.parse(route.request().postData() || '{}'));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(typeof reply === 'function' ? reply() : reply) });
    }
    if (url === WAITLIST + 'leave_waitlist' && route.request().method() === 'POST') {
      left.push(JSON.parse(route.request().postData() || '{}'));
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
    leaks.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  return { page, sent, left, asked, leaks, close: () => context.close() };
}

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}${detail ? ` (${detail})` : ''}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name}: ${String(error.message).split('\n')[0]}`);
  }
}

function expect(condition, message) { if (!condition) throw new Error(message); }

/** True when the element's top edge is inside the first screen. */
async function inFirstScreen(locator, page) {
  const box = await locator.boundingBox();
  return !!box && box.y < page.viewportSize().height && box.y + box.height > 0;
}

async function join(page, email, box = 0) {
  const form = page.locator('form.join-form').nth(box);
  await form.getByLabel(/e-mail|email/i).fill(email);
  await form.getByRole('button', { name: /Entrar na lista de espera|Join the waitlist/ }).click();
}

await check('main page shows the headline, the phone and the email box in the first screen on a phone', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const h1 = v.page.getByRole('heading', { level: 1 });
  expect((await h1.innerText()).includes('O app de treino e dieta que aprende com você'), `headline reads "${await h1.innerText()}"`);
  expect(await inFirstScreen(h1, v.page), 'headline is below the first screen');
  expect(await inFirstScreen(v.page.locator('form.join-form').first().getByLabel(/e-mail/i), v.page), 'email box is below the first screen');
  // The "Aceitar sugestão" button sits 28% of the way down the phone picture (its screen is scrolled to the exercise); that row, not just the phone's top edge, must show.
  const shot = await v.page.getByRole('img', { name: /Aceitar sugestão/ }).boundingBox();
  const buttonRow = shot && shot.y + shot.height * 0.28;
  expect(buttonRow && buttonRow < PHONE.height, `the Aceitar sugestão row in the screenshot is at ${Math.round(buttonRow)}px, below the first screen`);
  expect((await v.page.locator('form.join-form').count()) === 2, 'expected an email box in the hero and one in the closing block');
  expect(v.leaks.length === 0, `requests left localhost: ${v.leaks.join(', ')}`);
  await v.close();
});

// The database records that people agreed to exactly this wording (consent version 2026-10-20), so it must never drift.
const CONSENT = {
  pt: { consent: 'Só vamos mandar e-mail sobre o lançamento do Kilo. Você pode sair da lista quando quiser.', button: 'Entrar na lista de espera' },
  en: { consent: 'We will only email you about the Kilo launch. You can leave the list at any time.', button: 'Join the waitlist' },
};

await check('both boxes show the recorded consent wording and button label, in Portuguese and English', async () => {
  for (const lang of ['pt', 'en']) {
    const v = await visitor();
    await v.page.goto(base + (lang === 'en' ? '/?lang=en' : '/'));
    for (let i = 0; i < 2; i++) {
      const form = v.page.locator('form.join-form').nth(i);
      const consent = (await form.locator('.consent').innerText()).replace(/\s+/g, ' ');
      expect(consent.startsWith(CONSENT[lang].consent), `${lang} box ${i + 1} consent reads "${consent}"`);
      expect((await form.locator('button.join').innerText()).trim() === CONSENT[lang].button, `${lang} box ${i + 1} button reads "${await form.locator('button.join').innerText()}"`);
    }
    await v.close();
  }
});

await check('joining from the hero box sends the email, default iOS platform tag and Portuguese, and says Pronto', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  await join(v.page, 'ana@exemplo.com');
  await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  expect(v.sent.length === 1, `expected one join call, saw ${v.sent.length}`);
  const body = v.sent[0];
  expect(Object.keys(body).sort().join(',') === 'p_email,p_lang,p_origem,p_website', `unexpected RPC keys: ${Object.keys(body).join(',')}`);
  expect(body.p_email === 'ana@exemplo.com' && body.p_origem === 'ios' && body.p_lang === 'pt' && body.p_website === '', `sent ${JSON.stringify(body)}`);
  await v.close();
});

await check('picking Android updates the single-email note, syncs both forms and sends an android-tagged origem', async () => {
  const v = await visitor();
  await v.page.goto(base + '/?origem=ig-treino');
  const firstForm = v.page.locator('form.join-form').first();
  const secondForm = v.page.locator('form.join-form').nth(1);
  expect((await firstForm.locator('[data-platform-note]').innerText()).trim() === 'Um único e-mail quando o Kilo abrir na App Store. Sem spam.', 'default iOS note mismatch');
  await firstForm.locator('label.platform-opt', { hasText: 'Android' }).click();
  expect((await firstForm.locator('[data-platform-note]').innerText()).trim() === 'O Android vem depois. Um único e-mail quando chegar, sem spam.', 'Android note mismatch');
  expect(await secondForm.locator('input[name="platform"][value="android"]').isChecked(), 'closing form did not sync Android selection');
  await v.page.getByRole('button', { name: 'English' }).click();
  expect((await firstForm.locator('[data-platform-note]').innerText()).trim() === 'Android comes later. One single email when it arrives, no spam.', 'English Android note mismatch');
  await v.page.getByRole('button', { name: 'Português' }).click();
  await join(v.page, 'carlos@exemplo.com');
  await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  expect(v.sent.length === 1 && v.sent[0].p_origem === 'ig-treino-android', `sent ${JSON.stringify(v.sent[0])}`);
  expect(/^[a-z0-9][a-z0-9-]{0,39}$/.test(v.sent[0].p_origem), `invalid p_origem format: ${v.sent[0].p_origem}`);
  await v.close();
});

await check('a join answer with a place in line says "Você é o nº X da fila", in both languages', async () => {
  const v = await visitor({ reply: { ok: true, position: 1234 } });
  await v.page.goto(base + '/');
  await join(v.page, 'fila@exemplo.com');
  await v.page.getByText('Você é o nº 1.234 da fila').first().waitFor({ timeout: 4000 })
    .catch(() => { throw new Error('no place in line after joining'); });
  expect(await v.page.locator('.join-done h2', { hasText: 'Pronto' }).count() === 0, 'Pronto still shows next to the place');
  expect(await v.page.locator('.join-done:not([hidden]) img.gorilla').count() === 2, 'no cheering gorilla with the place');
  await v.page.getByRole('button', { name: 'English' }).click();
  await v.page.getByText("You're number 1,234 in line").first().waitFor({ timeout: 2000 })
    .catch(() => { throw new Error('the place in line is not in English'); });
  await v.close();
  // Switched to English first, and back to Portuguese after.
  const e = await visitor({ reply: { ok: true, position: 1234 } });
  await e.page.goto(base + '/');
  await e.page.getByRole('button', { name: 'English' }).click();
  await join(e.page, 'fila@exemplo.com');
  await e.page.getByText("You're number 1,234 in line").first().waitFor({ timeout: 4000 })
    .catch(() => { throw new Error('no place in line when joining in English'); });
  await e.page.getByRole('button', { name: 'Português' }).click();
  await e.page.getByText('Você é o nº 1.234 da fila').first().waitFor({ timeout: 2000 })
    .catch(() => { throw new Error('the place in line does not switch back to Portuguese'); });
  await e.close();
  // Anything but a whole number from 1 up shows the plain Pronto (the answer before the server change, or a broken one).
  for (const position of [undefined, 0, -3, 2.5, '12', null, 1e12]) {
    const w = await visitor({ reply: { ok: true, position } });
    await w.page.goto(base + '/');
    await join(w.page, 'fila@exemplo.com');
    await w.page.getByText('Pronto!').first().waitFor({ timeout: 4000 })
      .catch(() => { throw new Error(`position ${JSON.stringify(position)} does not show Pronto`); });
    await w.close();
  }
});

await check('joining from the closing box works the same way and hides both forms', async () => {
  const v = await visitor();
  await v.page.goto(base + '/?origem=ig-treino');
  await join(v.page, 'bia@exemplo.com', 1);
  await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  expect(v.sent[0]?.p_origem === 'ig-treino-ios', `sent ${JSON.stringify(v.sent[0])}`);
  expect((await v.page.locator('form.join-form:visible').count()) === 0, 'a form is still showing after joining');
  await v.close();
});

await check('a malformed email shows the fix-it message and sends nothing', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  await join(v.page, 'ana@exemplo');
  await v.page.getByText('Confira o e-mail. Parece que falta alguma coisa.').first().waitFor({ timeout: 3000 });
  expect(v.sent.length === 0, 'a join call was sent for a malformed email');
  await v.close();
});

await check('server answers show the same messages as the waitlist page (invalid, busy, failed)', async () => {
  const replies = [{ error: 'invalid-email' }, { error: 'busy' }, {}];
  const texts = ['Confira o e-mail. Parece que falta alguma coisa.', 'Muita gente entrando agora. Tente de novo em alguns minutos.', 'Não deu para enviar. Confira sua internet e tente de novo.'];
  for (let i = 0; i < replies.length; i++) {
    const v = await visitor({ reply: replies[i] });
    await v.page.goto(base + '/');
    await join(v.page, 'ana@exemplo.com');
    await v.page.getByText(texts[i]).first().waitFor({ timeout: 3000 });
    await v.close();
  }
});

await check('each short link opens the main page with its tag, and a join carries it', async () => {
  for (const [link, tag] of Object.entries(SHORT_LINKS)) {
    const v = await visitor();
    await v.page.goto(base + '/' + link);
    await v.page.waitForURL(u => u.pathname === '/' && u.searchParams.get('origem') === tag, { timeout: 4000 })
      .catch(() => { throw new Error(`/${link} ended at ${v.page.url()}`); });
    await join(v.page, 'ana@exemplo.com');
    await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
    expect(v.sent[0]?.p_origem === `${tag}-ios`, `/${link} joined with tag ${v.sent[0]?.p_origem}`);
    await v.close();
  }
  return '7 links';
});

await check('old /lista links forward to the main page keeping their query', async () => {
  for (const [from, query] of [['/lista', ''], ['/lista/', ''], ['/lista/?origem=ig-elas', '?origem=ig-elas'], ['/lista/?origem=tt-treino&lang=en', '?origem=tt-treino&lang=en']]) {
    const v = await visitor();
    await v.page.goto(base + from);
    await v.page.waitForURL(u => u.pathname === '/' && u.search === query, { timeout: 4000 })
      .catch(() => { throw new Error(`${from} ended at ${v.page.url()}`); });
    await v.close();
  }
});

await check('?lang=en and the English switch show the page in English, and a join sends en', async () => {
  const v = await visitor();
  await v.page.goto(base + '/?lang=en');
  expect((await v.page.getByRole('heading', { level: 1 }).innerText()).includes('learns from you'), 'headline is not English with ?lang=en');
  expect((await v.page.locator('html').getAttribute('lang')) === 'en', 'html lang is not en');
  await join(v.page, 'ana@example.com');
  await v.page.getByText('Done!').first().waitFor({ timeout: 4000 });
  expect(v.sent[0]?.p_lang === 'en', `sent lang ${v.sent[0]?.p_lang}`);
  await v.close();
  const w = await visitor();
  await w.page.goto(base + '/');
  await w.page.getByRole('button', { name: 'English' }).click();
  expect((await w.page.getByRole('heading', { level: 1 }).innerText()).includes('learns from you'), 'switch did not change the headline');
  for (const text of ['Be one of the first to use Kilo.', 'Site and waitlist privacy', 'Your email']) {
    expect((await w.page.getByText(text, { exact: true }).count()) > 0, `"${text}" missing after switching to English`);
  }
  await w.page.getByRole('button', { name: 'Português' }).click();
  // An error on screen is translated, not dropped, when the language changes.
  await join(w.page, 'ana@exemplo');
  await w.page.getByText('Confira o e-mail. Parece que falta alguma coisa.').first().waitFor();
  await w.page.getByRole('button', { name: 'English' }).click();
  await w.page.getByText('Check the email. It looks like something is missing.').first().waitFor();
  await w.page.getByRole('button', { name: 'Português' }).click();
  expect((await w.page.getByRole('heading', { level: 1 }).innerText()).includes('aprende com você'), 'switch did not change back');
  await w.close();
});

await check('"O Kilo aprende com você" explains the three things Kilo learns', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const section = v.page.locator('section#aprende');
  await section.getByRole('heading', { level: 2, name: 'O Kilo aprende com você' }).waitFor();
  const titles = await section.getByRole('heading', { level: 3 }).allInnerTexts();
  expect(JSON.stringify(titles) === JSON.stringify(['A carga da próxima série', 'Seu gasto diário real', 'Check-in semanal']), `blocks read ${JSON.stringify(titles)}`);
  await v.close();
});

await check('Treino, Alimentação and Meta e peso each show a loaded app screenshot and two lines', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const cards = v.page.locator('section#telas figure');
  expect((await cards.count()) === 3, `expected 3 screens, saw ${await cards.count()}`);
  const names = [];
  for (let i = 0; i < 3; i++) {
    const card = cards.nth(i);
    await card.scrollIntoViewIfNeeded();
    const img = card.locator('img');
    await v.page.waitForFunction(el => el.complete && el.naturalWidth > 0, await img.elementHandle(), { timeout: TIMEOUT })
      .catch(() => { throw new Error(`screen ${i + 1} image did not load`); });
    expect(((await img.getAttribute('alt')) || '').length > 20, `screen ${i + 1} has no real alt text`);
    names.push((await card.getByRole('heading', { level: 3 }).innerText()).trim());
    expect((await card.locator('p').count()) === 2, `screen ${i + 1} should have two lines`);
  }
  expect(JSON.stringify(names) === JSON.stringify(['Treino', 'Alimentação', 'Meta e peso']), `screens read ${JSON.stringify(names)}`);
  expect(v.leaks.length === 0, `requests left localhost: ${v.leaks.join(', ')}`);
  await v.close();
});

await check('six extras, the privacy promise and the six-question FAQ are on the page', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  expect((await v.page.locator('section#extras li').count()) === 6, `expected 6 extras, saw ${await v.page.locator('section#extras li').count()}`);
  await v.page.getByRole('heading', { name: 'No app: sem anúncios, sem rastreamento' }).waitFor();
  const questions = v.page.locator('section#perguntas summary');
  expect((await questions.count()) === 6, `expected 6 questions, saw ${await questions.count()}`);
  const android = v.page.locator('section#perguntas details', { hasText: 'Tem para Android?' });
  const answer = android.locator('p');
  expect(!(await answer.isVisible()), 'answers should start closed');
  await android.locator('summary').click();
  expect((await answer.innerText()).trim() === 'Primeiro no iPhone. O Android vem depois: escolha Android na lista de espera e avisamos.', `Android answer reads "${await answer.innerText()}"`);
  await v.close();
});

// The page's words as site.js holds them, so the checks compare the page with the table instead of trusting it.
const TEXT = (() => {
  const js = fs.readFileSync(path.join(ROOT, 'assets/site.js'), 'utf8');
  const start = js.indexOf('var TEXT = ') + 'var TEXT = '.length;
  return Function(`return ${js.slice(start, js.indexOf('\n  };', start) + 4)}`)();
})();

await check('every text and image description shows its own words in Portuguese and in English', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const read = () => v.page.evaluate(() => ({
    texts: [...document.querySelectorAll('[data-t]')].map(el => [el.getAttribute('data-t'), el.textContent]),
    alts: [...document.querySelectorAll('[data-t-alt]')].map(el => [el.getAttribute('data-t-alt'), el.getAttribute('alt')]),
    labels: [...document.querySelectorAll('[data-t-aria]')].map(el => [el.getAttribute('data-t-aria'), el.getAttribute('aria-label')]),
  }));
  const seen = {};
  for (const lang of ['pt', 'en']) {
    if (lang === 'en') await v.page.getByRole('button', { name: 'English' }).click();
    const { texts, alts, labels } = await read();
    expect(labels.length > 0, 'no translated button labels found');
    for (const [key, text] of [...texts, ...alts, ...labels]) {
      expect(typeof TEXT[lang][key] === 'string' && TEXT[lang][key].trim() !== '', `${lang} has no words for "${key}"`);
      expect(text === TEXT[lang][key], `${lang} "${key}" shows "${text}"`);
    }
    seen[lang] = new Map([...texts, ...alts, ...labels]);
  }
  const untranslated = [...seen.pt].filter(([key, text]) => seen.en.get(key) === text).map(([key]) => key);
  expect(untranslated.length === 0, `same words in both languages: ${untranslated.join(', ')}`);
  expect(seen.pt.size >= 60, `expected the whole page to use the text table, saw ${seen.pt.size} keys`);
  await v.close();
  return `${seen.pt.size} keys`;
});

await check('the app screens below the hero are whole phone pictures that load, each with its own description', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const shots = v.page.locator('#telas img.phone-shot');
  expect((await shots.count()) === 3, `expected 3 phone pictures, found ${await shots.count()}`);
  for (const shot of await shots.all()) {
    await shot.scrollIntoViewIfNeeded();
    await v.page.waitForFunction(el => el.complete && el.naturalWidth > 0, await shot.elementHandle(), { timeout: TIMEOUT })
      .catch(async () => { throw new Error(`${await shot.getAttribute('src')} did not load`); });
    expect(((await shot.getAttribute('alt')) || '').length > 20, `${await shot.getAttribute('src')} has no real description`);
  }
  await v.close();
});

await check('the price block sits after the privacy promise, in both languages, with sources and no brand names', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const order = await v.page.evaluate(() => [...document.querySelectorAll('main > section')].map(el => el.id || el.className));
  const at = order.indexOf('precos');
  expect(at > 0 && order[at - 1] === 'privacidade', `sections run ${order.join(' > ')}`);
  const block = v.page.locator('section#precos');
  // Apps and companies behind the prices (the sources in the comment) and the apps Kilo is usually compared with.
  const BRANDS = ['MacroFactor', 'Carbon', 'Fitbod', 'Alpha Progression', 'Cronoshare', 'Plusdin', 'Liftoff', 'Tracked', 'MyFitnessPal'];
  for (const [lang, title] of [['pt', 'Quanto custaria tudo isso?'], ['en', 'What would all this cost?']]) {
    if (lang === 'en') await v.page.getByRole('button', { name: 'English' }).click();
    await block.getByRole('heading', { level: 2, name: title }).waitFor();
    expect((await block.locator('li').count()) === 4, `${lang}: expected 3 prices and Kilo`);
    expect((await block.locator('li.kilo').innerText()).includes('R$ 0'), `${lang}: Kilo's price is not R$ 0`);
    const page = (await v.page.locator('body').innerText()).toLowerCase();
    const named = BRANDS.filter(name => page.includes(name.toLowerCase()));
    expect(named.length === 0, `${lang}: brand names on the page: ${named.join(', ')}`);
  }
  // Every source line in the comment beside the block has its link and check date, and each shown number is in the notes.
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const section = html.slice(html.indexOf('<section class="band prices"'), html.indexOf('</section>', html.indexOf('<section class="band prices"')));
  const notes = section.slice(section.indexOf('<!--'), section.indexOf('-->'));
  const lines = notes.split('\n').filter(line => line.trim().startsWith('- '));
  expect(lines.length >= 3, `expected a source line per price, saw ${lines.length}`);
  for (const line of lines) expect(/\| https:\/\/\S+ \| checked \d{4}-\d{2}-\d{2}/.test(line), `source line without link or date: ${line.trim()}`);
  expect(!/apps\.apple\.com\/br\/app\/(?!id\d)/.test(notes), 'an App Store link carries the app name (use /app/id<number>)');
  for (const figure of ['199,90', '399,90', '599,90', 'R$ 600 to R$ 1.800']) expect(notes.includes(figure), `the notes do not back ${figure}`);
  await v.close();
});

await check('the gorilla is in the hero, by the learn blocks and at the closing box, and each one moves', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  for (const spot of ['.hero .phone-stage', '#aprende', '.closing-text']) {
    const gorilla = v.page.locator(`${spot} img.gorilla`).first();
    // A moving element never counts as stable for Playwright's own scrolling, so scroll it in directly.
    await gorilla.evaluate(el => el.scrollIntoView({ block: 'center' }));
    expect(await gorilla.isVisible(), `no gorilla showing in ${spot}`);
    await v.page.waitForFunction(el => el.complete && el.naturalWidth > 0, await gorilla.elementHandle(), { timeout: TIMEOUT })
      .catch(() => { throw new Error(`the ${spot} gorilla image did not load`); });
    expect(((await gorilla.getAttribute('alt')) || '').length > 10, `the ${spot} gorilla has no alt text`);
    await v.page.waitForFunction(el => getComputedStyle(el).animationName !== 'none', await gorilla.elementHandle(), { timeout: TIMEOUT })
      .catch(() => { throw new Error(`the ${spot} gorilla just stands there`); });
    // He moves for a few seconds, then rests: no endless motion next to the form (WCAG 2.2.2).
    const rounds = await gorilla.evaluate(el => getComputedStyle(el).animationIterationCount);
    expect(rounds !== 'infinite', `the ${spot} gorilla never stops moving`);
  }
  await v.close();
});

await check('the cheering gorilla shows next to Pronto after a successful join', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const cheer = v.page.locator('.join-done img.gorilla').first();
  expect(!(await cheer.isVisible()), 'the cheering gorilla shows before anyone joined');
  await join(v.page, 'ana@exemplo.com');
  await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  await cheer.waitFor({ state: 'visible', timeout: 3000 }).catch(() => { throw new Error('no cheering gorilla after joining'); });
  await v.page.waitForFunction(el => getComputedStyle(el).animationName !== 'none', await cheer.elementHandle(), { timeout: TIMEOUT })
    .catch(() => { throw new Error('the cheering gorilla does not move'); });
  expect((await v.page.locator('.join-done img.gorilla:visible').count()) === 2, 'the closing box has no cheering gorilla after joining');
  // A screen reader lands on the success box: it must hear "Pronto!" first, not the picture.
  const first = await v.page.locator('.join-done').first().evaluate(el => el.firstElementChild.tagName);
  expect(first === 'H2', `the success box starts with a ${first}, not the Pronto heading`);
  await v.close();
});

await check('with reduce motion on, the gorillas hold still', async () => {
  const v = await visitor({ reducedMotion: 'reduce' });
  await v.page.goto(base + '/');
  // Bring each page gorilla into view so its move is asked for, then check it still holds still.
  for (const el of await v.page.locator('img.gorilla:visible').all()) {
    await el.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await v.page.waitForFunction(node => node.classList.contains('play'), await el.elementHandle(), { timeout: TIMEOUT });
    const name = await el.evaluate(node => getComputedStyle(node).animationName);
    expect(name === 'none', `a gorilla in view still plays ${name}`);
  }
  const names = await v.page.locator('img.gorilla').evaluateAll(els => els.map(el => getComputedStyle(el).animationName));
  expect(names.length >= 5, `expected the 3 page gorillas and 2 cheering ones, saw ${names.length}`);
  expect(names.every(n => n === 'none'), `some gorillas still move: ${names.join(', ')}`);
  await v.close();
});

await check('on the smallest phones the hero gorilla stays on screen and off the email box', async () => {
  const v = await visitor({ viewport: { width: 320, height: 640 } });
  await v.page.goto(base + '/');
  const g = await v.page.locator('.gorilla.wave').boundingBox();
  const form = await v.page.locator('.hero .join-box').boundingBox();
  expect(g.x >= 0 && g.x + g.width <= 320, `the gorilla runs from ${Math.round(g.x)}px to ${Math.round(g.x + g.width)}px on a 320px screen`);
  expect(g.y >= form.y + form.height, 'the gorilla overlaps the email box');
  await v.close();
});

await check('the hero phone turns from its back to its front once it is on screen, then rests as the still picture', async () => {
  const v = await visitor();
  // Records every change to the phone box, so a turn that ends early (an error, a stall) shows as too short.
  await v.page.addInitScript(() => {
    window.turnLog = [];
    // Watches the whole document from the first byte: the turn can start before DOMContentLoaded.
    new MutationObserver(records => {
      const box = records.map(r => r.target).find(el => el.classList && el.classList.contains('phone-3d'));
      if (box) window.turnLog.push({ t: performance.now(), cls: box.className, first: !!box.querySelector('.phone-first'), canvas: !!box.querySelector('.phone-anim') });
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  });
  await v.page.goto(base + '/');
  await v.page.waitForFunction(() => window.turnLog.some(e => e.cls.includes('turning')) && window.turnLog.at(-1).cls === 'phone-3d', null, { timeout: TIMEOUT })
    .catch(async () => { throw new Error(`the turn never ran to its end: ${JSON.stringify(await v.page.evaluate(() => window.turnLog))}`); });
  const log = await v.page.evaluate(() => window.turnLog);
  expect(log.some(e => e.cls.includes('waiting') && e.first), `the back of the phone did not stand in while the video loaded: ${JSON.stringify(log)}`);
  const from = log.find(e => e.cls.includes('turning') && e.canvas).t;
  const to = log.find(e => e.t > from && e.cls === 'phone-3d').t;
  expect(to - from > 2200, `the turn lasted ${Math.round(to - from)} ms; the video is 2.7 s, so it stopped early`);
  const still = await v.page.locator('.phone-3d .phone-still').evaluate(el => ({ opacity: getComputedStyle(el).opacity, left: el.parentNode.children.length }));
  expect(still.opacity === '1' && still.left === 1, `after the turn the box holds ${still.left} elements and the still's opacity is ${still.opacity}`);
  expect(v.leaks.length === 0, `requests left localhost: ${v.leaks.join(', ')}`);
  await v.close();
});

await check('sections slide in as they come into view', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const faq = v.page.locator('section#perguntas');
  expect(await faq.evaluate(el => el.classList.contains('reveal') && !el.classList.contains('in')), 'the FAQ is not waiting to slide in');
  await faq.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await v.page.waitForFunction(() => document.querySelector('section#perguntas').classList.contains('in'), null, { timeout: TIMEOUT })
    .catch(() => { throw new Error('the FAQ never slid in'); });
  await v.close();
});

await check('on a phone, the join bar shows once the hero email box is gone and hides by either email box', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  const bar = v.page.locator('.join-bar');
  expect(!(await bar.isVisible()), 'the join bar shows next to the hero email box');
  await v.page.locator('section#telas').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await bar.waitFor({ state: 'visible', timeout: TIMEOUT }).catch(() => { throw new Error('no join bar after scrolling past the hero'); });
  await v.page.locator('#email-end').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await bar.waitFor({ state: 'hidden', timeout: TIMEOUT }).catch(() => { throw new Error('the join bar stays over the closing email box'); });
  // It starts leaving a bar's height before the closing box arrives, so it is gone by the time the box is under it.
  await v.page.locator('section#telas').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await bar.waitFor({ state: 'visible', timeout: TIMEOUT });
  await v.page.evaluate(() => { const box = document.querySelector('#email-end').closest('[data-join]'); window.scrollBy({ top: box.getBoundingClientRect().top - innerHeight - 20, behavior: 'instant' }); });
  await v.page.waitForFunction(() => !document.querySelector('.join-bar').classList.contains('show'), null, { timeout: TIMEOUT })
    .catch(() => { throw new Error('the join bar is still coming up as the closing box arrives under it'); });
  // Keyboard focus never lands under the bar. (Wait for the bar to be fully up: one that is leaving still counts as visible.)
  await v.page.locator('section#telas').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await v.page.waitForFunction(() => document.querySelector('.join-bar').classList.contains('show'), null, { timeout: TIMEOUT });
  await v.page.waitForTimeout(400);
  await v.page.evaluate(() => {
    const summary = document.querySelector('#perguntas summary');
    window.scrollBy({ top: summary.getBoundingClientRect().top - innerHeight + 30, behavior: 'instant' });
    summary.focus();
  });
  // Let the focus scroll and the section's slide-in finish.
  await v.page.waitForFunction(() => new Promise(done => { const y = scrollY; setTimeout(() => done(scrollY === y), 300); }), null, { timeout: TIMEOUT });
  await v.page.waitForTimeout(700);
  const hidden = await v.page.evaluate(() => document.querySelector('#perguntas summary').getBoundingClientRect().bottom - document.querySelector('.join-bar').getBoundingClientRect().top);
  expect(hidden <= 0, `a focused question sits ${hidden}px under the join bar`);
  await v.page.locator('section#telas').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await bar.getByRole('button').click();
  await v.page.waitForFunction(() => document.activeElement && document.activeElement.id === 'email-end', null, { timeout: TIMEOUT })
    .catch(() => { throw new Error('tapping the bar does not put the cursor in the closing email box'); });
  await v.close();
});

await check('on a computer, the QR card slides in with the page tag, never covers an email box, and closes', async () => {
  const v = await visitor({ viewport: { width: 1440, height: 900 } });
  await v.page.goto(base + '/?origem=ig-treino');
  const card = v.page.locator('.qr-card');
  await card.waitFor({ state: 'visible', timeout: TIMEOUT }).catch(() => { throw new Error('no QR card on a wide screen'); });
  expect((await card.locator('img').getAttribute('src')).endsWith('/assets/qr/ig-treino.svg'), 'the QR code drops the page tag');
  const closeBox = await card.getByRole('button', { name: 'Fechar' }).boundingBox();
  expect(closeBox && closeBox.width >= 43.5 && closeBox.height >= 43.5, `the QR card's close button is ${Math.round(closeBox?.width)} x ${Math.round(closeBox?.height)} px, under 44`);
  expect(!(await v.page.locator('.join-bar').isVisible()), 'the phone join bar shows on a computer');
  const overlaps = async () => v.page.evaluate(() => {
    const c = document.querySelector('.qr-card');
    if (c.hidden || getComputedStyle(c).visibility === 'hidden') return false;
    const a = c.getBoundingClientRect();
    return [...document.querySelectorAll('[data-join]')].some(box => { const b = box.getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; });
  });
  for (const y of [0, 0.5, 1]) {
    await v.page.evaluate(f => window.scrollTo({ top: f * document.documentElement.scrollHeight, behavior: 'instant' }), y);
    await v.page.waitForTimeout(400);
    expect(!(await overlaps()), `the QR card covers an email box at ${y * 100}% down the page`);
  }
  await v.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await card.waitFor({ state: 'visible', timeout: TIMEOUT });
  await card.getByRole('button', { name: 'Fechar' }).focus();
  await v.page.keyboard.press('Enter');
  await card.waitFor({ state: 'hidden', timeout: TIMEOUT }).catch(() => { throw new Error('the QR card does not close'); });
  expect(await v.page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null), 'closing the QR card drops keyboard focus');
  await v.close();
  const phone = await visitor();
  await phone.page.goto(base + '/');
  await phone.page.waitForTimeout(1500);
  expect(!(await phone.page.locator('.qr-card').isVisible()), 'the QR card shows on a phone');
  await phone.close();
});

await check('with reduce motion on, the phone is a still picture and nothing turns or slides', async () => {
  const v = await visitor({ reducedMotion: 'reduce' });
  await v.page.goto(base + '/');
  await v.page.waitForTimeout(300);
  const state = await v.page.evaluate(() => ({
    video: !!document.querySelector('.phone-3d .phone-anim') || document.querySelector('.phone-3d').className !== 'phone-3d',
    still: getComputedStyle(document.querySelector('.phone-3d .phone-still')).opacity,
    reveal: document.querySelectorAll('.reveal').length,
  }));
  expect(!state.video && state.still === '1', `the phone moves: ${JSON.stringify(state)}`);
  expect(state.reveal === 0, `${state.reveal} sections still slide in`);
  await v.page.locator('section#telas').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  const bar = v.page.locator('.join-bar');
  await bar.waitFor({ state: 'visible', timeout: TIMEOUT });
  expect((await bar.evaluate(el => getComputedStyle(el).transitionDuration)).split(',').every(d => parseFloat(d) === 0), 'the join bar still slides');
  await v.close();
});

await check('every short-link tag has its QR code and is in the page\'s QR list', async () => {
  const js = fs.readFileSync(path.join(ROOT, 'assets/site.js'), 'utf8');
  const listed = JSON.parse(js.match(/var QR_TAGS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  for (const tag of [...Object.values(SHORT_LINKS), 'kilo']) {
    expect(fs.existsSync(path.join(ROOT, 'assets/qr', tag + '.svg')), `no assets/qr/${tag}.svg (run tools/make-qr.py)`);
  }
  const tags = Object.values(SHORT_LINKS);
  expect(listed.length === tags.length && tags.every(tag => listed.includes(tag)), `QR_TAGS ${listed} differs from the short links ${tags}`);
});

await check('printed, and without JavaScript, the whole page shows and the phone is a still picture', async () => {
  const v = await visitor({ viewport: { width: 1280, height: 800 } });
  await v.page.goto(base + '/');
  await v.page.waitForTimeout(600);
  await v.page.emulateMedia({ media: 'print' });
  const faint = await v.page.evaluate(() => [...document.querySelectorAll('main > section')].filter(el => getComputedStyle(el).opacity !== '1').map(el => el.id));
  expect(faint.length === 0, `printing leaves these sections blank: ${faint.join(', ')}`);
  await v.close();
  const off = await visitor({ javaScriptEnabled: false });
  await off.page.goto(base + '/');
  const state = await off.page.evaluate(() => ({
    turn: getComputedStyle(document.querySelector('.phone-3d .phone-still')).opacity,
    faint: [...document.querySelectorAll('main > section')].filter(el => getComputedStyle(el).opacity !== '1').length,
    card: getComputedStyle(document.querySelector('.qr-card')).display,
    bar: getComputedStyle(document.querySelector('.join-bar')).visibility,
  }));
  expect(state.turn === '1' && state.faint === 0 && state.card === 'none' && state.bar === 'hidden', `without JavaScript: ${JSON.stringify(state)}`);
  await off.close();
});

const SITE = 'https://kiloapp.com.br';

await check('Google and link previews get a title, description, share picture and language links', async () => {
  const v = await visitor();
  await v.page.goto(base + '/');
  // Search Console stops working if its verification line goes.
  expect(await v.page.locator('meta[name="google-site-verification"][content="JB0icznXjMPfvIVYDGBB1DTZ3tq9r_tYloRaIn0Gd7U"]').count() === 1, 'the Search Console verification line is missing');
  const head = () => v.page.evaluate(() => {
    const meta = key => (document.querySelector(`meta[property="${key}"], meta[name="${key}"]`) || {}).content;
    return {
      title: document.title, description: meta('description'), ogTitle: meta('og:title'), ogDescription: meta('og:description'),
      ogImage: meta('og:image'), ogUrl: meta('og:url'), ogType: meta('og:type'), locale: meta('og:locale'), card: meta('twitter:card'),
      imageAlt: meta('og:image:alt'), width: meta('og:image:width'), height: meta('og:image:height'),
      alternates: [...document.querySelectorAll('meta[property="og:locale:alternate"]')].map(m => m.content),
      canonical: (document.querySelector('link[rel=canonical]') || {}).href,
      hreflang: Object.fromEntries([...document.querySelectorAll('link[rel=alternate][hreflang]')].map(l => [l.hreflang, l.href])),
    };
  });
  const pt = await head();
  expect(pt.title === TEXT.pt.docTitle && pt.description === TEXT.pt.docDescription, 'Portuguese title or description differs from the text table');
  expect(/app de treino e dieta/.test(pt.title) && pt.description.length >= 70 && pt.description.length <= 200, `title or description off: ${pt.title} / ${pt.description.length} chars`);
  expect(pt.ogTitle === pt.title && pt.ogDescription && pt.ogType === 'website' && pt.ogUrl === SITE + '/', `share tags missing: ${JSON.stringify(pt)}`);
  expect(pt.ogImage === SITE + '/assets/img/compartilhar.jpg' && pt.width === '1200' && pt.height === '630' && pt.imageAlt, `share picture tags: ${pt.ogImage} ${pt.width}x${pt.height}`);
  expect(pt.card === 'summary_large_image' && pt.locale === 'pt_BR' && pt.alternates.includes('en_US'), 'large card or locales missing');
  expect(pt.canonical === SITE + '/', `canonical is ${pt.canonical}`);
  expect(pt.hreflang['pt-BR'] === SITE + '/' && pt.hreflang.en === SITE + '/?lang=en' && pt.hreflang['x-default'] === SITE + '/', `language links: ${JSON.stringify(pt.hreflang)}`);
  const picture = await v.page.evaluate(async () => {
    const img = new Image(); img.src = '/assets/img/compartilhar.jpg'; await img.decode();
    return [img.naturalWidth, img.naturalHeight, (await (await fetch('/assets/img/compartilhar.jpg')).blob()).size];
  });
  expect(picture[0] === 1200 && picture[1] === 630 && picture[2] < 300000, `share picture is ${picture.join(' x ')} bytes`);
  // A broken details block must not stop the page from switching language.
  await v.page.route(base + '/', async route => {
    const res = await route.fetch();
    route.fulfill({ response: res, body: (await res.text()).replace('"@graph": [', '"@graph": [,') });
  });
  await v.page.goto(base + '/');
  await v.page.getByRole('button', { name: 'English' }).click();
  expect(await v.page.locator('#headline').textContent() === TEXT.en.headline, 'a broken details block stops the English switch');
  await v.page.unroute(base + '/');
  await v.page.goto(base + '/?lang=en');
  const en = await head();
  expect(en.title === TEXT.en.docTitle && en.description === TEXT.en.docDescription && en.ogTitle === en.title, `English title: ${en.title}`);
  expect(en.canonical === SITE + '/?lang=en' && en.ogUrl === SITE + '/?lang=en', `English canonical is ${en.canonical}`);
  await v.close();
});

await check('the sitemap lists the public pages, robots points to it, and link pages stay out of search', async () => {
  const get = async url => { const r = await fetch(base + url); return { status: r.status, text: await r.text() }; };
  const robots = await get('/robots.txt');
  expect(robots.status === 200 && robots.text.includes(`Sitemap: ${SITE}/sitemap.xml`), 'robots.txt does not point to the sitemap');
  expect(!/Disallow:\s*\/\s*$/m.test(robots.text), 'robots.txt blocks the whole site');
  const sitemap = await get('/sitemap.xml');
  const listed = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  expect(sitemap.status === 200 && listed.includes(SITE + '/') && listed.includes(SITE + '/privacidade/') && listed.includes(SITE + '/lista/privacidade/'), `sitemap lists ${listed}`);
  expect(sitemap.text.includes(`hreflang="en" href="${SITE}/?lang=en"`), 'sitemap has no English alternate');
  for (const page of [...Object.keys(SHORT_LINKS), 'lista', 'lista/sair']) {
    expect(!listed.some(url => url.startsWith(`${SITE}/${page}/`) && !url.includes('privacidade')), `sitemap lists /${page}/`);
    const html = fs.readFileSync(path.join(ROOT, page, 'index.html'), 'utf8');
    expect(/<meta name="robots" content="noindex/.test(html), `/${page}/ can show up in search`);
    // Google: never noindex and a canonical together.
    expect(!/rel="canonical"/.test(html), `/${page}/ has noindex and a canonical`);
  }
  for (const page of ['', 'privacidade/', 'lista/privacidade/']) {
    const html = fs.readFileSync(path.join(ROOT, page, 'index.html'), 'utf8');
    expect(!/name="robots"/.test(html), `/${page} is in the sitemap but kept out of search`);
    expect(html.includes(`<link rel="canonical" href="${SITE}/${page}">`), `/${page} lacks static canonical`);
  }
});

await check('the app and FAQ details for Google match the visible page, in both languages', async () => {
  const v = await visitor();
  for (const lang of ['pt', 'en']) {
    await v.page.goto(base + (lang === 'en' ? '/?lang=en' : '/'));
    const { data, faq } = await v.page.evaluate(() => ({
      data: [...document.querySelectorAll('script[type="application/ld+json"]')].map(el => JSON.parse(el.textContent)),
      faq: [...document.querySelectorAll('#perguntas details')].map(d => [d.querySelector('summary').textContent, d.querySelector('p').textContent]),
    }));
    const nodes = data.flatMap(d => d['@graph'] || [d]);
    const byType = type => nodes.find(n => n['@type'] === type);
    const site = byType('WebSite'), app = byType('SoftwareApplication'), page = byType('FAQPage');
    const t = lang === 'en' ? TEXT.en : TEXT.pt;
    expect(site && site.name === 'Kilo' && site.url === SITE + '/' && site.description === t.docDescription, `${lang}: site details ${JSON.stringify(site)}`);
    expect(app && app.name === 'Kilo' && app.applicationCategory === 'HealthApplication' && /iOS/.test(app.operatingSystem) && app.offers?.price === '0' && app.offers?.priceCurrency === 'BRL' && app.offers?.availability === 'https://schema.org/PreOrder' && app.description === t.appDescription && Array.isArray(app.featureList) && app.featureList.length >= 5, `${lang}: app details ${JSON.stringify(app)}`);
    expect(!JSON.stringify(data).includes('aggregateRating') && !JSON.stringify(data).includes('"review"'), `${lang}: fake ratings or reviews in JSON-LD`);
    expect(page && page.mainEntity.length === faq.length, `${lang}: FAQ details have ${page && page.mainEntity.length} questions, page has ${faq.length}`);
    page.mainEntity.forEach((q, i) => {
      expect(q['@type'] === 'Question' && q.name === faq[i][0] && q.acceptedAnswer.text === faq[i][1], `${lang}: question ${i + 1} differs from the page`);
    });
    expect(page.inLanguage === (lang === 'en' ? 'en' : 'pt-BR'), `${lang}: FAQ language is ${page.inLanguage}`);
  }
  await v.close();
});

// The TACO food pages, built by tools/build-pages.mjs from data/taco.json (the app's own food data, copied in).
const TACO = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/taco.json'), 'utf8'));
const FOOD_DIR = path.join(ROOT, 'alimentos');
const foodPages = fs.readdirSync(FOOD_DIR, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
const ptNumber = (n, digits) => n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

await check('every TACO food has one page with the app\'s numbers, the credit line, its own title and description, and the seo-food box', async () => {
  expect(TACO.foods.length === 591 && foodPages.length === TACO.foods.length, `${TACO.foods.length} foods, ${foodPages.length} pages`);
  const titles = new Set(), descriptions = new Set();
  const byName = new Map();
  for (const slug of foodPages) {
    const html = fs.readFileSync(path.join(FOOD_DIR, slug, 'index.html'), 'utf8');
    const name = html.match(/nome na tabela: “([^”]+)”/)?.[1]?.replace(/&amp;/g, '&');
    // The page drops the table's footnote marks ("Cerveja, pilsen 2").
    const food = TACO.foods.find(f => f.name.replace(/(?<!tipo) \d$/, '') === name);
    expect(food && !byName.has(name), `/alimentos/${slug}/ does not match exactly one food (${name})`);
    byName.set(name, slug);
    const shown = key => html.match(new RegExp(`data-${key}>([^<]+)<`))?.[1];
    const want = { kcal: ptNumber(food.kcal, 0), protein: ptNumber(food.protein, 1) + ' g', carbs: ptNumber(food.carbs, 1) + ' g', fat: ptNumber(food.fat, 1) + ' g' };
    for (const key of Object.keys(want)) expect(shown(key) === want[key], `/alimentos/${slug}/ shows ${key} ${shown(key)}, the data says ${want[key]}`);
    const title = html.match(/<title>([^<]+)<\/title>/)[1], description = html.match(/<meta name="description" content="([^"]+)">/)[1];
    expect(!titles.has(title) && !descriptions.has(description), `/alimentos/${slug}/ repeats a title or description`);
    titles.add(title); descriptions.add(description);
    expect(description.includes(`${want.kcal} kcal em 100 g, com ${want.protein} de proteína, ${want.carbs} de carboidrato e ${want.fat} de gordura`), `/alimentos/${slug}/ description numbers: ${description}`);
    // About 60 characters show in Google; only names that are long on their own go over, with nothing added but ": calorias".
    expect(title.length <= 60 || title === html.match(/<h1>([^<]+)<\/h1>/)[1] + ': calorias', `/alimentos/${slug}/ title is ${title.length} characters: ${title}`);
    // Names read as people say them: no dangling "de" or "para", no table footnote marks.
    const heading = html.match(/<h1>([^<]+)<\/h1>/)[1];
    expect(!/ (de|do|da|para|com|em|e)$/.test(heading) && !/(?<!tipo) \d$/.test(heading) && title.startsWith(heading + ':'), `/alimentos/${slug}/ is called "${heading}"`);
    expect(html.includes(`<link rel="canonical" href="${SITE}/alimentos/${slug}/">`) && !/name="robots"/.test(html), `/alimentos/${slug}/ canonical or robots`);
    expect(html.includes('Fonte: <a href=') && html.includes('Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada. NEPA–UNICAMP, Campinas, 2011'), `/alimentos/${slug}/ lacks the TACO credit`);
    expect(html.includes('href="/?origem=seo-food"') && html.includes('O Kilo registra isso com um toque') && html.includes('<a class="brand" href="/">'), `/alimentos/${slug}/ lacks the tagged box or the link home`);
    for (const [, link] of html.matchAll(/href="(\/alimentos\/[^"#]*)/g)) expect(fs.existsSync(path.join(ROOT, link, 'index.html')), `/alimentos/${slug}/ links to missing ${link}`);
  }
  expect(byName.size === TACO.foods.length, 'some foods have no page');
  // The copy matches the printed table (TACO 4th edition, Tabela 1), checked by hand for these rows; "Tr" and "NA" are 0.
  const BOOK = [['Arroz, integral, cozido', 124, 2.6, 25.8, 1.0], ['Pão, trigo, francês', 300, 8.0, 58.6, 3.1], ['Milho, amido, cru', 361, 0.6, 87.1, 0],
    ['Batata, inglesa, cozida', 52, 1.2, 11.9, 0], ['Batata, frita, tipo chips, industrializada', 543, 5.6, 51.2, 36.6], ['Aveia, flocos, crua', 394, 13.9, 66.6, 8.5]];
  for (const [name, kcal, protein, carbs, fat] of BOOK) {
    const food = TACO.foods.find(f => f.name === name);
    expect(food && food.kcal === kcal && food.protein === protein && food.carbs === carbs && food.fat === fat, `${name} differs from the book: ${JSON.stringify(food)}`);
  }
  // The database keeps only well-formed tags.
  expect(/^[a-z0-9][a-z0-9-]{0,39}$/.test('seo-food'), 'seo-food is not a valid tag');
  return `${foodPages.length} pages`;
});

await check('the food index lists every food page by category, and the sitemap lists them all', async () => {
  const index = fs.readFileSync(path.join(FOOD_DIR, 'index.html'), 'utf8');
  const linked = [...index.matchAll(/<li><a href="\/alimentos\/([^"/]+)\/">/g)].map(m => m[1]);
  expect(linked.length === foodPages.length && new Set(linked).size === linked.length && foodPages.every(s => linked.includes(s)), `index links ${linked.length} foods`);
  for (const c of TACO.categories) expect(index.includes(`>${c.name.replace(/&/g, '&amp;')}</h2>`), `index has no ${c.name} heading`);
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  expect(listed.includes(SITE + '/alimentos/') && foodPages.every(s => listed.includes(`${SITE}/alimentos/${s}/`)), 'sitemap misses food pages');
  expect(new Set(listed).size === listed.length, 'sitemap repeats an address');
  const main = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  expect(main.includes('href="/alimentos/"'), 'the main page does not link to the food pages');
});

await check('a food page reads well on a phone in light and dark mode, and its box opens the form tagged seo-food', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 360, height: 740 } });
    for (const url of ['/alimentos/', '/alimentos/arroz-integral-cozido/', '/alimentos/margarina-com-oleo-interesterificado-sem-sal-65-por-cento-de-lipideos/']) {
      await v.page.goto(base + url);
      const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide <= 0, `${url} (${colorScheme}) scrolls sideways by ${wide}px`);
    }
    await v.page.goto(base + '/alimentos/arroz-integral-cozido/');
    expect(await v.page.getByRole('heading', { level: 1 }).textContent() === 'Arroz integral cozido', 'food heading');
    expect((await v.page.locator('[data-kcal]').textContent()) === '124', 'calories on the page');
    const bg = await v.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(colorScheme === 'dark' ? bg === 'rgb(23, 26, 25)' : bg === 'rgb(245, 244, 238)', `${colorScheme} background ${bg}`);
    if (colorScheme === 'light') {
      await v.page.getByRole('link', { name: 'Entrar na lista de espera' }).click();
      await v.page.waitForURL(base + '/?origem=seo-food');
      await join(v.page, 'ana@exemplo.com');
      await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
      expect(v.sent.length === 1 && v.sent[0].p_origem === 'seo-food-ios', `join sent ${JSON.stringify(v.sent)}`);
    }
    expect(v.leaks.length === 0, `requests left the site: ${v.leaks.join(', ')}`);
    await v.close();
  }
});

// The exercise pages, built by tools/build-pages.mjs from data/exercises.json (the app's own exercise library, copied in).
const LIBRARY = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/exercises.json'), 'utf8'));
const EXERCISE_DIR = path.join(ROOT, 'exercicios');
const exercisePages = fs.readdirSync(EXERCISE_DIR, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
const ADDRESSES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/exercise-addresses.json'), 'utf8'));
const unescape = text => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

await check('every exercise in the app has one page with the app\'s name and tip, its own title and description, and the seo-exercise box', async () => {
  expect(LIBRARY.exercises.length === 294 && exercisePages.length === LIBRARY.exercises.length, `${LIBRARY.exercises.length} exercises, ${exercisePages.length} pages`);
  expect(/written fresh; no third-party data/.test(LIBRARY.source.licence) && /^[0-9a-f]{40}$/.test(LIBRARY.source.commit), 'the copied library lacks its source or licence note');
  const titles = new Set(), descriptions = new Set(), seen = new Set();
  for (const slug of exercisePages) {
    const html = fs.readFileSync(path.join(EXERCISE_DIR, slug, 'index.html'), 'utf8');
    const name = unescape(html.match(/<h1>([^<]+)<\/h1>/)[1]);
    const exercise = LIBRARY.exercises.find(e => e.namePt === name);
    expect(exercise && !seen.has(exercise.slug), `/exercicios/${slug}/ does not match exactly one exercise (${name})`);
    seen.add(exercise.slug);
    expect(unescape(html.match(/<p data-tip>([^<]+)<\/p>/)[1]) === exercise.tipPt, `/exercicios/${slug}/ tip differs from the app`);
    // The English name shows unless the Portuguese name already says it ("Burpee").
    const english = exercise.namePt.toLowerCase().includes(exercise.nameEn.toLowerCase()) ? null : exercise.nameEn;
    expect(english ? html.includes(`<span lang="en">${english.replace(/&/g, '&amp;')}</span>`) : !html.includes('Em inglês'), `/exercicios/${slug}/ English name`);
    expect(slug === ADDRESSES[exercise.slug], `/exercicios/${slug}/ is not the address kept for ${exercise.slug}`);
    expect(html.includes('Feito um lado de cada vez.') === exercise.unilateral, `/exercicios/${slug}/ one-side note`);
    const title = unescape(html.match(/<title>([^<]+)<\/title>/)[1]), description = unescape(html.match(/<meta name="description" content="([^"]+)">/)[1]);
    expect(!titles.has(title) && !descriptions.has(description), `/exercicios/${slug}/ repeats a title or description`);
    titles.add(title); descriptions.add(description);
    expect(title.length <= 60 && title.startsWith(name) && description.length <= 160 && description.startsWith(`Como fazer ${name}`), `/exercicios/${slug}/ title or description: ${title} / ${description}`);
    expect(html.includes(`<link rel="canonical" href="${SITE}/exercicios/${slug}/">`) && !/name="robots"/.test(html), `/exercicios/${slug}/ canonical or robots`);
    expect(html.includes('href="/?origem=seo-exercise"') && html.includes('No Kilo, a carga da próxima série vem sugerida') && html.includes('<a class="brand" href="/">'), `/exercicios/${slug}/ lacks the tagged box or the link home`);
    expect(html.includes('Dicas gerais de técnica, não uma prescrição. Comece leve e pare se sentir dor.'), `/exercicios/${slug}/ lacks the safety line`);
    for (const [, link] of html.matchAll(/href="(\/(?:exercicios|alimentos)\/[^"#]*)/g)) expect(fs.existsSync(path.join(ROOT, link, 'index.html')), `/exercicios/${slug}/ links to missing ${link}`);
  }
  expect(seen.size === LIBRARY.exercises.length, 'some exercises have no page');
  // The copy matches the app's own words; these were read off the app repo by hand (00031 and 00037).
  const APP = [
    ['barbell-bench-press', 'Supino Reto com Barra', 'Deite com os olhos sob a barra, pés firmes e escápulas juntas. Desça a barra até o meio do peito com os antebraços na vertical e empurre para cima e um pouco para trás. Use um auxiliar ou travas de segurança para a barra não prender você.'],
    ['farmers-carry', 'Caminhada do Fazendeiro', 'Escolha pesos que você consiga carregar sem inclinar o corpo, fique ereto e caminhe com passos curtos e firmes. Mantenha os ombros para trás e a pegada forte; apoie os pesos no chão com a coluna reta.', "Farmer's Carry"],
    ['deadlift', 'Levantamento Terra', 'Barra sobre o meio do pé, quadril para trás, coluna reta e barra junto às pernas. Empurre o chão, fique de pé e desça flexionando o quadril. Mantenha a coluna reta o tempo todo e comece leve até o movimento ficar fluido.'],
  ];
  for (const [slug, namePt, tipPt, nameEn] of APP) {
    const exercise = LIBRARY.exercises.find(e => e.slug === slug);
    expect(exercise && exercise.namePt === namePt && exercise.tipPt === tipPt && (!nameEn || exercise.nameEn === nameEn), `${slug} differs from the app: ${JSON.stringify(exercise)}`);
  }
  // An address, once given, stays: every exercise keeps one, and no two exercises share one.
  expect(LIBRARY.exercises.every(e => ADDRESSES[e.slug]) && new Set(Object.values(ADDRESSES)).size === Object.keys(ADDRESSES).length, 'data/exercise-addresses.json misses an exercise or repeats an address');
  expect(ADDRESSES['barbell-bench-press'] === 'supino-reto-com-barra' && ADDRESSES['farmers-carry'] === 'caminhada-do-fazendeiro', 'a kept address changed');
  expect(/^[a-z0-9][a-z0-9-]{0,39}$/.test('seo-exercise'), 'seo-exercise is not a valid tag');
  return `${exercisePages.length} pages, app commit ${LIBRARY.source.commit.slice(0, 7)}`;
});

await check('the exercise index lists every exercise by muscle group, and the sitemap lists them all', async () => {
  const index = fs.readFileSync(path.join(EXERCISE_DIR, 'index.html'), 'utf8');
  const linked = [...index.matchAll(/<li><a href="\/exercicios\/([^"/]+)\/">/g)].map(m => m[1]);
  expect(linked.length === exercisePages.length && new Set(linked).size === linked.length && exercisePages.every(s => linked.includes(s)), `index links ${linked.length} exercises`);
  for (const label of ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Antebraços', 'Quadríceps', 'Posteriores de coxa', 'Glúteos', 'Panturrilhas', 'Core e abdômen', 'Cardio e outros']) {
    expect(index.includes(`>${label}</h2>`), `index has no ${label} heading`);
  }
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  expect(listed.includes(SITE + '/exercicios/') && exercisePages.every(s => listed.includes(`${SITE}/exercicios/${s}/`)), 'sitemap misses exercise pages');
  expect(new Set(listed).size === listed.length, 'sitemap repeats an address');
  for (const page of ['index.html', 'calculadora/index.html', 'alimentos/index.html']) {
    expect(fs.readFileSync(path.join(ROOT, page), 'utf8').includes('href="/exercicios/"'), `${page} does not link to the exercise pages`);
  }
});

await check('an exercise page reads well on a phone in light and dark mode, and its box opens the form tagged seo-exercise', async () => {
  const longest = LIBRARY.exercises.reduce((a, b) => (b.namePt.length > a.namePt.length ? b : a));
  const longSlug = exercisePages.find(s => fs.readFileSync(path.join(EXERCISE_DIR, s, 'index.html'), 'utf8').includes(`<h1>${longest.namePt.replace(/&/g, '&amp;')}</h1>`));
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 360, height: 740 } });
    for (const url of ['/exercicios/', '/exercicios/supino-reto-com-barra/', `/exercicios/${longSlug}/`]) {
      await v.page.goto(base + url);
      const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide <= 0, `${url} (${colorScheme}) scrolls sideways by ${wide}px`);
    }
    await v.page.goto(base + '/exercicios/supino-reto-com-barra/');
    expect(await v.page.getByRole('heading', { level: 1 }).textContent() === 'Supino Reto com Barra', 'exercise heading');
    expect((await v.page.locator('[data-muscle]').textContent()) === 'Peito', 'muscle on the page');
    const bg = await v.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(colorScheme === 'dark' ? bg === 'rgb(23, 26, 25)' : bg === 'rgb(245, 244, 238)', `${colorScheme} background ${bg}`);
    if (colorScheme === 'light') {
      await v.page.getByRole('link', { name: 'Entrar na lista de espera' }).click();
      await v.page.waitForURL(base + '/?origem=seo-exercise');
      await join(v.page, 'ana@exemplo.com');
      await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
      expect(v.sent.length === 1 && v.sent[0].p_origem === 'seo-exercise-ios', `join sent ${JSON.stringify(v.sent)}`);
    }
    expect(v.leaks.length === 0, `requests left the site: ${v.leaks.join(', ')}`);
    await v.close();
  }
});

// The comparison pages (/comparar/): hand-written, every fact about the other app sourced and dated.
const COMPARE = ['myfitnesspal', 'fatsecret'];

await check('each comparison page shows its check date and sources, has its own title and description, and the seo-compare box', async () => {
  const titles = new Set(), descriptions = new Set();
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  for (const app of COMPARE) {
    const html = fs.readFileSync(path.join(ROOT, 'comparar', app, 'index.html'), 'utf8');
    const title = html.match(/<title>([^<]+)<\/title>/)[1], description = html.match(/<meta name="description" content="([^"]+)">/)[1];
    expect(title.length <= 60 && description.length <= 160 && !titles.has(title) && !descriptions.has(description), `/comparar/${app}/ title or description`);
    titles.add(title); descriptions.add(description);
    expect(html.includes(`<link rel="canonical" href="${SITE}/comparar/${app}/">`) && sitemap.includes(`<loc>${SITE}/comparar/${app}/</loc>`), `/comparar/${app}/ canonical or sitemap`);
    // The date the facts were checked shows on the page, and every source linked there is the one recorded in the comment.
    const source = html.match(/<p class="source">([\s\S]*?)<\/p>/)[1];
    expect(/conferidos em <time datetime="\d{4}-\d{2}-\d{2}">[^<]+<\/time>/.test(source), `/comparar/${app}/ shows no check date`);
    const comment = html.match(/<!--([\s\S]*?)-->/)[1];
    const links = [...source.matchAll(/href="(https:[^"]+)"/g)].map(m => m[1]);
    expect(links.length > 0 && links.every(link => comment.includes(link)), `/comparar/${app}/ links a source the comment does not record`);
    expect(/O Kilo ainda não foi lançado/.test(html) && /não é afiliado, patrocinado nem endossado/.test(html), `/comparar/${app}/ must say Kilo is not out yet and is not linked to the other app`);
    expect(html.includes('href="/?origem=seo-compare"'), `/comparar/${app}/ lacks the seo-compare box`);
    for (const [, link] of html.matchAll(/href="(\/[^"#?]+)"/g)) expect(link.startsWith('/assets/') || fs.existsSync(path.join(ROOT, link, path.extname(link) ? '' : 'index.html')), `/comparar/${app}/ links to missing ${link}`);
  }
  expect(/^[a-z0-9][a-z0-9-]{0,39}$/.test('seo-compare'), 'seo-compare is not a valid tag');
});

await check('the comparison pages fit a small phone in light and dark mode, table included', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 320, height: 640 } });
    for (const app of COMPARE) {
      await v.page.goto(base + `/comparar/${app}/`);
      const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide <= 0, `/comparar/${app}/ (${colorScheme}) scrolls sideways by ${wide}px`);
      expect(await v.page.locator('table.compare tbody tr').count() >= 5, `/comparar/${app}/ table`);
    }
    if (colorScheme === 'light') {
      await v.page.getByRole('link', { name: 'Entrar na lista de espera' }).click();
      await v.page.waitForURL(base + '/?origem=seo-compare');
    }
    expect(v.leaks.length === 0, `requests left the site: ${v.leaks.join(', ')}`);
    await v.close();
  }
});

// The calculator (/calculadora/): the app's goal maths, run in the browser. data/goal-samples.json holds the app's own answers.
const GOAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/goal-samples.json'), 'utf8'));
const CALC_TEXT = (() => {
  const js = fs.readFileSync(path.join(ROOT, 'assets/calculator.js'), 'utf8');
  const start = js.indexOf('var TEXT = ') + 'var TEXT = '.length;
  return Function(`return ${js.slice(start, js.indexOf('\n  };', start) + 4)}`)();
})();
/** Fills the calculator like a visitor and presses Calcular (or Calculate). */
async function calculate(page, { goal, sex, age, height, weight, activity }) {
  const choose = async (group, value) => { if (value) await page.locator(`[data-group="${group}"] input[value="${value}"]`).check(); };
  await choose('goal', goal); await choose('sex', sex);
  await page.locator('#age').fill(String(age ?? '')); await page.locator('#height').fill(String(height ?? '')); await page.locator('#weight').fill(String(weight ?? ''));
  await choose('activity', activity);
  await page.locator('#calc button[type=submit]').click();
}

await check('the calculator gives the app\'s answer for every sample person, and refuses the same body numbers', async () => {
  const v = await visitor();
  await v.page.goto(base + '/calculadora/');
  const got = await v.page.evaluate(samples => samples.map(s => window.KiloCalculator.propose(s.input)), GOAL.samples);
  GOAL.samples.forEach((s, i) => expect(JSON.stringify(got[i]) === JSON.stringify(s.out), `${JSON.stringify(s.input)}: site ${JSON.stringify(got[i])}, app ${JSON.stringify(s.out)}`));
  const problems = await v.page.evaluate(list => list.map(p => window.KiloCalculator.rangeProblem(p.input)), GOAL.problems);
  GOAL.problems.forEach((p, i) => expect(problems[i] === p.problem, `${JSON.stringify(p.input)}: site ${problems[i]}, app ${p.problem}`));
  await v.close();
  return `${GOAL.samples.length} people, app commit ${GOAL.source.commit.slice(0, 7)}`;
});

await check('the calculator shows the target and the app\'s warnings, and nothing typed leaves the page', async () => {
  const v = await visitor();
  const requests = [];
  v.page.on('request', r => requests.push(r.url()));
  await v.page.goto(base + '/calculadora/');
  await v.page.waitForLoadState('networkidle');
  const loaded = requests.length;
  const result = v.page.locator('#result');
  // An adult losing weight: the numbers the app gives, in Portuguese format.
  const adult = GOAL.samples.find(s => JSON.stringify(s.input) === JSON.stringify({ age: 30, heightCm: 175, weightKg: 80, sex: 'male', activity: 'light', goal: 'lose' })).out;
  await calculate(v.page, { goal: 'lose', sex: 'male', age: 30, height: '1,75', weight: '80', activity: 'light' });
  await result.waitFor();
  expect(await result.locator('[data-kcal]').textContent() === adult.kcal.toLocaleString('pt-BR'), `kcal ${await result.locator('[data-kcal]').textContent()}`);
  for (const key of ['protein', 'carbs', 'fat']) expect(await result.locator(`[data-${key}]`).textContent() === `${adult[key]} g`, `${key} differs`);
  expect(await v.page.evaluate(() => document.activeElement.id) === 'result', 'focus does not move to the result');
  // A small woman losing weight hits the safe minimum; the app's note shows.
  await calculate(v.page, { goal: 'lose', sex: 'female', age: 45, height: 150, weight: '45', activity: 'sitting' });
  expect(await result.innerText().then(t => t.includes(CALC_TEXT.pt.floor) || t.includes(CALC_TEXT.pt.lowBmi)), `no limit note: ${await result.innerText()}`);
  // 17: maintenance only, with the app's words.
  await calculate(v.page, { goal: 'lose', sex: 'male', age: 17, height: 180, weight: '70', activity: 'active' });
  expect((await result.innerText()).includes(CALC_TEXT.pt.young) && (await result.innerText()).includes(CALC_TEXT.pt.paceMaintain), 'a 17-year-old does not get maintenance with the reason');
  // Under 16: no target at all.
  await calculate(v.page, { goal: 'lose', sex: 'female', age: 15, height: 160, weight: '50', activity: 'light' });
  expect(await result.isHidden() && (await v.page.locator('#calc .status').textContent()) === CALC_TEXT.pt.tooYoung, 'a 15-year-old gets a target');
  // Out of range and missing answers get the app's messages.
  await calculate(v.page, { age: 30, height: 119, weight: '70', activity: 'light' });
  expect((await v.page.locator('#calc .status').textContent()) === CALC_TEXT.pt.badHeight && await v.page.locator('#height').getAttribute('aria-invalid') === 'true', 'height 119 is accepted');
  // Like the app, a bad height is named before a bad weight.
  await calculate(v.page, { goal: 'lose', sex: 'male', age: 30, height: 119, weight: '20', activity: 'light' });
  expect((await v.page.locator('#calc .status').textContent()) === CALC_TEXT.pt.badHeight, 'a bad height and weight name the weight first');
  // Gaining past 5,000 kcal: the app offers maintenance, and the pace line says so too.
  await calculate(v.page, { goal: 'gain', sex: 'male', age: 20, height: 200, weight: '170', activity: 'very' });
  await result.waitFor();
  expect(await result.locator('[data-kcal]').textContent() === '4.920' && await result.locator('.pace').textContent() === CALC_TEXT.pt.paceMaintain
    && (await result.innerText()).includes(CALC_TEXT.pt.unsavableMaintenance.replace('{kcal}', '5.200').replace('{maintenance}', '4.920')), `gain past 5,000: ${await result.innerText()}`);
  // The weight a calculator reports is never sent: no request after the page loaded, and the address is unchanged.
  await v.page.waitForTimeout(300);
  expect(requests.length === loaded, `requests after typing: ${requests.slice(loaded).join(', ')}`);
  expect(v.page.url() === base + '/calculadora/', `the address changed to ${v.page.url()}`);
  expect(v.leaks.length === 0 && v.sent.length === 0, `requests left the site: ${v.leaks.join(', ')}`);
  expect(await v.page.locator('#calc input:not([type=radio])[name]').count() === 0, 'a number box has a name, so a form submit could carry it');
  // The box opens the waitlist tagged seo-calc and jumps to #lista.
  expect(await v.page.locator('[data-join-link]').getAttribute('href') === '/?origem=seo-calc#lista', 'join link tag');
  await v.close();
});

await check('the calculator speaks Portuguese and English, with its own address for Google in each', async () => {
  const v = await visitor();
  await v.page.goto(base + '/calculadora/');
  await calculate(v.page, { goal: 'gain', sex: 'unspecified', age: 25, height: 185, weight: '95', activity: 'very' });
  const seen = {};
  for (const lang of ['pt', 'en']) {
    if (lang === 'en') await v.page.getByRole('button', { name: 'English' }).click();
    const texts = await v.page.evaluate(() => [...document.querySelectorAll('[data-t]')].map(el => [el.getAttribute('data-t'), el.textContent]));
    for (const [key, text] of texts) expect(typeof CALC_TEXT[lang][key] === 'string' && text === CALC_TEXT[lang][key], `${lang} "${key}" shows "${text}"`);
    seen[lang] = new Map(texts);
    const head = await v.page.evaluate(() => ({ title: document.title, description: document.querySelector('meta[name=description]').content, canonical: document.querySelector('link[rel=canonical]')?.href, lang: document.documentElement.lang }));
    expect(head.title === CALC_TEXT[lang].docTitle && head.description === CALC_TEXT[lang].docDescription, `${lang} title ${head.title}`);
    expect(head.canonical === SITE + '/calculadora/' + (lang === 'en' ? '?lang=en' : ''), `${lang} canonical ${head.canonical}`);
    expect(head.lang === (lang === 'en' ? 'en' : 'pt-BR'), `${lang} page language ${head.lang}`);
  }
  const untranslated = [...seen.pt].filter(([key, text]) => seen.en.get(key) === text && key !== 'home').map(([key]) => key);
  expect(untranslated.length === 0, `same words in both languages: ${untranslated.join(', ')}`);
  // The result redraws in English, and the waitlist link keeps the language.
  expect((await v.page.locator('#result .pace').textContent()) === CALC_TEXT.en.paceGain, 'the result stays in Portuguese');
  expect(await v.page.locator('[data-join-link]').getAttribute('href') === '/?origem=seo-calc&lang=en#lista', 'English join link');
  expect(v.page.url() === base + '/calculadora/?lang=en', `address ${v.page.url()}`);
  await v.close();
  const html = fs.readFileSync(path.join(ROOT, 'calculadora/index.html'), 'utf8');
  expect(html.includes(`<link rel="canonical" href="${SITE}/calculadora/">`) && html.includes(`hreflang="en" href="${SITE}/calculadora/?lang=en"`), 'calculator HTML canonical or language links');
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  expect(sitemap.includes(`<loc>${SITE}/calculadora/</loc>`) && sitemap.includes(`<loc>${SITE}/calculadora/?lang=en</loc>`), 'sitemap lacks the calculator');
  expect(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').includes('href="/calculadora/"'), 'the main page does not link to the calculator');
});

await check('the calculator fits a small phone in light and dark mode, and says why it can\'t work without JavaScript', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 360, height: 740 } });
    await v.page.goto(base + '/calculadora/');
    await calculate(v.page, { goal: 'lose', sex: 'unspecified', age: 40, height: 190, weight: '130', activity: 'sitting' });
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide <= 0, `${colorScheme}: scrolls sideways by ${wide}px`);
    await v.close();
  }
  const n = await visitor({ javaScriptEnabled: false });
  await n.page.goto(base + '/calculadora/');
  expect(await n.page.locator('.needs-js').isVisible() && await n.page.locator('#calc').isHidden(), 'without JavaScript the form shows or the reason does not');
  await n.close();
});

// The counter is on: site.js holds the two values from Kilo's Umami tracking code (ian's account, EU region). Every visitor
// gets an empty stand-in for Umami's script (see visitor()), so the checks never reach Umami; withCounter() swaps in a fake.
const COUNTER_ON = "var COUNTER = { src: 'https://cloud.umami.is/script.js', id: 'e87ebbf0-b53b-4acc-9c4f-4806fbc2c50a' };";
// A stand-in for Umami's script that behaves like it where privacy is at stake: it sends a page view at load and on each
// address change (with the address before it as referrer), passes every send through the page's before-send hook, and
// records what would leave in window.sentPayloads (and the page's events in window.counted).
const FAKE_UMAMI = `(function () {
  var me = document.currentScript, hook = window[me.dataset.beforeSend], last = location.href;
  window.sentPayloads = [];
  function send(payload) { payload.website = me.dataset.websiteId; var kept = hook ? hook('event', payload) : payload; if (kept) window.sentPayloads.push(kept); }
  send({ url: location.href, referrer: document.referrer, title: document.title });
  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function () { original.apply(history, arguments); if (location.href !== last) { send({ url: location.href, referrer: last }); last = location.href; } };
  });
  window.umami = { track: function (name, data) {
    (window.counted = window.counted || []).push([name, data || null]);
    send({ url: location.href, referrer: document.referrer, name: name, data: data });
  } };
})();`;
/** Serves `script` (the stand-in above, by default) as Umami's for this page. */
async function withCounter(page, script = FAKE_UMAMI, delay = 0) {
  await page.route('https://cloud.umami.is/script.js', async route => {
    if (delay) await new Promise(done => setTimeout(done, delay));
    return script === null ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: script });
  });
}

await check('the visitor counter is on, set to Kilo\'s Umami site, and loads once, from Umami only', async () => {
  const js = fs.readFileSync(path.join(ROOT, 'assets/site.js'), 'utf8');
  expect(js.includes(COUNTER_ON), 'site.js does not hold Kilo\'s Umami tracking code');
  const v = await visitor();
  await v.page.goto(base + '/');
  await v.page.waitForTimeout(800);
  const tags = await v.page.locator('script[data-website-id]').evaluateAll(els => els.map(el => el.src));
  expect(tags.length === 1 && tags[0] === 'https://cloud.umami.is/script.js', `counter scripts: ${JSON.stringify(tags)}`);
  expect(v.leaks.length === 0, `requests left the site: ${v.leaks.join(', ')}`);
  await v.close();
});

await check('when switched on, the counter loads cookie-free from Umami and counts taps, joins, scroll depth and the QR card', async () => {
  const v = await visitor();
  await withCounter(v.page);
  await v.page.goto(base + '/?origem=ig-treino&t=segredo');
  const tag = await v.page.locator('script[data-website-id]').evaluate(el => ({
    src: el.src, id: el.dataset.websiteId, domains: el.dataset.domains, dnt: el.dataset.doNotTrack, before: el.dataset.beforeSend, defer: el.defer }));
  expect(tag.src === 'https://cloud.umami.is/script.js' && tag.id === 'e87ebbf0-b53b-4acc-9c4f-4806fbc2c50a' && tag.domains === 'kiloapp.com.br' && tag.dnt === 'true' && tag.defer, `script tag ${JSON.stringify(tag)}`);
  await v.page.waitForFunction(() => window.umami, null, { timeout: TIMEOUT });
  await join(v.page, 'nao-conta@exemplo.com');
  await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  await v.page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await v.page.waitForFunction(() => (window.counted || []).filter(c => c[0] === 'rolagem').length === 4, null, { timeout: TIMEOUT })
    .catch(async () => { throw new Error(`scroll depth: ${JSON.stringify(await v.page.evaluate(() => window.counted))}`); });
  const counted = await v.page.evaluate(() => window.counted);
  const has = (name, data) => counted.some(c => c[0] === name && JSON.stringify(c[1]) === JSON.stringify(data));
  expect(has('entrar-na-lista', { lugar: 'topo' }) && has('entrou', { lugar: 'topo' }), `join not counted: ${JSON.stringify(counted)}`);
  expect([25, 50, 75, 100].every(n => has('rolagem', { ate: n })), `scroll marks: ${JSON.stringify(counted)}`);
  expect(!JSON.stringify(counted).includes('@'), 'an email reached the counter');
  const cookies = await v.page.context().cookies();
  expect(cookies.length === 0, `cookies set: ${cookies.map(c => c.name).join(', ')}`);
  await v.close();
  // The phone bar and the closing box.
  const p = await visitor();
  await withCounter(p.page);
  await p.page.goto(base + '/');
  await p.page.waitForFunction(() => window.umami, null, { timeout: TIMEOUT });
  await p.page.locator('section#telas').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await p.page.locator('.join-bar').getByRole('button').click();
  await join(p.page, 'nao-conta@exemplo.com', 1);
  await p.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  const phone = await p.page.evaluate(() => window.counted);
  const phoneHas = (name, data) => phone.some(c => c[0] === name && JSON.stringify(c[1]) === JSON.stringify(data));
  expect(phoneHas('entrar-na-lista', { lugar: 'barra' }) && phoneHas('entrar-na-lista', { lugar: 'fim' }) && phoneHas('entrou', { lugar: 'fim' }), `phone: ${JSON.stringify(phone)}`);
  await p.close();
  // The QR card on a computer.
  const d = await visitor({ viewport: { width: 1440, height: 900 } });
  await withCounter(d.page);
  await d.page.goto(base + '/');
  const card = d.page.locator('.qr-card');
  await card.waitFor({ state: 'visible', timeout: TIMEOUT });
  await card.getByRole('button', { name: 'Fechar' }).click();
  await d.page.waitForFunction(() => (window.counted || []).some(c => c[0] === 'qr-fechado'), null, { timeout: TIMEOUT })
    .catch(async () => { throw new Error(`QR card: ${JSON.stringify(await d.page.evaluate(() => window.counted))}`); });
  expect(await d.page.evaluate(() => window.counted.filter(c => c[0] === 'qr-mostrado').length === 1), 'the QR card showing is not counted once');
  await d.close();
  // The card can show before Umami's script has loaded (at once with reduced motion): it is still counted, once.
  const r = await visitor({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await withCounter(r.page, FAKE_UMAMI, 1500);
  await r.page.goto(base + '/');
  await r.page.locator('.qr-card').waitFor({ state: 'visible', timeout: TIMEOUT });
  await r.page.waitForFunction(() => (window.counted || []).some(c => c[0] === 'qr-mostrado'), null, { timeout: TIMEOUT })
    .catch(async () => { throw new Error(`QR card before the counter loaded: ${JSON.stringify(await r.page.evaluate(() => window.counted))}`); });
  await r.page.waitForTimeout(300);
  expect(await r.page.evaluate(() => window.counted.filter(c => c[0] === 'qr-mostrado').length === 1), 'the early QR card is not counted once');
  await r.close();
});

await check('the counter sends only the origem and lang tags of any address, never click ids, emails or the other site\'s path', async () => {
  const v = await visitor();
  await withCounter(v.page);
  await v.page.goto(base + '/?origem=ig-treino&fbclid=clique123&utm_source=ig&email=ana%40exemplo.com', { referer: 'https://l.instagram.com/?u=perfil-secreto&e=xyz' });
  await v.page.waitForFunction(() => window.umami, null, { timeout: TIMEOUT });
  // The English switch changes the address, which Umami counts as a new page view with the old address as referrer.
  await v.page.locator('#lang-toggle').click();
  await v.page.locator('#lang-toggle').click();
  await join(v.page, 'nao-conta@exemplo.com');
  await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
  const sent = await v.page.evaluate(() => window.sentPayloads);
  const all = JSON.stringify(sent);
  expect(sent.length >= 4, `sends: ${all}`);
  for (const secret of ['clique123', 'fbclid', 'utm_', 'exemplo', '%40', '@', 'perfil-secreto', 'xyz']) expect(!all.includes(secret), `"${secret}" reached the counter: ${all}`);
  expect(sent[0].url === base + '/?origem=ig-treino' && sent[0].referrer === 'https://l.instagram.com/', `first page view: ${JSON.stringify(sent[0])}`);
  expect(sent.some(p => p.url === base + '/?origem=ig-treino&lang=en' && p.referrer === base + '/?origem=ig-treino'), `language switch: ${all}`);
  await v.close();
  // Only well-formed tags pass, and an app's address keeps its name.
  const h = await visitor();
  await withCounter(h.page);
  await h.page.goto(base + '/');
  await h.page.waitForFunction(() => window.umami, null, { timeout: TIMEOUT });
  const cleaned = await h.page.evaluate(() => window.kiloCounterBeforeSend('event', {
    url: location.origin + '/?origem=ana%40exemplo.com&lang=xx', referrer: 'android-app://com.google.android.gm/' }));
  expect(cleaned.url === base + '/' && cleaned.referrer === 'android-app://com.google.android.gm/', `cleaned: ${JSON.stringify(cleaned)}`);
  await h.close();
  // A browser sending Global Privacy Control or Do Not Track never fetches Umami's script, so it is not counted at all.
  for (const [name, key, value] of [['Global Privacy Control', 'globalPrivacyControl', true], ['Do Not Track', 'doNotTrack', '1']]) {
    const g = await visitor();
    await g.page.addInitScript(([key, value]) => Object.defineProperty(Navigator.prototype, key, { get: () => value }), [key, value]);
    let fetched = false;
    await g.page.route('https://cloud.umami.is/script.js', route => { fetched = true; return route.abort(); });
    await g.page.goto(base + '/?origem=ig-treino');
    await g.page.waitForTimeout(800);
    expect(!fetched && (await g.page.locator('script[data-website-id]').count()) === 0, `a ${name} visit loaded the counter`);
    await g.close();
  }
});

await check('with the counter blocked or broken, the page and sign-up still work', async () => {
  for (const script of [null, 'throw new Error("broken counter")', 'window.umami = { track: function () { throw new Error("broken track"); } };']) {
    const v = await visitor();
    const errors = [];
    v.page.on('pageerror', e => errors.push(e.message));
    await withCounter(v.page, script);
    await v.page.goto(base + '/');
    await v.page.waitForTimeout(500);
    await join(v.page, 'ana@exemplo.com');
    await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 })
      .catch(() => { throw new Error(`sign-up fails with counter ${script === null ? 'blocked' : script}`); });
    await v.page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await v.page.waitForTimeout(300);
    expect(errors.every(m => /broken counter/.test(m)), `page errors: ${errors.join('; ')}`);
    expect(v.sent.length === 1, `join calls: ${v.sent.length}`);
    await v.close();
  }
});

await check('no sideways scroll on a small phone in light and dark mode, or on a wide screen', async () => {
  for (const [colorScheme, viewport] of [['light', { width: 375, height: 667 }], ['dark', { width: 375, height: 667 }], ['light', { width: 1440, height: 900 }]]) {
    const v = await visitor({ viewport, colorScheme });
    await v.page.goto(base + '/');
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide <= 0, `${colorScheme} at ${viewport.width}px: page is ${wide}px wider than the screen`);
    await v.close();
  }
});

// "The goal is met when" rules (Ian, 28 Oct 2026) that a browser can read, on one page of every kind: controls at least 44 pt tall, no
// more than 2 fonts (the site uses the system font only), corner radii from one small set (cards 18, pieces inside them 12 or 8,
// pills round), and every number drawn with tabular digits so nothing shifts when an amount changes.
await check('every kind of page has 44 pt controls, one font, the site\'s corner radii and tabular digits', async () => {
  const pages = ['/', '/alimentos/', '/alimentos/abacate-cru/', '/exercicios/', '/exercicios/abdominal-crunch/', '/comparar/fatsecret/', '/calculadora/', '/ferramentas/', '/ferramentas/montador-taco/', '/ferramentas/1rm-rir-anilhas/', '/ferramentas/imposto-dois-apps/', '/lista/sair/', '/lista/privacidade/', '/privacidade/'];
  const problems = [];
  for (const colorScheme of ['light']) {
    const v = await visitor({ viewport: { width: 375, height: 667 }, colorScheme });
    for (const url of pages) {
      await v.page.goto(base + url);
      const found = await v.page.evaluate(() => {
        const out = [];
        const shown = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
        for (const e of document.querySelectorAll('button, input:not([type=hidden]), select, textarea, summary, header a, nav a, .jump a, footer a')) {
          if (!shown(e) || e.matches('[type=checkbox], [type=radio]')) continue;
          const r = e.getBoundingClientRect();
          if (r.height < 43.5) out.push(`${(e.innerText || e.getAttribute('aria-label') || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 30)} is ${Math.round(r.height)} px tall`);
        }
        const fonts = new Set(), radii = new Set();
        for (const e of document.querySelectorAll('body *')) {
          if (!shown(e)) continue;
          const cs = getComputedStyle(e), own = [...e.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join('').trim();
          if (own) {
            fonts.add(cs.fontFamily.split(',')[0].replace(/["']/g, '').trim());
            if (/\d/.test(own) && !/tabular-nums/.test(cs.fontVariantNumeric)) out.push(`"${own.slice(0, 30)}" has no tabular digits`);
          }
          const radius = parseFloat(cs.borderTopLeftRadius);
          if (radius > 0 && radius < 99 && ![8, 12, 18].includes(radius) && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.borderTopWidth !== '0px')) radii.add(radius);
        }
        if (fonts.size > 2) out.push(`${fonts.size} fonts: ${[...fonts].join(', ')}`);
        for (const r of radii) out.push(`corner radius ${r}px is not 8, 12, 18 or a pill`);
        return out;
      });
      for (const f of found) problems.push(`${colorScheme} ${url}: ${f}`);
    }
    await v.close();
  }
  expect(!problems.length, `${problems.length} breaks: ${[...new Set(problems.map(p => p.replace(/^(light|dark) /, '')))].slice(0, 400).join(' | ')}`);
  return `${pages.length} pages, light`;
});

// The leave code in an email link is a secret: anyone holding it can take that person off the list. It goes after # so the
// web host never sees it, and the page takes it out of the address at once, so history, Referers and logs never hold it.
const LEAVE_TOKEN = '3f2b8c1e-9d4a-4e7b-8c2f-5a6b7c8d9e0f';
await check('the leave link keeps its code after #, out of the address, every request and every Referer, and leaves on a tap', async () => {
  const links = [
    { link: `/lista/sair/#t=${LEAVE_TOKEN}`, lang: 'pt', address: '/lista/sair/' },
    { link: `/lista/sair/?lang=en#t=${LEAVE_TOKEN}`, lang: 'en', address: '/lista/sair/?lang=en' },
    { link: `/lista/sair#t=${LEAVE_TOKEN}`, lang: 'pt', address: '/lista/sair/' },
  ];
  for (const { link, lang, address } of links) {
    const v = await visitor();
    await v.page.goto(base + link);
    const button = v.page.getByRole('button', { name: lang === 'en' ? 'Leave the list' : 'Sair da lista' });
    await button.waitFor({ timeout: 3000 });
    expect(v.page.url() === base + address, `${link}: the address still reads ${v.page.url()}`);
    expect(v.left.length === 0, `${link}: left the list before the tap`);
    await button.click();
    await v.page.getByRole('heading', { name: lang === 'en' ? 'Done, you are off the list.' : 'Pronto, você saiu da lista.' }).waitFor({ timeout: 3000 });
    expect(v.left.length === 1 && v.left[0].p_token === LEAVE_TOKEN, `${link}: the leave call sent ${JSON.stringify(v.left)}`);
    expect(v.page.url() === base + address, `${link}: after leaving the address reads ${v.page.url()}`);
    const carried = v.asked.filter(line => line.includes(LEAVE_TOKEN));
    expect(carried.length === 0, `${link}: the code went out in ${carried.join(', ')}`);
    expect(!v.asked.some(line => line.includes('umami')), `${link}: the leave page loads the visitor counter`);
    expect(v.leaks.length === 0, `${link}: requests left localhost: ${v.leaks.join(', ')}`);
    await v.close();
  }
  // A code in ?t= has already reached the web host, so the page refuses it, says the link is incomplete and still wipes it.
  for (const { link, heading, address } of [
    { link: '/lista/sair/', heading: 'Link incompleto', address: '/lista/sair/' },
    { link: `/lista/sair/?t=${LEAVE_TOKEN}`, heading: 'Link incompleto', address: '/lista/sair/' },
    { link: `/lista/sair/?t=${LEAVE_TOKEN}&lang=en`, heading: 'Incomplete link', address: '/lista/sair/?lang=en' },
    { link: '/lista/sair/#t=not-a-code', heading: 'Link incompleto', address: '/lista/sair/' },
  ]) {
    const v = await visitor();
    await v.page.goto(base + link);
    await v.page.getByRole('heading', { name: heading }).waitFor({ timeout: 3000 });
    expect(v.page.url() === base + address, `${link}: the address still reads ${v.page.url()}`);
    expect(!(await v.page.getByRole('button', { name: /Sair da lista|Leave the list/ }).isVisible()), `${link}: offers to leave`);
    expect(v.left.length === 0 && v.leaks.length === 0, `${link}: sent ${JSON.stringify(v.left)} ${v.leaks.join(', ')}`);
    await v.close();
  }
});

await check('the reading pages have a join button in the header, 44 px touch targets on a phone, and the index search box filters rows', async () => {
  const v = await visitor();
  const small = async () => v.page.evaluate(() => [...document.querySelectorAll('header a, header button, nav.crumbs a, footer a, ul.jump a, p.more a')]
    .filter(el => el.offsetParent && el.getBoundingClientRect().height < 43.5).map(el => `${el.textContent.trim().slice(0, 30)} ${Math.round(el.getBoundingClientRect().height)}px`));
  for (const [url, tag] of [['/alimentos/abacate-cru/', 'seo-food'], ['/alimentos/', 'seo-food'], ['/exercicios/agachamento-com-halteres/', 'seo-exercise'], ['/exercicios/', 'seo-exercise'], ['/comparar/myfitnesspal/', 'seo-compare'], ['/comparar/fatsecret/', 'seo-compare'], ['/calculadora/', 'seo-calc']]) {
    await v.page.goto(base + url);
    const wantHref = tag === 'seo-calc' ? '/?origem=seo-calc#lista' : `/?origem=${tag}`;
    expect((await v.page.locator('header .head-cta').getAttribute('href')) === wantHref, `${url} header button tag`);
    const tooSmall = await small();
    expect(tooSmall.length === 0, `${url} has touch targets under 44 px: ${tooSmall.join(', ')}`);
    expect(await v.page.locator('.join-gorilla').getAttribute('alt') === '', `${url} gorilla should be decorative`);
  }
  for (const [url, query, other] of [['/alimentos/', 'pao frances', 'Arroz integral cozido'], ['/exercicios/', 'agachamento', 'Supino']]) {
    await v.page.goto(base + url);
    const rows = await v.page.locator('section.group li').count();
    await v.page.locator('#finder-input').fill(query);
    const shown = await v.page.locator('section.group li:visible').count();
    expect(shown > 0 && shown < rows / 4, `${url} search "${query}" shows ${shown} of ${rows}`);
    expect((await v.page.locator('section.group li:visible').allInnerTexts()).every(t => query.split(' ').every(w => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(w))), `${url} shows rows that do not match`);
    expect(!(await v.page.locator('ul.jump').isVisible()), `${url} keeps the category chips while searching`);
    await v.page.locator('#finder-input').fill('zzzzqq');
    expect((await v.page.locator('.finder .none').innerText()).trim() !== '' && (await v.page.locator('section.group li:visible').count()) === 0, `${url} no empty message`);
    await v.page.locator('#finder-input').fill('');
    expect((await v.page.locator('section.group li:visible').count()) === rows, `${url} clearing the search does not bring every row back`);
  }
  await v.close();
});

await check('the app privacy policy page (/privacidade/) has PT-BR and EN disclosures, 44 px links, light and dark mode, and is linked from the main page and sitemap', async () => {
  const file = path.join(ROOT, 'privacidade/index.html');
  expect(fs.existsSync(file), 'privacidade/index.html is missing');
  const html = fs.readFileSync(file, 'utf8');
  expect(html.includes(`<link rel="canonical" href="${SITE}/privacidade/">`) && !/name="robots"/.test(html), '/privacidade/ lacks canonical or sets robots');
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  expect(sitemap.includes(`<loc>${SITE}/privacidade/</loc>`), 'sitemap.xml does not list /privacidade/');
  const main = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  expect(main.includes('href="/privacidade/"'), 'index.html does not link to /privacidade/');
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 360, height: 740 } });
    const res = await v.page.goto(base + '/privacidade/');
    expect(res && res.status() === 200, `/privacidade/ returned HTTP ${res && res.status()}`);
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide <= 0, `/privacidade/ (${colorScheme}) scrolls sideways by ${wide}px`);
    const bg = await v.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(colorScheme === 'dark' ? bg === 'rgb(23, 26, 25)' : bg === 'rgb(245, 244, 238)', `${colorScheme} background ${bg}`);
    const ptText = await v.page.locator('#pt-br').innerText();
    const enText = await v.page.locator('#en').innerText();
    for (const needle of ['Política de Privacidade do Kilo', '17 de outubro de 2026', 'sexo, data de nascimento e altura', 'app Saúde', 'EAS Update', 'se a última atualização fez o aplicativo travar, uma breve mensagem técnica de erro', 'Excluir conta', 'contato@kiloapp.com.br']) {
      expect(ptText.includes(needle), `PT-BR policy missing "${needle}"`);
    }
    expect(!ptText.includes('Apple Health'), 'PT-BR policy mentions "Apple Health" instead of "app Saúde"');
    for (const needle of ['Kilo Privacy Policy', '17 October 2026', 'sex, date of birth and height', 'Apple Health', 'EAS Update', 'if the last update made the app crash, a short technical error message', 'Delete account', 'contato@kiloapp.com.br']) {
      expect(enText.includes(needle), `EN policy missing "${needle}"`);
    }
    const tooSmall = await v.page.evaluate(() => [...document.querySelectorAll('a')].filter(a => a.getBoundingClientRect().height < 43.5).map(a => `${a.textContent.trim().slice(0, 30)} ${Math.round(a.getBoundingClientRect().height)}px`));
    expect(tooSmall.length === 0, `/privacidade/ has links under 44 px: ${tooSmall.join(', ')}`);
    expect(v.leaks.length === 0, `requests left the site: ${v.leaks.join(', ')}`);
    await v.close();
  }
  // Main page footer links to /privacidade/ in Portuguese and /privacidade/?lang=en in English, while keeping /lista/privacidade/.
  const f = await visitor();
  await f.page.goto(base + '/');
  const appLink = f.page.locator('footer a[data-app-privacy]');
  expect((await appLink.getAttribute('href')) === '/privacidade/' && (await appLink.innerText()).trim() === 'Privacidade do app', 'PT footer app privacy link');
  expect((await f.page.locator('footer a[data-privacy]').getAttribute('href')) === '/lista/privacidade/', 'PT footer waitlist privacy link');
  await f.page.getByRole('button', { name: 'English' }).click();
  expect((await appLink.getAttribute('href')) === '/privacidade/?lang=en' && (await appLink.innerText()).trim() === 'App privacy', 'EN footer app privacy link');
  expect((await f.page.locator('footer a[data-privacy]').getAttribute('href')) === '/lista/privacidade/?lang=en', 'EN footer waitlist privacy link');
  await f.close();
});

await check('the /ferramentas/ hub and 3 tools have static canonicals, WebApplication JSON-LD without fake ratings, sitemap entries and footer links', async () => {
  const routes = [
    ['/ferramentas/', 'seo-tools'],
    ['/ferramentas/montador-taco/', 'seo-taco-prato'],
    ['/ferramentas/1rm-rir-anilhas/', 'seo-1rm'],
    ['/ferramentas/imposto-dois-apps/', 'seo-imposto'],
  ];
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  expect(main.includes('href="/ferramentas/"'), 'index.html does not link to /ferramentas/');
  const titles = new Set(), descriptions = new Set();
  for (const [url, tag] of routes) {
    const file = path.join(ROOT, url, 'index.html');
    expect(fs.existsSync(file), `${url} index.html missing`);
    const html = fs.readFileSync(file, 'utf8');
    expect(html.includes(`<link rel="canonical" href="${SITE}${url}">`), `${url} missing static canonical`);
    expect(!/name="robots"/.test(html), `${url} sets robots meta`);
    expect(sitemap.includes(`<loc>${SITE}${url}</loc>`), `sitemap.xml missing ${url}`);
    expect(html.includes(`href="/?origem=${tag}#lista"`), `${url} missing waitlist tag ${tag}`);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] || '';
    const desc = html.match(/<meta name="description" content="([^"]+)">/)?.[1] || '';
    expect(title.length > 0 && title.length <= 60 && !titles.has(title), `${url} title invalid: ${title}`);
    expect(desc.length > 0 && desc.length <= 160 && !descriptions.has(desc), `${url} description invalid: ${desc}`);
    titles.add(title); descriptions.add(desc);
    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ldMatch, `${url} missing JSON-LD`);
    const ld = JSON.parse(ldMatch[1]);
    expect(ld['@type'] === 'WebApplication' && ld.url === SITE + url && ld.offers?.price === '0' && ld.offers?.priceCurrency === 'BRL', `${url} WebApplication JSON-LD invalid`);
    expect(!ldMatch[1].includes('aggregateRating') && !ldMatch[1].includes('"review"'), `${url} has fake rating/review in JSON-LD`);
  }
  return '4 routes';
});

await check('Montador de Prato TACO uses verbatim TACO data, updates macros, converts raw/cooked and copies cleanly', async () => {
  const byId = new Map(TACO.foods.map(f => [f.id, f]));
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 390, height: 844 } });
    const errors = [];
    v.page.on('pageerror', e => errors.push(e.message));
    v.page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await v.page.goto(base + '/ferramentas/montador-taco/');
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide <= 0, `montador-taco (${colorScheme}) scrolls sideways by ${wide}px`);
    if (colorScheme === 'light') {
      const staples = await v.page.evaluate(() => window.KILO_TACO_STAPLES);
      expect(staples.length >= 40, `expected >=40 TACO staples, got ${staples.length}`);
      for (const s of staples) {
        const ref = byId.get(s.id);
        expect(ref && s.kcal === ref.kcal && s.protein === ref.protein && s.carbs === ref.carbs && s.fat === ref.fat, `TACO mismatch for id ${s.id}`);
      }
      const beforeKcal = Number((await v.page.locator('#total-kcal').textContent()).replace(/\./g, ''));
      await v.page.locator('#food-search').fill('banana prata');
      await v.page.locator('.picker-add').first().click();
      const afterKcal = Number((await v.page.locator('#total-kcal').textContent()).replace(/\./g, ''));
      expect(afterKcal === beforeKcal + 98, `adding 100g banana prata changed kcal from ${beforeKcal} to ${afterKcal}`);
      await v.page.locator('#conv-food').selectOption('frango-peito');
      await v.page.locator('#conv-grams').fill('100');
      const convText = await v.page.locator('#conv-output').innerText();
      expect(convText.includes('100 g cru') && convText.includes('67 g grelhado'), `raw/cooked converter output: ${convText}`);
      await v.page.locator('#copy-plate').click();
      await v.page.locator('#copy-status', { hasText: 'Resumo copiado!' }).waitFor({ timeout: 2000 });
    }
    expect(errors.length === 0, `errors: ${errors.join('; ')}`);
    expect(v.leaks.length === 0, `requests left localhost: ${v.leaks.join(', ')}`);
    await v.close();
  }
});

await check('1RM + RIR + Anilhas matches Kilo Epley formula and renders SVG barbell plates for a 12 kg bar', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 390, height: 844 } });
    const errors = [];
    v.page.on('pageerror', e => errors.push(e.message));
    v.page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await v.page.goto(base + '/ferramentas/1rm-rir-anilhas/');
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide <= 0, `1rm-rir-anilhas (${colorScheme}) scrolls sideways by ${wide}px`);
    if (colorScheme === 'light') {
      // Default: 80 kg x 8 @ RIR 2 -> n = 10 -> 80 * (30 + 10) / 30 = 106.7 kg
      expect((await v.page.locator('#out-1rm').textContent()).trim() === '106,7', `default 1RM was ${await v.page.locator('#out-1rm').textContent()}`);
      await v.page.locator('#lift-weight').fill('72');
      await v.page.locator('#lift-reps').fill('5');
      await v.page.locator('#rir-buttons [data-rir="1"]').click();
      await v.page.locator('#bar-type').selectOption('12');
      // 72 kg on a 12 kg bar = 30 kg per side = 1x25 + 1x5 kg
      const svgText = await v.page.locator('#barbell-svg').textContent();
      const sideLabel = await v.page.locator('#plate-per-side-label').textContent();
      expect(svgText.includes('Barra 12 kg') && sideLabel.includes('1×25 kg + 1×5 kg'), `12 kg bar plate map: ${svgText} / ${sideLabel}`);
      // Click a RIR table cell to load onto the barbell
      await v.page.locator('.rir-cell[data-reps="5"][data-rir="0"]').click();
      expect(await v.page.locator('.rir-cell[data-reps="5"][data-rir="0"]').evaluate(el => el.classList.contains('is-loaded')), 'clicked RIR cell did not activate');
    }
    expect(errors.length === 0, `errors: ${errors.join('; ')}`);
    expect(v.leaks.length === 0, `requests left localhost: ${v.leaks.join(', ')}`);
    await v.close();
  }
});

await check('Imposto dos 2 Apps calculates verified Dec 2026 BR App Store totals for 1 and 3 years', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 390, height: 844 } });
    const errors = [];
    v.page.on('pageerror', e => errors.push(e.message));
    v.page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await v.page.goto(base + '/ferramentas/imposto-dois-apps/');
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide <= 0, `imposto-dois-apps (${colorScheme}) scrolls sideways by ${wide}px`);
    if (colorScheme === 'light') {
      const bodyText = await v.page.locator('main').innerText();
      expect(bodyText.includes('Preços públicos App Store Brasil, dez/2026'), 'missing verified pricing date note');
      // Default: MyFitnessPal (329.90) + Hevy (99.90) = 429.80 / 1289.40
      expect((await v.page.locator('#out-year').textContent()).includes('429,80'), `default year ${await v.page.locator('#out-year').textContent()}`);
      expect((await v.page.locator('#out-three').textContent()).includes('1.289,40'), `default 3yr ${await v.page.locator('#out-three').textContent()}`);
      // Switch to MacroFactor (399.90) + Liftoff Pro (199.90) = 599.80 / 1799.40
      await v.page.locator('input[name="diet"][value="macrofactor"]').check();
      await v.page.locator('input[name="workout"][value="liftoff"]').check();
      expect((await v.page.locator('#out-year').textContent()).includes('599,80'), `MF+Liftoff year ${await v.page.locator('#out-year').textContent()}`);
      expect((await v.page.locator('#out-three').textContent()).includes('1.799,40'), `MF+Liftoff 3yr ${await v.page.locator('#out-three').textContent()}`);
      await v.page.locator('#copy-tax').click();
      await v.page.locator('#copy-tax-status', { hasText: 'Comparativo copiado!' }).waitFor({ timeout: 2000 });
    }
    expect(errors.length === 0, `errors: ${errors.join('; ')}`);
    expect(v.leaks.length === 0, `requests left localhost: ${v.leaks.join(', ')}`);
    await v.close();
  }
});

await check('mobile 390px tool polish: selects span full width without truncation, scroll hints show, and table links stay 44 px tall', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const v = await visitor({ colorScheme, viewport: { width: 390, height: 844 } });
    // 1RM + RIR + Anilhas: Barra da academia select spans full width so "Média de academia (12 kg)" never truncates, and RIR scroll hint is visible.
    await v.page.goto(base + '/ferramentas/1rm-rir-anilhas/');
    await v.page.locator('#bar-type').selectOption('12');
    const rmCheck = await v.page.evaluate(() => {
      const sel = document.getElementById('bar-type');
      const grid = sel.closest('.field-grid');
      const sr = sel.getBoundingClientRect();
      const gr = grid.getBoundingClientRect();
      const cs = getComputedStyle(sel);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const textW = ctx.measureText(sel.options[sel.selectedIndex].text).width;
      const availW = sr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 26;
      const hint = document.querySelector('.scroll-hint');
      const hintVisible = !!hint && getComputedStyle(hint).display !== 'none';
      const wTop = document.getElementById('lift-weight').getBoundingClientRect().top;
      const rTop = document.getElementById('lift-reps').getBoundingClientRect().top;
      return {
        fullWidth: Math.abs(sr.width - gr.width) <= 2,
        fits: textW <= availW,
        textW: Math.round(textW),
        availW: Math.round(availW),
        hintVisible,
        alignedInputs: Math.abs(wTop - rTop) <= 2,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(rmCheck.fullWidth && rmCheck.fits, `1rm #bar-type (${colorScheme}) truncated or narrow: ${JSON.stringify(rmCheck)}`);
    expect(rmCheck.hintVisible && rmCheck.alignedInputs && rmCheck.overflow <= 0, `1rm mobile polish (${colorScheme}): ${JSON.stringify(rmCheck)}`);

    // Montador TACO: converter food select spans full width so longest option never truncates.
    await v.page.goto(base + '/ferramentas/montador-taco/');
    const tacoCheck = await v.page.evaluate(() => {
      const sel = document.getElementById('conv-food');
      const grid = sel.closest('.field-grid');
      const sr = sel.getBoundingClientRect();
      const gr = grid.getBoundingClientRect();
      const cs = getComputedStyle(sel);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const maxTextW = Math.max(...[...sel.options].map(o => ctx.measureText(o.text).width));
      const availW = sr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 26;
      return { fullWidth: Math.abs(sr.width - gr.width) <= 2, fits: maxTextW <= availW, maxTextW: Math.round(maxTextW), availW: Math.round(availW) };
    });
    expect(tacoCheck.fullWidth && tacoCheck.fits, `montador-taco #conv-food (${colorScheme}): ${JSON.stringify(tacoCheck)}`);

    // Imposto dos 2 Apps: scroll hint shows, source links are >= 44px tall, and cost bar R$ values stay on one line.
    await v.page.goto(base + '/ferramentas/imposto-dois-apps/');
    const taxCheck = await v.page.evaluate(() => {
      const hint = document.querySelector('.scroll-hint');
      const linksOk = [...document.querySelectorAll('.source-table td a')].every(a => a.getBoundingClientRect().height >= 43.5);
      const moneyLines = [...document.querySelectorAll('.cost-bar-label strong')].every(el => el.getBoundingClientRect().height <= 28);
      return { hintVisible: !!hint && getComputedStyle(hint).display !== 'none', linksOk, moneyLines, overflow: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(taxCheck.hintVisible && taxCheck.linksOk && taxCheck.moneyLines && taxCheck.overflow <= 0, `imposto-dois-apps mobile polish (${colorScheme}): ${JSON.stringify(taxCheck)}`);
    await v.close();
  }
});

await check('clicking "Entrar na lista de espera" on every calculator lands on /#lista, focuses the email input and keeps the origem tag', async () => {
  const routes = [
    ['/ferramentas/', 'seo-tools'],
    ['/ferramentas/montador-taco/', 'seo-taco-prato'],
    ['/ferramentas/1rm-rir-anilhas/', 'seo-1rm'],
    ['/ferramentas/imposto-dois-apps/', 'seo-imposto'],
    ['/calculadora/', 'seo-calc'],
  ];
  for (const [url, tag] of routes) {
    const v = await visitor();
    await v.page.goto(base + url);
    await v.page.getByRole('link', { name: 'Entrar na lista de espera' }).click();
    await v.page.waitForURL(u => u.pathname === '/' && u.searchParams.get('origem') === tag && u.hash === '#lista', { timeout: 4000 })
      .catch(() => { throw new Error(`${url} CTA landed on ${v.page.url()}`); });
    await v.page.waitForFunction(() => document.activeElement && document.activeElement.id === 'email-top' && document.getElementById('lista')?.classList.contains('is-targeted'), null, { timeout: 4000 })
      .catch(() => { throw new Error(`${url} CTA did not focus and highlight #lista`); });
    await join(v.page, 'ana@exemplo.com');
    await v.page.getByText('Pronto!').first().waitFor({ timeout: 4000 });
    expect(v.sent.length === 1 && v.sent[0].p_origem === `${tag}-ios`, `${url} join sent ${JSON.stringify(v.sent)}`);
    await v.close();
  }
  return `${routes.length} calculators`;
});

await check('all 9 page templates have favicon, canonical, complete OG metadata with HTTP 200 image, and valid JSON-LD without fake ratings', async () => {
  const templates = [
    '/', '/ferramentas/', '/ferramentas/montador-taco/', '/ferramentas/1rm-rir-anilhas/', '/ferramentas/imposto-dois-apps/',
    '/calculadora/', '/alimentos/', '/alimentos/arroz-tipo-1-cozido/', '/exercicios/', '/exercicios/supino-reto-com-barra/', '/privacidade/',
  ];
  const v = await visitor();
  const checkedImages = new Set();
  for (const url of templates) {
    await v.page.goto(base + url);
    const meta = await v.page.evaluate(() => {
      const m = k => document.querySelector(`meta[property="${k}"], meta[name="${k}"]`)?.getAttribute('content') || '';
      const ldTexts = [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent);
      return {
        canonical: document.querySelector('link[rel=canonical]')?.getAttribute('href') || '',
        favicon: document.querySelector('link[rel=icon]')?.getAttribute('href') || '',
        appleIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') || '',
        ogTitle: m('og:title'), ogDesc: m('og:description'), ogImage: m('og:image'),
        ogW: m('og:image:width'), ogH: m('og:image:height'), ogAlt: m('og:image:alt'),
        twitter: m('twitter:card'), ldTexts,
      };
    });
    expect(meta.canonical === SITE + url, `${url} canonical is ${meta.canonical}`);
    expect(meta.favicon && meta.appleIcon, `${url} missing favicon or apple-touch-icon`);
    expect(meta.ogTitle && meta.ogDesc && meta.ogImage && meta.ogW === '1200' && meta.ogH === '630' && meta.ogAlt && meta.twitter === 'summary_large_image', `${url} incomplete OG/Twitter metadata`);
    expect(meta.ldTexts.length > 0, `${url} missing JSON-LD`);
    for (const raw of meta.ldTexts) {
      JSON.parse(raw);
      expect(!raw.includes('aggregateRating') && !raw.includes('"review"'), `${url} has fake rating/review in JSON-LD`);
    }
    const imgPath = new URL(meta.ogImage).pathname;
    if (!checkedImages.has(imgPath)) {
      const res = await fetch(base + imgPath);
      expect(res.status === 200, `og:image ${imgPath} returned HTTP ${res.status}`);
      checkedImages.add(imgPath);
    }
  }
  await v.close();
  return `${templates.length} routes`;
});

await check('the leave and privacy pages still load', async () => {
  const v = await visitor();
  await v.page.goto(base + `/lista/sair/#t=${LEAVE_TOKEN}`);
  await v.page.getByRole('button', { name: 'Sair da lista' }).waitFor({ timeout: 3000 });
  await v.page.goto(base + '/lista/privacidade/');
  await v.page.getByRole('heading', { name: /privacidade/i }).first().waitFor({ timeout: 3000 });
  await v.close();
});

await browser.close();
server.close();
const failed = results.filter(r => !r.ok).length;
console.log(failed ? `CHECK FAILED (${failed} of ${results.length})` : `CHECK OK (${results.length} checks)`);
process.exit(failed ? 1 : 0);
