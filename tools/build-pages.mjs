// Builds the generated Google pages, each from data copied in from the Kilo app repo:
//   /alimentos/   every TACO food (data/taco.json, see tools/copy-taco-data.mjs): calories and macros per 100 g, the table's
//                 credit line and the waitlist box tagged seo-food; the index lists them by category.
//   /exercicios/  every exercise in the app's library (data/exercises.json, see tools/copy-exercise-data.mjs): the muscle,
//                 the app's how-to tip and the waitlist box tagged seo-exercise; the index lists them by muscle.
// It also rewrites both parts of sitemap.xml. Rerun it after copying new data; it replaces the whole of both folders.
//
//   node tools/build-pages.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://kiloapp.com.br';
const FOODS = 'alimentos';
const EXERCISES = 'exercicios';
// The TACO terms (p. ii of the 4th edition) allow reproducing it "desde que seja citada a fonte"; this is that citation,
// as the book's own catalogue entry gives it.
const CREDIT = 'Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada. NEPA–UNICAMP, Campinas, 2011';
const TACO_URL = 'https://www.nepa.unicamp.br/arquivo/uploads/taco-4-edicao-ampliada-e-revisada/taco_4_edicao_ampliada_e_revisada/';
const MACROS = [['protein', 'Proteína'], ['carbs', 'Carboidrato'], ['fat', 'Gordura']];
const RELATED = 8;

const taco = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/taco.json'), 'utf8'));
const library = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/exercises.json'), 'utf8'));

const escape = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const grams = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const kcal = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const slugOf = name => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/%/g, ' por cento ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** The nearest items to `item` in `list`'s own order, then back in that order. */
const nearest = (list, item) => {
  const at = list.indexOf(item);
  return list.filter(other => other !== item).sort((a, b) => Math.abs(list.indexOf(a) - at) - Math.abs(list.indexOf(b) - at)).slice(0, RELATED)
    .sort((a, b) => list.indexOf(a) - list.indexOf(b));
};

// ---- Shared parts of every page ----

