// Interactive "Imposto dos 2 Apps" calculator for /ferramentas/imposto-dois-apps/.
// Every price is a verified public annual list price on the Brazil App Store (Dec 2026).
(function () {
  var DIET_APPS = [
    { id: 'myfitnesspal', name: 'MyFitnessPal Premium', annual: 329.90, note: 'Anual tabela · código de barras e sem anúncios no Premium', storeUrl: 'https://apps.apple.com/br/app/id341232718' },
    { id: 'fatsecret',    name: 'FatSecret Pro',        annual: 234.90, note: 'Anual tabela · diário sem integração de carga/RIR',          storeUrl: 'https://apps.apple.com/br/app/id347184248' },
    { id: 'macrofactor',  name: 'MacroFactor',          annual: 399.90, note: 'Anual · sem plano grátis e sem Tabela TACO nativa',          storeUrl: 'https://apps.apple.com/br/app/id1553503471' },
    { id: 'yazio',        name: 'Yazio',                annual: 214.90, note: 'Anual tabela · foco em jejum e controle calórico geral',     storeUrl: 'https://apps.apple.com/br/app/id946099227' },
    { id: 'none',         name: 'Nenhum',               annual: 0,      note: 'Não pago app de dieta hoje',                                 storeUrl: null },
  ];

  var WORKOUT_APPS = [
    { id: 'hevy',    name: 'Hevy Pro',    annual: 99.90,  note: 'Anual · sem dieta nem Tabela TACO',                  storeUrl: 'https://apps.apple.com/br/app/id1458862350' },
    { id: 'strong',  name: 'Strong Pro',  annual: 117.90, note: 'Anual tabela · apenas registro de treino',           storeUrl: 'https://apps.apple.com/br/app/id464254577' },
    { id: 'liftoff', name: 'Liftoff Pro', annual: 199.90, note: 'Anual tabela · apenas treino de força',              storeUrl: 'https://apps.apple.com/br/app/id6448081563' },
    { id: 'gymwp',   name: 'Gym WP',      annual: 179.90, note: 'Anual tabela · fichas de academia, sem dieta TACO',  storeUrl: 'https://apps.apple.com/br/app/id1524374229' },
    { id: 'none',    name: 'Nenhum',      annual: 0,      note: 'Não pago app de treino hoje',                        storeUrl: null },
  ];

  var MAX_THREE_YEAR = (399.90 + 199.90) * 3; // Highest possible stack for proportional bar scaling

  var state = {
    dietId: 'myfitnesspal',
    workoutId: 'hevy',
  };

  var fmtBRL = function (n) {
    return 'R$\u00a0' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else node.setAttribute(k, attrs[k]);
      });
    }
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function findById(list, id) {
    return list.find(function (a) { return a.id === id; }) || list[list.length - 1];
  }

  function calculate(dietId, workoutId) {
    var diet = findById(DIET_APPS, dietId);
    var workout = findById(WORKOUT_APPS, workoutId);
    var annual = Math.round((diet.annual + workout.annual) * 100) / 100;
    var monthly = Math.round((annual / 12) * 100) / 100;
    var threeYears = Math.round(annual * 3 * 100) / 100;
    return { diet: diet, workout: workout, annual: annual, monthly: monthly, threeYears: threeYears };
  }

  function buildOptionList(containerId, groupName, apps, selectedId, onChange) {
    var box = document.getElementById(containerId);
    box.textContent = '';
    apps.forEach(function (app) {
      var label = el('label', { class: 'app-card' });
      var left = el('span', { class: 'app-card-left' });
      var radio = el('input', { type: 'radio', name: groupName, value: app.id });
      if (app.id === selectedId) radio.checked = true;
      radio.addEventListener('change', function () {
        if (radio.checked) onChange(app.id);
      });
      var textWrap = el('span');
      textWrap.appendChild(el('span', { class: 'app-name' }, app.name));
      textWrap.appendChild(el('span', { class: 'app-meta' }, app.note));
      left.appendChild(radio);
      left.appendChild(textWrap);

      var price = el('span', { class: 'app-price' }, app.annual > 0 ? fmtBRL(app.annual) + '/ano' : 'R$\u00a00,00');
      label.appendChild(left);
      label.appendChild(price);
      box.appendChild(label);
    });
  }

  function renderSources() {
    var tbody = document.getElementById('sources-tbody');
    tbody.textContent = '';
    var rows = DIET_APPS.filter(function (a) { return a.storeUrl; }).map(function (a) { return { app: a, cat: 'Dieta' }; })
      .concat(WORKOUT_APPS.filter(function (a) { return a.storeUrl; }).map(function (a) { return { app: a, cat: 'Treino' }; }));
    rows.forEach(function (row) {
      var tr = el('tr');
      tr.appendChild(el('th', { scope: 'row' }, row.app.name));
      tr.appendChild(el('td', null, row.cat));
      tr.appendChild(el('td', null, fmtBRL(row.app.annual)));
      var tdLink = el('td');
      tdLink.appendChild(el('a', { href: row.app.storeUrl, rel: 'noopener noreferrer', target: '_blank' }, 'App Store BR'));
      tr.appendChild(tdLink);
      tbody.appendChild(tr);
    });
  }

  function formatShareText() {
    var res = calculate(state.dietId, state.workoutId);
    var combo = [res.diet, res.workout].filter(function (a) { return a.annual > 0; }).map(function (a) { return a.name + ' (' + fmtBRL(a.annual) + '/ano)'; }).join(' + ');
    if (!combo) return 'Compare o custo de apps de treino e dieta no Brasil: kiloapp.com.br/ferramentas/imposto-dois-apps/';
    return [
      'Imposto dos 2 apps (treino + dieta no Brasil):',
      combo,
      '• 1 ano: ' + fmtBRL(res.annual) + ' (' + fmtBRL(res.monthly) + '/mês)',
      '• 3 anos: ' + fmtBRL(res.threeYears),
      '• Kilo v1.0 (lançamento): R$ 0,00 — treino + Tabela TACO offline no mesmo app.',
      'Preços públicos App Store Brasil, dez/2026 · kiloapp.com.br/ferramentas/imposto-dois-apps/',
    ].join('\n');
  }

  function render() {
    var res = calculate(state.dietId, state.workoutId);
    document.getElementById('out-year').textContent = fmtBRL(res.annual);
    document.getElementById('out-month').textContent = 'Equivale a ' + fmtBRL(res.monthly) + ' / mês';
    document.getElementById('out-three').textContent = fmtBRL(res.threeYears);

    var picked = [res.diet, res.workout].filter(function (a) { return a.annual > 0; });
    var comboLabel = picked.length ? picked.map(function (a) { return a.name; }).join(' + ') : 'Nenhum app pago selecionado';
    document.getElementById('out-combo').textContent = comboLabel;

    document.getElementById('bar-apps-label').textContent = picked.length > 1 ? 'Seus 2 apps em 3 anos' : (picked.length === 1 ? picked[0].name + ' em 3 anos' : 'Nenhum app pago');
    document.getElementById('bar-apps-val').textContent = fmtBRL(res.threeYears);
    var pct = res.threeYears > 0 ? Math.max(8, Math.min(100, Math.round((res.threeYears / MAX_THREE_YEAR) * 100))) : 2;
    document.getElementById('bar-apps-fill').style.width = pct + '%';

    var verdict = document.getElementById('out-verdict');
    if (res.annual === 0) {
      verdict.textContent = 'Você marcou “Nenhum” nos dois campos. Escolha acima um app de dieta ou de treino para comparar o custo anual no Brasil.';
    } else if (picked.length === 2) {
      verdict.textContent = 'Juntando ' + res.diet.name + ' + ' + res.workout.name + ', são ' + fmtBRL(res.annual) + ' por ano (' + fmtBRL(res.threeYears) + ' em 3 anos) mantendo dois apps separados e sem Tabela TACO nativa. O Kilo v1.0 entra grátis e sem anúncios no lançamento.';
    } else {
      verdict.textContent = 'Só com ' + picked[0].name + ', são ' + fmtBRL(res.annual) + ' por ano (' + fmtBRL(res.threeYears) + ' em 3 anos) para apenas metade da rotina. O Kilo junta treino e Tabela TACO offline no mesmo app, grátis no lançamento (v1.0).';
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
    }
    fallbackCopy(text);
    return Promise.resolve();
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
  }

  function init() {
    buildOptionList('diet-list', 'diet', DIET_APPS, state.dietId, function (id) { state.dietId = id; render(); });
    buildOptionList('workout-list', 'workout', WORKOUT_APPS, state.workoutId, function (id) { state.workoutId = id; render(); });
    renderSources();
    render();

    document.getElementById('copy-tax').addEventListener('click', function () {
      copyText(formatShareText()).then(function () {
        var st = document.getElementById('copy-tax-status');
        st.textContent = 'Comparativo copiado!';
        clearTimeout(st._t);
        st._t = setTimeout(function () { st.textContent = ''; }, 3000);
      });
    });
  }

  window.KiloTaxTool = {
    DIET_APPS: DIET_APPS,
    WORKOUT_APPS: WORKOUT_APPS,
    calculate: calculate,
    formatShareText: formatShareText,
    getState: function () { return state; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
