// Interactive TACO plate builder + raw/cooked converter for /ferramentas/montador-taco/.
// All nutrition values come verbatim from window.KILO_TACO_STAPLES (generated from data/taco.json).
(function () {
  var STAPLES = window.KILO_TACO_STAPLES || [];
  var PAIRS = window.KILO_TACO_PAIRS || [];
  var byId = new Map();
  STAPLES.forEach(function (f) { byId.set(f.id, f); });

  var PRESETS = {
    almoco: [{ id: 3, g: 200 }, { id: 561, g: 100 }, { id: 410, g: 150 }, { id: 260, g: 5 }],
    cafe: [{ id: 7, g: 50 }, { id: 182, g: 100 }, { id: 488, g: 100 }, { id: 53, g: 50 }],
    postreino: [{ id: 1, g: 180 }, { id: 377, g: 150 }, { id: 100, g: 100 }],
  };

  var state = {
    plate: PRESETS.almoco.map(function (item) { return { id: item.id, g: item.g }; }),
    cat: 'todos',
    query: '',
    convKey: PAIRS[0] ? PAIRS[0].key : '',
    convGrams: 100,
    convDir: 'raw-to-cooked',
  };

  var norm = function (s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  };
  var fmtInt = function (n) { return Math.round(n).toLocaleString('pt-BR'); };
  var fmtDec = function (n) { return n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };

  function calcItem(item) {
    var f = byId.get(item.id);
    if (!f) return { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    var factor = Math.max(0, Number(item.g) || 0) / 100;
    return {
      kcal: f.kcal * factor,
      protein: f.protein * factor,
      carbs: f.carbs * factor,
      fat: f.fat * factor,
    };
  }

  function calcTotals(plate) {
    var out = { grams: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
    plate.forEach(function (item) {
      var m = calcItem(item);
      out.grams += Math.max(0, Number(item.g) || 0);
      out.kcal += m.kcal;
      out.protein += m.protein;
      out.carbs += m.carbs;
      out.fat += m.fat;
    });
    var macroKcal = out.protein * 4 + out.carbs * 4 + out.fat * 9;
    out.pctP = macroKcal > 0 ? Math.round((out.protein * 4 / macroKcal) * 100) : 0;
    out.pctC = macroKcal > 0 ? Math.round((out.carbs * 4 / macroKcal) * 100) : 0;
    out.pctF = macroKcal > 0 ? Math.max(0, 100 - out.pctP - out.pctC) : 0;
    return out;
  }

  function formatWhatsAppSummary() {
    var totals = calcTotals(state.plate);
    if (!state.plate.length) return 'Prato vazio — monte sua refeição em kiloapp.com.br/ferramentas/montador-taco/';
    var lines = [
      'Meu prato (Tabela TACO):',
    ];
    state.plate.forEach(function (item) {
      var f = byId.get(item.id);
      if (!f) return;
      var m = calcItem(item);
      lines.push('• ' + f.label + ' (' + fmtInt(item.g) + ' g): ' + fmtInt(m.kcal) + ' kcal · P ' + fmtDec(m.protein) + ' g · C ' + fmtDec(m.carbs) + ' g · G ' + fmtDec(m.fat) + ' g');
    });
    lines.push('');
    lines.push('Total: ' + fmtInt(totals.kcal) + ' kcal (' + fmtInt(totals.grams) + ' g)');
    lines.push('Proteína: ' + fmtDec(totals.protein) + ' g (' + totals.pctP + '%) · Carbo: ' + fmtDec(totals.carbs) + ' g (' + totals.pctC + '%) · Gordura: ' + fmtDec(totals.fat) + ' g (' + totals.pctF + '%)');
    lines.push('Fonte: Tabela TACO (4ª ed., NEPA–UNICAMP) · kiloapp.com.br/ferramentas/montador-taco/');
    return lines.join('\n');
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'dataset') Object.keys(attrs[k]).forEach(function (dk) { node.dataset[dk] = attrs[k][dk]; });
        else node.setAttribute(k, attrs[k]);
      });
    }
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function renderSummary() {
    var totals = calcTotals(state.plate);
    document.getElementById('total-kcal').textContent = fmtInt(totals.kcal);
    document.getElementById('total-grams').textContent = fmtInt(totals.grams) + ' g';
    document.getElementById('total-p').textContent = fmtDec(totals.protein) + ' g';
    document.getElementById('total-c').textContent = fmtDec(totals.carbs) + ' g';
    document.getElementById('total-f').textContent = fmtDec(totals.fat) + ' g';
    document.getElementById('pct-p').textContent = totals.pctP + '% das kcal';
    document.getElementById('pct-c').textContent = totals.pctC + '% das kcal';
    document.getElementById('pct-f').textContent = totals.pctF + '% das kcal';

    var hasAny = totals.kcal > 0;
    document.getElementById('bar-p').style.width = (hasAny ? totals.pctP : 0) + '%';
    document.getElementById('bar-c').style.width = (hasAny ? totals.pctC : 0) + '%';
    document.getElementById('bar-f').style.width = (hasAny ? totals.pctF : 0) + '%';
    document.getElementById('macro-bar').setAttribute(
      'aria-label',
      'Divisão calórica: ' + totals.pctP + '% proteína, ' + totals.pctC + '% carboidrato, ' + totals.pctF + '% gordura'
    );
  }

  function renderPlate() {
    var list = document.getElementById('plate-list');
    list.textContent = '';
    if (!state.plate.length) {
      list.appendChild(el('li', null));
      list.firstChild.appendChild(el('p', { class: 'empty-plate' }, 'Seu prato está vazio. Adicione alimentos da Tabela TACO abaixo ou toque em um prato pronto.'));
      renderSummary();
      return;
    }

    state.plate.forEach(function (item, idx) {
      var f = byId.get(item.id);
      if (!f) return;
      var m = calcItem(item);

      var li = el('li', { class: 'plate-item', dataset: { foodId: String(f.id) } });
      var top = el('div', { class: 'plate-item-top' });
      var info = el('div');
      info.appendChild(el('p', { class: 'plate-item-title' }, f.label));
      var meta = el('p', { class: 'plate-item-meta' }, 'TACO: ' + f.tacoName + ' · ');
      meta.appendChild(el('a', { href: f.url }, 'ver 100 g'));
      info.appendChild(meta);

      var rmBtn = el('button', {
        type: 'button',
        class: 'btn btn-danger',
        'aria-label': 'Remover ' + f.label,
      }, '×');
      rmBtn.addEventListener('click', function () {
        state.plate.splice(idx, 1);
        renderPlate();
      });
      top.appendChild(info);
      top.appendChild(rmBtn);

      var controls = el('div', { class: 'plate-controls' });
      var slider = el('input', {
        type: 'range',
        class: 'plate-slider',
        min: '0',
        max: '500',
        step: '5',
        value: String(Math.min(500, item.g)),
        'aria-label': 'Gramas de ' + f.label,
      });
      var gramWrap = el('div', { class: 'gram-wrap' });
      var num = el('input', {
        type: 'number',
        class: 'gram-input',
        min: '0',
        max: '2000',
        step: '5',
        inputmode: 'numeric',
        value: String(item.g),
        'aria-label': 'Peso em gramas de ' + f.label,
      });
      gramWrap.appendChild(num);
      gramWrap.appendChild(el('span', null, 'g'));

      var foot = el('div', { class: 'plate-item-foot' });
      var inline = el('span', { class: 'plate-macros-inline' });

      function updateInline() {
        var cur = calcItem(item);
        inline.textContent = '';
        inline.appendChild(el('strong', null, fmtInt(cur.kcal) + ' kcal'));
        inline.appendChild(document.createTextNode(' · P ' + fmtDec(cur.protein) + ' g · C ' + fmtDec(cur.carbs) + ' g · G ' + fmtDec(cur.fat) + ' g'));
      }
      updateInline();

      slider.addEventListener('input', function () {
        item.g = Number(slider.value) || 0;
        num.value = String(item.g);
        updateInline();
        renderSummary();
      });
      num.addEventListener('input', function () {
        var v = Math.max(0, Math.min(2000, Number(num.value) || 0));
        item.g = v;
        slider.value = String(Math.min(500, v));
        updateInline();
        renderSummary();
      });

      controls.appendChild(slider);
      controls.appendChild(gramWrap);
      foot.appendChild(inline);

      if (f.pair && byId.has(f.pair)) {
        var partner = byId.get(f.pair);
        var swapLabel = partner.state === 'cru' ? 'Trocar para cru' : 'Trocar para ' + (partner.state || 'cozido');
        var swapBtn = el('button', { type: 'button', class: 'swap-btn' }, swapLabel);
        swapBtn.addEventListener('click', function () {
          item.id = partner.id;
          renderPlate();
        });
        foot.appendChild(swapBtn);
      }

      li.appendChild(top);
      li.appendChild(controls);
      li.appendChild(foot);
      list.appendChild(li);
    });

    renderSummary();
  }

  function addFood(foodId) {
    var f = byId.get(foodId);
    if (!f) return;
    var existing = state.plate.find(function (item) { return item.id === foodId; });
    if (existing) {
      existing.g = Math.min(2000, existing.g + f.defaultG);
    } else {
      state.plate.push({ id: f.id, g: f.defaultG });
    }
    renderPlate();
  }

  function renderPicker() {
    var list = document.getElementById('picker-list');
    var q = norm(state.query);
    var words = q ? q.split(/\s+/) : [];
    var filtered = STAPLES.filter(function (f) {
      if (state.cat !== 'todos' && f.group !== state.cat) return false;
      if (!words.length) return true;
      var hay = norm(f.label + ' ' + f.tacoName);
      return words.every(function (w) { return hay.includes(w); });
    });

    list.textContent = '';
    if (!filtered.length) {
      var empty = el('li', null);
      empty.appendChild(el('p', { class: 'empty-plate' }, 'Nenhum alimento encontrado com esse nome. Tente outra palavra ou consulte a Tabela TACO completa.'));
      list.appendChild(empty);
      return;
    }

    filtered.forEach(function (f) {
      var li = el('li', { class: 'picker-row' });
      var info = el('div', { class: 'picker-info' });
      info.appendChild(el('p', { class: 'picker-name' }, f.label));
      info.appendChild(el('p', { class: 'picker-sub' }, fmtInt(f.kcal) + ' kcal · P ' + fmtDec(f.protein) + ' g · C ' + fmtDec(f.carbs) + ' g · G ' + fmtDec(f.fat) + ' g (em 100 g)'));
      var btn = el('button', {
        type: 'button',
        class: 'picker-add',
        dataset: { addId: String(f.id) },
      }, '+ ' + f.defaultG + ' g');
      btn.addEventListener('click', function () { addFood(f.id); });
      li.appendChild(info);
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function calcConversion(pair, grams, dir) {
    var basis = pair.basis;
    var rawRate = pair.raw[basis];
    var cookedRate = pair.cooked[basis];
    // Yield factor = cooked weight / raw weight when conserving the primary nutrient (protein for meats, kcal for grains/legumes/tubers)
    var yieldRatio = cookedRate > 0 ? (rawRate / cookedRate) : 1;
    var rawG, cookedG;
    if (dir === 'raw-to-cooked') {
      rawG = grams;
      cookedG = grams * yieldRatio;
    } else {
      cookedG = grams;
      rawG = yieldRatio > 0 ? grams / yieldRatio : grams;
    }
    var rawMacros = {
      kcal: pair.raw.kcal * rawG / 100,
      protein: pair.raw.protein * rawG / 100,
      carbs: pair.raw.carbs * rawG / 100,
      fat: pair.raw.fat * rawG / 100,
    };
    var cookedMacros = {
      kcal: pair.cooked.kcal * cookedG / 100,
      protein: pair.cooked.protein * cookedG / 100,
      carbs: pair.cooked.carbs * cookedG / 100,
      fat: pair.cooked.fat * cookedG / 100,
    };
    return { rawG: rawG, cookedG: cookedG, yieldRatio: yieldRatio, rawMacros: rawMacros, cookedMacros: cookedMacros };
  }

  function renderConverter() {
    var pair = PAIRS.find(function (p) { return p.key === state.convKey; }) || PAIRS[0];
    if (!pair) return;
    var grams = Math.max(10, Math.min(2000, Number(state.convGrams) || 100));
    var conv = calcConversion(pair, grams, state.convDir);

    var out = document.getElementById('conv-output');
    out.textContent = '';

    var rawCard = el('div', { class: 'conv-card' + (state.convDir === 'cooked-to-raw' ? ' highlight' : '') });
    rawCard.appendChild(el('p', { class: 'kicker' }, state.convDir === 'raw-to-cooked' ? 'Você pesou cru' : 'Equivalente cru'));
    rawCard.appendChild(el('p', { class: 'big' }, fmtInt(conv.rawG) + ' g cru'));
    rawCard.appendChild(el('p', null, fmtInt(conv.rawMacros.kcal) + ' kcal · P ' + fmtDec(conv.rawMacros.protein) + ' g · C ' + fmtDec(conv.rawMacros.carbs) + ' g · G ' + fmtDec(conv.rawMacros.fat) + ' g'));
    rawCard.appendChild(el('p', null, 'Em 100 g cru (TACO): ' + fmtInt(pair.raw.kcal) + ' kcal · P ' + fmtDec(pair.raw.protein) + ' g · C ' + fmtDec(pair.raw.carbs) + ' g'));

    var cookedCard = el('div', { class: 'conv-card' + (state.convDir === 'raw-to-cooked' ? ' highlight' : '') });
    cookedCard.appendChild(el('p', { class: 'kicker' }, state.convDir === 'raw-to-cooked' ? 'Rendimento ' + pair.cookedVerb : 'Você pesou ' + pair.cookedVerb));
    cookedCard.appendChild(el('p', { class: 'big' }, fmtInt(conv.cookedG) + ' g ' + pair.cookedVerb));
    cookedCard.appendChild(el('p', null, fmtInt(conv.cookedMacros.kcal) + ' kcal · P ' + fmtDec(conv.cookedMacros.protein) + ' g · C ' + fmtDec(conv.cookedMacros.carbs) + ' g · G ' + fmtDec(conv.cookedMacros.fat) + ' g'));
    cookedCard.appendChild(el('p', null, 'Em 100 g ' + pair.cookedVerb + ' (TACO): ' + fmtInt(pair.cooked.kcal) + ' kcal · P ' + fmtDec(pair.cooked.protein) + ' g · C ' + fmtDec(pair.cooked.carbs) + ' g'));

    out.appendChild(rawCard);
    out.appendChild(cookedCard);

    var factorText = conv.yieldRatio >= 1
      ? 'ganha cerca de ' + fmtInt((conv.yieldRatio - 1) * 100) + '% de peso em água'
      : 'perde cerca de ' + fmtInt((1 - conv.yieldRatio) * 100) + '% de peso em água';
    document.getElementById('conv-explain').textContent =
      pair.title + ' ' + factorText + ' no preparo. ' + pair.note + ' Sempre selecione no app o mesmo estado (cru ou ' + pair.cookedVerb + ') em que você pesou na balança.';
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
    var countEl = document.getElementById('staple-count');
    if (countEl) countEl.textContent = String(STAPLES.length);

    document.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-preset');
        if (PRESETS[key]) {
          state.plate = PRESETS[key].map(function (item) { return { id: item.id, g: item.g }; });
          renderPlate();
        }
      });
    });

    document.getElementById('clear-plate').addEventListener('click', function () {
      state.plate = [];
      renderPlate();
    });

    document.getElementById('copy-plate').addEventListener('click', function () {
      var text = formatWhatsAppSummary();
      copyText(text).then(function () {
        var st = document.getElementById('copy-status');
        st.textContent = 'Resumo copiado!';
        clearTimeout(st._t);
        st._t = setTimeout(function () { st.textContent = ''; }, 3000);
      });
    });

    document.getElementById('food-search').addEventListener('input', function (e) {
      state.query = e.target.value;
      renderPicker();
    });

    document.querySelectorAll('#cat-chips [data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cat = btn.getAttribute('data-cat');
        document.querySelectorAll('#cat-chips [data-cat]').forEach(function (other) {
          other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
        });
        renderPicker();
      });
    });

    var convSelect = document.getElementById('conv-food');
    PAIRS.forEach(function (p) {
      convSelect.appendChild(el('option', { value: p.key }, p.title));
    });
    convSelect.addEventListener('change', function () {
      state.convKey = convSelect.value;
      renderConverter();
    });
    document.getElementById('conv-grams').addEventListener('input', function (e) {
      state.convGrams = Number(e.target.value) || 100;
      renderConverter();
    });

    var dirRaw = document.getElementById('dir-raw-to-cooked');
    var dirCooked = document.getElementById('dir-cooked-to-raw');
    dirRaw.addEventListener('click', function () {
      state.convDir = 'raw-to-cooked';
      dirRaw.setAttribute('aria-pressed', 'true');
      dirCooked.setAttribute('aria-pressed', 'false');
      renderConverter();
    });
    dirCooked.addEventListener('click', function () {
      state.convDir = 'cooked-to-raw';
      dirCooked.setAttribute('aria-pressed', 'true');
      dirRaw.setAttribute('aria-pressed', 'false');
      renderConverter();
    });

    renderPlate();
    renderPicker();
    renderConverter();
  }

  window.KiloPlateTool = {
    calcTotals: calcTotals,
    calcConversion: calcConversion,
    formatWhatsAppSummary: formatWhatsAppSummary,
    getState: function () { return state; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