function head({ title, description, url, tag, breadcrumb }) {
  const ld = breadcrumb ? `\n<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumb.map(([name, href], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      ...(href ? { item: `${SITE}${href}` } : { item: `${SITE}${url}` }),
    })),
  }).replace(/</g, '\\u003c')}</script>` : '';
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="icon" href="/favicon.ico?v=2" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
<meta name="color-scheme" content="light dark">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${SITE}${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Kilo">
<meta property="og:locale" content="pt_BR">
<meta property="og:url" content="${SITE}${url}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${SITE}/assets/img/compartilhar.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="O app de treino e dieta que aprende com você: o Kilo no iPhone, ao lado do gorila do Kilo">
<meta name="twitter:card" content="summary_large_image">${ld}
<link rel="stylesheet" href="/assets/pages.css">
</head>
<body>
<div class="wrap">
  <header class="top"><a class="brand" href="/"><span class="mark" aria-hidden="true">K</span>Kilo</a><a class="head-cta" href="/?origem=${tag}">Entrar na lista</a></header>
`;
}

/** The waitlist box, tagged for the page type so sign-ups are counted per kind of page. */
const joinCard = ({ title, lead, tag }) => `  <section class="join-card" aria-labelledby="join-title">
    <img class="join-gorilla" src="/assets/img/gorila.webp" width="204" height="360" alt="" loading="lazy" decoding="async">
    <h2 id="join-title">${title}</h2>
    <p>${lead}</p>
    <a class="cta" href="/?origem=${tag}">Entrar na lista de espera</a>
    <p class="small">Grátis, sem anúncios. Primeiro no iPhone.</p>
  </section>
`;

const footer = (note = 'O Kilo é uma ferramenta de registro e não substitui orientação médica ou de um nutricionista.') => `  <footer>
    <a href="/">Página inicial do Kilo</a>
    <a href="/ferramentas/">Ferramentas de academia</a>
    <a href="/${FOODS}/">Calorias dos alimentos</a>
    <a href="/${EXERCISES}/">Como fazer os exercícios</a>
    <a href="/calculadora/">Calculadora de calorias</a>
    <a href="mailto:contato@kiloapp.com.br">contato@kiloapp.com.br</a>
    <p class="note">${note}</p>
  </footer>
</div>
</body>
</html>
`;

const crumbs = items => `  <nav class="crumbs" aria-label="Você está em"><ol>${items.map(([label, href]) => `<li>${href ? `<a href="${href}">${escape(label)}</a>` : `<span aria-current="page">${escape(label)}</span>`}</li>`).join('')}</ol></nav>
`;

// ---- Foods ----

/**
 * The table's name as people say it, for headings, titles and addresses: "Arroz, integral, cozido" is "Arroz integral
 * cozido", "Coco, água de" is "Água de coco", and the table's footnote marks ("Cerveja, pilsen 2") are dropped.
 */
// Names the general rules below can't turn into Portuguese people say, by the table's food number.
const SAID = {
  7: 'Aveia em flocos crua', 14: 'Mistura para bolo', 21: 'Flocos de milho com sal', 22: 'Flocos de milho sem sal', 30: 'Mistura para curau de milho verde',
  48: 'Pão de forma de aveia', 50: 'Pão de forma de glúten', 51: 'Pão de forma de milho', 52: 'Pão de forma integral', 53: 'Pão francês', 54: 'Pão sovado',
  159: 'Molho de tomate industrializado', 171: 'Ameixa em calda enlatada', 173: 'Ameixa em calda enlatada drenada', 472: 'Aguardente de cana',
  535: 'Molho cuxá', 584: 'Tofu (queijo de soja)',
};
// "Laranja, baía, suco" is "Suco de laranja baía"; "Achocolatado, pó" is "Achocolatado em pó".
const KIND = /^(suco|polpa|extrato|purê|farinha|semente)\b/;
/** The table's footnote mark at the end of a name ("Cerveja, pilsen 2"), which the pages don't carry. */
const unmarked = name => name.replace(/(?<!tipo) \d$/, '');
function plain(food) {
  if (SAID[food.id]) return SAID[food.id];
  let parts = unmarked(food.name).split(/\s*,\s*/);
  const powder = parts.slice(1).includes('pó');
  if (powder) parts = parts.filter((part, i) => i === 0 || part !== 'pó');
  const kind = parts.findIndex((part, i) => i > 0 && KIND.test(part));
  if (kind > 0) parts = [`${parts[kind]} de ${parts[0].toLowerCase()}`, ...parts.slice(1).filter((part, i) => i + 1 !== kind)];
  else if (parts.length === 2 && / (de|para)$/.test(parts[1])) parts = [parts[1], parts[0].toLowerCase()];
  const text = parts.join(' ').replace(/\s+/g, ' ').trim() + (powder ? ' em pó' : '');
  return text[0].toUpperCase() + text.slice(1);
}

const categories = new Map(taco.categories.map(c => [c.id, { ...c, slug: slugOf(c.name), foods: [] }]));
const foodSlugs = new Set();
const foods = taco.foods.map(food => {
  const name = plain(food);
  const slug = slugOf(name);
  // An address must keep pointing at the same food, so a clash is fixed by hand (in SAID) rather than numbered.
  if (foodSlugs.has(slug)) throw new Error(`two foods would share /${FOODS}/${slug}/; give one a name in SAID`);
  foodSlugs.add(slug);
  const page = { ...food, slug, plain: name, url: `/${FOODS}/${slug}/` };
  categories.get(food.category).foods.push(page);
  return page;
});

const foodCard = lead => joinCard({
  title: 'O Kilo registra isso com um toque',
  lead: `${lead} A Tabela TACO já vem dentro do app, a busca funciona sem internet e os alimentos que você mais usa aparecem primeiro em cada refeição.`,
  tag: 'seo-food',
});
const foodRow = food => `<li><a href="${food.url}"><b>${escape(food.plain)}</b><span>${kcal(food.kcal)} kcal</span></a></li>`;

const NA_WORDS = { protein: 'a proteína', carbs: 'o carboidrato', fat: 'a gordura' };
function foodPage(food) {
  const category = categories.get(food.category);
  const p = food.plain;
  // Google shows about 60 characters; long names drop the words a search would not need.
  const title = [`${p}: calorias e macros · Kilo`, `${p}: calorias · Kilo`].find(t => t.length <= 60) ?? `${p}: calorias`;
  const description = `${p} tem ${kcal(food.kcal)} kcal em 100 g, com ${grams(food.protein)} g de proteína, ${grams(food.carbs)} g de carboidrato e ${grams(food.fat)} g de gordura, segundo a Tabela TACO.`;
  // The nearest foods in the table's own order: usually the same food cooked another way, then its neighbours.
  const related = nearest(category.foods, food);
  const na = food.notApplicable ?? [];
  const naNote = na.length ? `    <p class="na">A TACO marca ${na.map(k => NA_WORDS[k]).join(na.length > 2 ? ', ' : ' e ').replace(/, ([^,]*)$/, ' e $1')} deste alimento como “não se aplica”; aqui ${na.length > 1 ? 'aparecem' : 'aparece'} como 0, como no app.</p>\n` : '';
  const crumbItems = [['Kilo', '/'], ['Alimentos', `/${FOODS}/`], [category.name, `/${FOODS}/#${category.slug}`]];
  return head({ title, description, url: food.url, tag: 'seo-food', breadcrumb: [...crumbItems, [p, food.url]] })
    + crumbs(crumbItems)
    + `  <main>
  <h1>${escape(p)}</h1>
  <p class="sub">Calorias e macronutrientes em 100 g, pela Tabela TACO (nome na tabela: “${escape(unmarked(food.name))}”).</p>
  <section class="facts" aria-label="Valores em 100 g">
    <p class="kcal"><strong data-kcal>${kcal(food.kcal)}</strong> <span>kcal em 100 g</span></p>
    <table class="macros">
${MACROS.map(([key, label]) => `      <tr><th scope="row">${label}</th><td data-${key}>${grams(food[key])} g</td></tr>`).join('\n')}
    </table>
${naNote}  </section>
  <p class="source">Fonte: <a href="${TACO_URL}">${CREDIT}</a>. Valores por 100 g da parte comestível.</p>
${foodCard(`No Kilo, você busca “${escape(p.toLowerCase())}”, escolhe quantos gramas comeu e as calorias e os macros entram no seu dia.`)}
  <section class="more" aria-labelledby="more-title">
    <h2 id="more-title">Mais em ${escape(category.name)}</h2>
    <ul class="list">${related.map(foodRow).join('')}</ul>
    <p><a href="/${FOODS}/">Ver todos os ${foods.length} alimentos</a></p>
  </section>
  </main>
` + footer();
}

function foodIndex() {
  const groups = [...categories.values()].filter(c => c.foods.length);
  const crumbItems = [['Kilo', '/'], ['Alimentos', null]];
  return head({
    title: 'Calorias dos alimentos: Tabela TACO completa · Kilo',
    description: `Calorias, proteína, carboidrato e gordura em 100 g dos ${foods.length} alimentos da Tabela TACO (NEPA–UNICAMP), por categoria: arroz, feijão, frutas, carnes e mais.`,
    url: `/${FOODS}/`,
    tag: 'seo-food',
    breadcrumb: crumbItems,
  })
    + crumbs(crumbItems)
    + `  <main>
  <h1>Calorias dos alimentos</h1>
  <p class="sub">Os ${foods.length} alimentos da Tabela TACO, com calorias, proteína, carboidrato e gordura em 100 g. Toque em um alimento para ver tudo.</p>
  <ul class="jump" aria-label="Categorias">${groups.map(c => `<li><a href="#${c.slug}">${escape(c.name)}</a></li>`).join('')}</ul>
${foodCard('No Kilo, você busca o alimento, escolhe quantos gramas comeu e as calorias e os macros entram no seu dia.')}
${groups.map(c => `  <section class="group" id="${c.slug}" aria-labelledby="h-${c.slug}">
    <h2 id="h-${c.slug}">${escape(c.name)}</h2>
    <ul class="list">${c.foods.map(foodRow).join('')}</ul>
  </section>
`).join('')}  <p class="source">Fonte: <a href="${TACO_URL}">${CREDIT}</a>. Valores por 100 g da parte comestível.</p>
  </main>
  <script src="/assets/index-filter.js" data-label="Buscar alimento" data-none="Nenhum alimento com esse nome. Tente outra palavra." defer></script>
` + footer();
}

// ---- Exercises ----

// The app's muscle groups, in the order the index shows them, with the Portuguese the app's filter uses and the words for
// "exercises for ...". "other" holds cardio, mobility and whole-body moves, which the app labels "Outros".
const MUSCLES = [
  ['chest', 'Peito', 'o peito'], ['back', 'Costas', 'as costas'], ['shoulders', 'Ombros', 'os ombros'], ['biceps', 'Bíceps', 'o bíceps'],
  ['triceps', 'Tríceps', 'o tríceps'], ['forearms', 'Antebraços', 'os antebraços'], ['quads', 'Quadríceps', 'o quadríceps'],
  ['hamstrings', 'Posteriores de coxa', 'os posteriores de coxa'], ['glutes', 'Glúteos', 'os glúteos'], ['calves', 'Panturrilhas', 'as panturrilhas'],
  ['core', 'Core e abdômen', 'o core e o abdômen'], ['other', 'Cardio e outros', null],
];
const muscles = new Map(MUSCLES.map(([key, label, forWhat]) => [key, { key, label, forWhat, slug: slugOf(label), exercises: [] }]));
// An exercise's address never changes, even if the app renames it: data/exercise-addresses.json keeps the address each app
// exercise (by its slug) was first given, and only exercises new to the library get one made from their Portuguese name.
const ADDRESSES = path.join(ROOT, 'data/exercise-addresses.json');
const addresses = fs.existsSync(ADDRESSES) ? JSON.parse(fs.readFileSync(ADDRESSES, 'utf8')) : {};
const exerciseSlugs = new Set();
const exercises = library.exercises.map(exercise => {
  const group = muscles.get(exercise.muscle);
  if (!group) throw new Error(`${exercise.slug} has muscle group "${exercise.muscle}", which the pages don't know; add it to MUSCLES`);
  const slug = addresses[exercise.slug] ?? slugOf(exercise.namePt);
  if (exerciseSlugs.has(slug)) throw new Error(`two exercises would share /${EXERCISES}/${slug}/ (${exercise.namePt}); set one by hand in data/exercise-addresses.json`);
  exerciseSlugs.add(slug);
  addresses[exercise.slug] = slug;
  const page = { ...exercise, url: `/${EXERCISES}/${slug}/`, pageSlug: slug };
  group.exercises.push(page);
  return page;
});
const alphabetical = list => [...list].sort((a, b) => a.namePt.localeCompare(b.namePt, 'pt-BR'));

// Only what the approved App Store text says the app does.
const exerciseCard = lead => joinCard({
  title: 'No Kilo, a carga da próxima série vem sugerida',
  lead: `${lead} Você registra carga, repetições e RIR em cada série, com os números da última vez já preenchidos, e cada exercício tem histórico, calendário e gráfico.`,
  tag: 'seo-exercise',
});
const exerciseRow = exercise => `<li><a href="${exercise.url}"><b>${escape(exercise.namePt)}</b></a></li>`;
const SAFETY = 'Dicas gerais de técnica, não uma prescrição. Comece leve e pare se sentir dor.';
const firstSentence = text => text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text;
const lowerFirst = text => text[0].toLowerCase() + text.slice(1);
/** The English name, unless the Portuguese name already says it ("Burpee", "Air Bike (Assault Bike)"). */
const englishName = exercise => (exercise.namePt.toLowerCase().includes(exercise.nameEn.toLowerCase()) ? null : exercise.nameEn);

function exercisePage(exercise) {
  const group = muscles.get(exercise.muscle);
  const n = exercise.namePt;
  const title = [`${n}: como fazer · Kilo`, `${n}: como fazer`].find(t => t.length <= 60) ?? n;
  // Google shows about 160 characters: the name, then the tip's first step when it fits.
  const tipped = `Como fazer ${n}: ${lowerFirst(firstSentence(exercise.tipPt))}`;
  const description = tipped.length <= 160 ? tipped
    : `Como fazer ${n}${group.forWhat ? `, exercício para ${group.forWhat}` : ''}: uma dica curta de execução e exercícios parecidos.`;
  const english = englishName(exercise);
  const crumbItems = [['Kilo', '/'], ['Exercícios', `/${EXERCISES}/`], [group.label, `/${EXERCISES}/#${group.slug}`]];
  return head({ title, description, url: exercise.url, tag: 'seo-exercise', breadcrumb: [...crumbItems, [n, exercise.url]] })
    + crumbs(crumbItems)
    + `  <main>
  <h1>${escape(n)}</h1>
  <p class="sub">Grupo muscular: <span data-muscle>${escape(group.label)}</span>.${english ? ` Em inglês: <span lang="en">${escape(english)}</span>.` : ''}${exercise.unilateral ? ' Feito um lado de cada vez.' : ''}</p>
  <section class="facts how" aria-labelledby="how-title">
    <h2 id="how-title">Como fazer</h2>
    <p data-tip>${escape(exercise.tipPt)}</p>
    <p class="na">${SAFETY}</p>
  </section>
${exerciseCard('Este exercício já está no app, com esta dica.')}
  <section class="more" aria-labelledby="more-title">
    <h2 id="more-title">${group.forWhat ? `Mais exercícios para ${escape(group.forWhat)}` : `Mais exercícios: ${escape(group.label.toLowerCase())}`}</h2>
    <ul class="list">${nearest(group.exercises, exercise).map(exerciseRow).join('')}</ul>
    <p><a href="/${EXERCISES}/">Ver todos os ${exercises.length} exercícios</a></p>
  </section>
  </main>
` + footer('O Kilo é uma ferramenta de registro e não substitui orientação de um profissional de educação física ou de um médico.');
}

function exerciseIndex() {
  const groups = [...muscles.values()].filter(g => g.exercises.length);
  const crumbItems = [['Kilo', '/'], ['Exercícios', null]];
  return head({
    title: 'Como fazer os exercícios da academia · Kilo',
    description: `Como fazer ${exercises.length} exercícios de academia, por grupo muscular: peito, costas, ombros, braços, pernas, glúteos, abdômen e cardio, cada um com uma dica curta.`,
    url: `/${EXERCISES}/`,
    tag: 'seo-exercise',
    breadcrumb: crumbItems,
  })
    + crumbs(crumbItems)
    + `  <main>
  <h1>Como fazer os exercícios</h1>
  <p class="sub">Os ${exercises.length} exercícios que vêm no Kilo, por grupo muscular, cada um com uma dica curta de execução. Toque em um exercício para ver a dica.</p>
  <ul class="jump" aria-label="Grupos musculares">${groups.map(g => `<li><a href="#${g.slug}">${escape(g.label)}</a></li>`).join('')}</ul>
${exerciseCard('Cada exercício desta lista já vem no app, com a sua dica.')}
${groups.map(g => `  <section class="group" id="${g.slug}" aria-labelledby="h-${g.slug}">
    <h2 id="h-${g.slug}">${escape(g.label)}</h2>
    <ul class="list">${alphabetical(g.exercises).map(exerciseRow).join('')}</ul>
  </section>
`).join('')}  </main>
  <script src="/assets/index-filter.js" data-label="Buscar exercício" data-none="Nenhum exercício com esse nome. Tente outra palavra." defer></script>
` + footer('O Kilo é uma ferramenta de registro e não substitui orientação de um profissional de educação física ou de um médico.');
}

// ---- Writing ----

function writeFolder(dir, pages) {
  const out = path.join(ROOT, dir);
  fs.rmSync(out, { recursive: true, force: true });
  for (const [rel, html] of pages) {
    fs.mkdirSync(path.join(out, rel), { recursive: true });
    fs.writeFileSync(path.join(out, rel, 'index.html'), html);
  }
}
writeFolder(FOODS, [['', foodIndex()], ...foods.map(food => [food.slug, foodPage(food)])]);
writeFolder(EXERCISES, [['', exerciseIndex()], ...exercises.map(exercise => [exercise.pageSlug, exercisePage(exercise)])]);
fs.writeFileSync(ADDRESSES, '{\n' + Object.entries(addresses).map(([slug, page]) => `  ${JSON.stringify(slug)}: ${JSON.stringify(page)}`).join(',\n') + '\n}\n');

// ---- Curated TACO staples for /ferramentas/montador-taco/ ----
// Every nutrition value is exported verbatim from data/taco.json (TACO 4a ed., NEPA-UNICAMP).
const STAPLE_SPECS = [
  // Proteínas (aves, bovinos, suínos, peixes, ovos)
  { id: 410, group: 'proteinas', label: 'Peito de frango grelhado (sem pele)', defaultG: 150, pair: 409, state: 'cozido' },
  { id: 409, group: 'proteinas', label: 'Peito de frango cru (sem pele)', defaultG: 150, pair: 410, state: 'cru' },
  { id: 408, group: 'proteinas', label: 'Peito de frango cozido (sem pele)', defaultG: 150, pair: 409, state: 'cozido' },
  { id: 413, group: 'proteinas', label: 'Sobrecoxa de frango assada (sem pele)', defaultG: 150, pair: 414, state: 'cozido' },
  { id: 414, group: 'proteinas', label: 'Sobrecoxa de frango crua (sem pele)', defaultG: 150, pair: 413, state: 'cru' },
  { id: 398, group: 'proteinas', label: 'Coxa de frango cozida (sem pele)', defaultG: 150, pair: 399, state: 'cozido' },
  { id: 399, group: 'proteinas', label: 'Coxa de frango crua (sem pele)', defaultG: 150, pair: 398, state: 'cru' },
  { id: 377, group: 'proteinas', label: 'Patinho bovino grelhado (sem gordura)', defaultG: 150, pair: 376, state: 'cozido' },
  { id: 376, group: 'proteinas', label: 'Patinho bovino cru (sem gordura)', defaultG: 150, pair: 377, state: 'cru' },
  { id: 326, group: 'proteinas', label: 'Acém bovino moído cozido', defaultG: 150, pair: 327, state: 'cozido' },
  { id: 327, group: 'proteinas', label: 'Acém bovino moído cru', defaultG: 150, pair: 326, state: 'cru' },
  { id: 346, group: 'proteinas', label: 'Contra-filé grelhado (sem gordura)', defaultG: 150, pair: 345, state: 'cozido' },
  { id: 345, group: 'proteinas', label: 'Contra-filé cru (sem gordura)', defaultG: 150, pair: 346, state: 'cru' },
  { id: 351, group: 'proteinas', label: 'Coxão mole cozido (sem gordura)', defaultG: 150, pair: 352, state: 'cozido' },
  { id: 370, group: 'proteinas', label: 'Miolo de alcatra grelhado (sem gordura)', defaultG: 150, pair: 369, state: 'cozido' },
  { id: 371, group: 'proteinas', label: 'Músculo bovino cozido (sem gordura)', defaultG: 150, pair: 372, state: 'cozido' },
  { id: 432, group: 'proteinas', label: 'Lombo suíno assado', defaultG: 150, pair: 433, state: 'cozido' },
  { id: 433, group: 'proteinas', label: 'Lombo suíno cru', defaultG: 150, pair: 432, state: 'cru' },
  { id: 301, group: 'proteinas', label: 'Filé de merluza assado', defaultG: 150, pair: 302, state: 'cozido' },
  { id: 302, group: 'proteinas', label: 'Filé de merluza cru', defaultG: 150, pair: 301, state: 'cru' },
  { id: 317, group: 'proteinas', label: 'Salmão grelhado (sem pele)', defaultG: 150, pair: 316, state: 'cozido' },
  { id: 316, group: 'proteinas', label: 'Salmão cru (sem pele)', defaultG: 150, pair: 317, state: 'cru' },
  { id: 277, group: 'proteinas', label: 'Atum em conserva (em óleo)', defaultG: 100 },
  { id: 318, group: 'proteinas', label: 'Sardinha assada', defaultG: 100 },
  { id: 488, group: 'proteinas', label: 'Ovo de galinha cozido', defaultG: 100, pair: 490, state: 'cozido' },
  { id: 490, group: 'proteinas', label: 'Ovo de galinha frito', defaultG: 100, pair: 488, state: 'frito' },
  { id: 486, group: 'proteinas', label: 'Clara de ovo cozida', defaultG: 100 },
  // Carboidratos
  { id: 3, group: 'carbos', label: 'Arroz branco cozido (tipo 1)', defaultG: 200, pair: 4, state: 'cozido' },
  { id: 4, group: 'carbos', label: 'Arroz branco cru (tipo 1)', defaultG: 100, pair: 3, state: 'cru' },
  { id: 1, group: 'carbos', label: 'Arroz integral cozido', defaultG: 200, pair: 2, state: 'cozido' },
  { id: 2, group: 'carbos', label: 'Arroz integral cru', defaultG: 100, pair: 1, state: 'cru' },
  { id: 88, group: 'carbos', label: 'Batata doce cozida', defaultG: 200, pair: 89, state: 'cozido' },
  { id: 89, group: 'carbos', label: 'Batata doce crua', defaultG: 150, pair: 88, state: 'cru' },
  { id: 91, group: 'carbos', label: 'Batata inglesa cozida', defaultG: 200, pair: 92, state: 'cozido' },
  { id: 92, group: 'carbos', label: 'Batata inglesa crua', defaultG: 150, pair: 91, state: 'cru' },
  { id: 129, group: 'carbos', label: 'Mandioca cozida', defaultG: 150, pair: 130, state: 'cozido' },
  { id: 130, group: 'carbos', label: 'Mandioca crua', defaultG: 150, pair: 129, state: 'cru' },
  { id: 7, group: 'carbos', label: 'Aveia em flocos crua', defaultG: 50 },
  { id: 40, group: 'carbos', label: 'Macarrão de trigo cru', defaultG: 100 },
  { id: 53, group: 'carbos', label: 'Pão francês', defaultG: 50 },
  { id: 52, group: 'carbos', label: 'Pão de forma integral', defaultG: 50 },
  { id: 533, group: 'carbos', label: 'Cuscuz de milho cozido', defaultG: 150 },
  { id: 551, group: 'carbos', label: 'Tapioca com manteiga', defaultG: 100 },
  // Feijões e leguminosas
  { id: 561, group: 'feijoes', label: 'Feijão carioca cozido', defaultG: 100, pair: 562, state: 'cozido' },
  { id: 562, group: 'feijoes', label: 'Feijão carioca cru', defaultG: 50, pair: 561, state: 'cru' },
  { id: 567, group: 'feijoes', label: 'Feijão preto cozido', defaultG: 100, pair: 568, state: 'cozido' },
  { id: 568, group: 'feijoes', label: 'Feijão preto cru', defaultG: 50, pair: 567, state: 'cru' },
  { id: 577, group: 'feijoes', label: 'Lentilha cozida', defaultG: 100, pair: 578, state: 'cozido' },
  { id: 578, group: 'feijoes', label: 'Lentilha crua', defaultG: 50, pair: 577, state: 'cru' },
  // Frutas e vegetais
  { id: 182, group: 'frutas', label: 'Banana prata crua', defaultG: 100 },
  { id: 179, group: 'frutas', label: 'Banana nanica crua', defaultG: 100 },
  { id: 222, group: 'frutas', label: 'Maçã Fuji com casca', defaultG: 130 },
  { id: 226, group: 'frutas', label: 'Mamão Papaia cru', defaultG: 150 },
  { id: 239, group: 'frutas', label: 'Morango cru', defaultG: 100 },
  { id: 163, group: 'frutas', label: 'Abacate cru', defaultG: 100 },
  { id: 100, group: 'frutas', label: 'Brócolis cozido', defaultG: 100 },
  { id: 78, group: 'frutas', label: 'Alface crespa crua', defaultG: 50 },
  { id: 157, group: 'frutas', label: 'Tomate cru com semente', defaultG: 80 },
  // Laticínios e gorduras
  { id: 449, group: 'laticinios', label: 'Iogurte natural desnatado', defaultG: 170 },
  { id: 448, group: 'laticinios', label: 'Iogurte natural integral', defaultG: 170 },
  { id: 456, group: 'laticinios', label: 'Leite de vaca desnatado em pó', defaultG: 30 },
  { id: 461, group: 'laticinios', label: 'Queijo minas frescal', defaultG: 50 },
  { id: 469, group: 'laticinios', label: 'Queijo ricota', defaultG: 50 },
  { id: 463, group: 'laticinios', label: 'Queijo mozarela', defaultG: 30 },
  { id: 468, group: 'laticinios', label: 'Requeijão cremoso', defaultG: 30 },
  { id: 260, group: 'laticinios', label: 'Azeite de oliva extra virgem', defaultG: 10 },
  { id: 261, group: 'laticinios', label: 'Manteiga com sal', defaultG: 10 },
  { id: 557, group: 'laticinios', label: 'Amendoim cru', defaultG: 30 },
  { id: 588, group: 'laticinios', label: 'Castanha-de-caju torrada', defaultG: 30 },
];
const RAW_COOKED_PAIRS = [
  { key: 'frango-peito', title: 'Peito de frango (sem pele)', rawId: 409, cookedId: 410, cookedVerb: 'grelhado', basis: 'protein', note: 'Perde água na grelha: 100 g grelhados concentram quase 49% mais proteína que 100 g crus.' },
  { key: 'arroz-branco', title: 'Arroz branco (tipo 1)', rawId: 4, cookedId: 3, cookedVerb: 'cozido', basis: 'kcal', note: 'Absorve água ao cozinhar: 100 g crus rendem cerca de 280 g cozidos com as mesmas calorias.' },
  { key: 'arroz-integral', title: 'Arroz integral', rawId: 2, cookedId: 1, cookedVerb: 'cozido', basis: 'kcal', note: 'Quase triplica de peso na panela: registrar arroz cozido como cru quase triplica as calorias.' },
  { key: 'feijao-carioca', title: 'Feijão carioca', rawId: 562, cookedId: 561, cookedVerb: 'cozido', basis: 'kcal', note: 'De molho e cozido com caldo, 100 g crus rendem mais de 400 g cozidos na TACO.' },
  { key: 'patinho', title: 'Patinho bovino (sem gordura)', rawId: 376, cookedId: 377, cookedVerb: 'grelhado', basis: 'protein', note: 'Encolhe ao grelhar: 100 g grelhados concentram 35,9 g de proteína contra 21,7 g crus.' },
  { key: 'acem-moido', title: 'Acém bovino moído', rawId: 327, cookedId: 326, cookedVerb: 'cozido', basis: 'protein', note: 'Perde líquido na panela e fica mais denso por 100 g depois de pronto.' },
  { key: 'batata-doce', title: 'Batata doce', rawId: 89, cookedId: 88, cookedVerb: 'cozida', basis: 'kcal', note: 'Absorve água no cozimento em água: 100 g cozidas têm menos carboidrato que 100 g cruas.' },
  { key: 'merluza', title: 'Filé de merluza', rawId: 302, cookedId: 301, cookedVerb: 'assado', basis: 'protein', note: 'Peixe magro perde bastante água no forno: 100 g assados sobem de 16,6 g para 26,6 g de proteína.' },
];
const foodById = new Map(foods.map(f => [f.id, f]));
const staples = STAPLE_SPECS.map(spec => {
  const f = foodById.get(spec.id);
  if (!f) throw new Error(`TACO staple id ${spec.id} missing from data/taco.json`);
  return {
    id: f.id,
    label: spec.label,
    tacoName: unmarked(f.name),
    group: spec.group,
    kcal: f.kcal,
    protein: f.protein,
    carbs: f.carbs,
    fat: f.fat,
    defaultG: spec.defaultG,
    pair: spec.pair ?? null,
    state: spec.state ?? null,
    url: f.url,
  };
});
const pairs = RAW_COOKED_PAIRS.map(p => {
  const raw = foodById.get(p.rawId), cooked = foodById.get(p.cookedId);
  if (!raw || !cooked) throw new Error(`TACO raw/cooked pair ${p.key} missing id`);
  return {
    key: p.key,
    title: p.title,
    cookedVerb: p.cookedVerb,
    basis: p.basis,
    note: p.note,
    raw: { id: raw.id, name: unmarked(raw.name), kcal: raw.kcal, protein: raw.protein, carbs: raw.carbs, fat: raw.fat, url: raw.url },
    cooked: { id: cooked.id, name: unmarked(cooked.name), kcal: cooked.kcal, protein: cooked.protein, carbs: cooked.carbs, fat: cooked.fat, url: cooked.url },
  };
});
fs.writeFileSync(
  path.join(ROOT, 'assets/taco-staples.js'),
  `// Generated by tools/build-pages.mjs verbatim from data/taco.json (${CREDIT}).\nwindow.KILO_TACO_CREDIT = ${JSON.stringify(CREDIT)};\nwindow.KILO_TACO_STAPLES = ${JSON.stringify(staples)};\nwindow.KILO_TACO_PAIRS = ${JSON.stringify(pairs)};\n`
);

const FERRAMENTAS_URLS = ['/ferramentas/montador-taco/', '/ferramentas/1rm-rir-anilhas/', '/ferramentas/imposto-dois-apps/'];

// Each folder's part of the sitemap sits between two marker comments; everything else in it is hand-written.
const sitemapFile = path.join(ROOT, 'sitemap.xml');
let sitemap = fs.readFileSync(sitemapFile, 'utf8');
for (const [dir, urls] of [['ferramentas', FERRAMENTAS_URLS], [FOODS, foods.map(f => f.url)], [EXERCISES, exercises.map(e => e.url)]]) {
  const START = `  <!-- ${dir}: written by tools/build-pages.mjs -->`, END = `  <!-- /${dir} -->`;
  const marks = [sitemap.split(START).length - 1, sitemap.split(END).length - 1];
  if (marks.join() !== '0,0' && marks.join() !== '1,1') throw new Error(`sitemap.xml has ${marks[0]} start and ${marks[1]} end markers for /${dir}/; fix it by hand`);
  const block = [START, ...[`/${dir}/`, ...urls].map(url => `  <url><loc>${SITE}${url}</loc></url>`), END].join('\n');
  sitemap = sitemap.includes(START)
    ? sitemap.slice(0, sitemap.indexOf(START)) + block + sitemap.slice(sitemap.indexOf(END) + END.length)
    : sitemap.replace('</urlset>', block + '\n</urlset>');
}
fs.writeFileSync(sitemapFile, sitemap);
console.log(`wrote /${FOODS}/ with ${foods.length} food pages, /${EXERCISES}/ with ${exercises.length} exercise pages, ${staples.length} TACO staples; sitemap updated`);
