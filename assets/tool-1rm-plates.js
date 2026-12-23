// Interactive 1RM + RIR (0-4) table + visual barbell plate loader for /ferramentas/1rm-rir-anilhas/.
// Uses the exact unified Epley + RIR formula from Kilo's @fitness/shared (strength-records.ts):
//   effective reps n = reps + rir
//   n = 1: exact weight; 2 <= n <= 30: weight * (30 + n) / 30.
(function () {
  var LB_TO_KG = 0.45359237;
  var REP_ROWS = [1, 2, 3, 5, 6, 8, 10, 12, 15];
  var RIR_COLS = [0, 1, 2, 3, 4];

  // Visual specs for Brazilian gym plates (color-coded & proportionally scaled).
  var PLATE_SPECS = {
    25:   { fill: '#C83E37', stroke: '#8F2621', text: '#FFFFFF', h: 112, w: 22, label: '25' },
    20:   { fill: '#2B6CB0', stroke: '#1B497A', text: '#FFFFFF', h: 106, w: 21, label: '20' },
    15:   { fill: '#F3D438', stroke: '#B89B12', text: '#20231F', h: 96,  w: 19, label: '15' },
    10:   { fill: '#2F855A', stroke: '#1E5B3C', text: '#FFFFFF', h: 86,  w: 18, label: '10' },
    5:    { fill: '#E8E6DC', stroke: '#8A8C82', text: '#20231F', h: 72,  w: 16, label: '5' },
    2.5:  { fill: '#2E322D', stroke: '#111312', text: '#F5F4E9', h: 60,  w: 15, label: '2,5' },
    2:    { fill: '#2C7A7B', stroke: '#1D5455', text: '#FFFFFF', h: 54,  w: 14, label: '2' },
    1.25: { fill: '#7D827A', stroke: '#4F534D', text: '#FFFFFF', h: 46,  w: 14, label: '1,25' },
  };

  var state = {
    weight: 80,
    unit: 'kg',
    reps: 8,
    rir: 2,
    barKg: 20,
    plates: [25, 20, 15, 10, 5, 2.5, 2, 1.25],
    loadMode: 'working', // 'working' | '90' | '80' | '70' | 'custom'
    selectedCell: null,  // { reps, rir, load }
  };

  var fmt1 = function (n) {
    return n.toLocaleString('pt-BR', { minimumFractionDigits: n % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 });
  };
  var fmtKg = function (n) {
    var rounded = Math.round(n * 100) / 100;
    return rounded.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  };

  /** Exact Kilo @fitness/shared formula for 1 <= n <= 30. */
  function estimate1RM(weight, reps, rir) {
    if (!(weight > 0) || !(reps >= 1)) return 0;
    var n = Math.min(30, Math.max(1, Math.round(reps) + Math.max(0, Math.round(rir))));
    if (n === 1) return weight;
    return (weight * (30 + n)) / 30;
  }

  /** Brzycki secondary reference (valid for 1 <= n <= 19). */
  function estimateBrzycki(weight, reps, rir) {
    if (!(weight > 0) || !(reps >= 1)) return null;
    var n = Math.round(reps) + Math.max(0, Math.round(rir));
    if (n === 1) return weight;
    if (n > 19) return null;
    return weight * (36 / (37 - n));
  }

  /** Inverse Epley for target (reps, rir). */
  function weightFor(e1rm, reps, rir) {
    var n = reps + rir;
    if (n <= 1) return e1rm;
    return (e1rm * 30) / (30 + n);
  }

  /** Greedy symmetric plate solver in kg. */
  function solvePlates(targetKg, barKg, availablePlates) {
    var sorted = availablePlates.slice().sort(function (a, b) { return b - a; });
    if (targetKg <= barKg) {
      return { perSide: [], totalKg: barKg, diffKg: targetKg - barKg, underBar: targetKg < barKg };
    }
    var remainingSide = (targetKg - barKg) / 2;
    var perSide = [];
    // Work in grams (×1000) to avoid floating-point drift on 1.25 / 2.5 kg plates.
    var remG = Math.round(remainingSide * 1000);
    var MAX_PLATES_PER_SIDE = 10;
    for (var i = 0; i < sorted.length; i++) {
      var plateG = Math.round(sorted[i] * 1000);
      while (remG >= plateG - 1 && perSide.length < MAX_PLATES_PER_SIDE) {
        perSide.push(sorted[i]);
        remG -= plateG;
      }
    }
    var loadedSide = perSide.reduce(function (s, p) { return s + p; }, 0);
    var totalKg = Math.round((barKg + loadedSide * 2) * 100) / 100;
    return {
      perSide: perSide,
      totalKg: totalKg,
      diffKg: Math.round((totalKg - targetKg) * 100) / 100,
      underBar: false,
    };
  }

  function svgEl(tag, attrs, text) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { node.setAttribute(k, String(attrs[k])); });
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderBarbellSvg(solution, barKg) {
    var svg = document.getElementById('barbell-svg');
    svg.textContent = '';

    var cy = 80;
    // Bar shaft + sleeves
    svg.appendChild(svgEl('rect', { x: 24, y: cy - 6, width: 672, height: 12, rx: 4, fill: '#858B80' }));
    // Center bar shaft (slightly slimmer)
    svg.appendChild(svgEl('rect', { x: 210, y: cy - 5, width: 300, height: 10, fill: '#5F655D' }));
    // Knurling marks
    [255, 290, 430, 465].forEach(function (kx) {
      svg.appendChild(svgEl('rect', { x: kx, y: cy - 5, width: 4, height: 10, fill: '#F3D438' }));
    });
    // Inner collars
    svg.appendChild(svgEl('rect', { x: 200, y: cy - 15, width: 12, height: 30, rx: 3, fill: '#3A3F3A' }));
    svg.appendChild(svgEl('rect', { x: 508, y: cy - 15, width: 12, height: 30, rx: 3, fill: '#3A3F3A' }));

    // Bar weight pill in center
    svg.appendChild(svgEl('rect', { x: 312, y: cy - 16, width: 96, height: 32, rx: 12, fill: '#20231F', stroke: '#F3D438', 'stroke-width': 2 }));
    svg.appendChild(svgEl('text', {
      x: 360, y: cy + 5, 'text-anchor': 'middle', fill: '#F5F4E9',
      'font-family': 'Archivo, system-ui, sans-serif', 'font-weight': '800', 'font-size': '13',
    }, 'Barra ' + barKg + ' kg'));

    // Draw plates symmetrically from inner collar outward
    var leftCursor = 198;
    var rightCursor = 522;
    solution.perSide.forEach(function (p) {
      var spec = PLATE_SPECS[p] || { fill: '#7D827A', stroke: '#3A3F3A', text: '#FFFFFF', h: 64, w: 16, label: String(p) };
      var y = cy - spec.h / 2;

      // Left plate
      leftCursor -= spec.w;
      svg.appendChild(svgEl('rect', {
        x: leftCursor, y: y, width: spec.w, height: spec.h, rx: 4,
        fill: spec.fill, stroke: spec.stroke, 'stroke-width': 1.5,
      }));
      svg.appendChild(svgEl('text', {
        x: leftCursor + spec.w / 2, y: cy + 4, 'text-anchor': 'middle', fill: spec.text,
        'font-family': 'Archivo, system-ui, sans-serif', 'font-weight': '800', 'font-size': spec.w <= 15 ? '9' : '11',
      }, spec.label));
      leftCursor -= 2;

      // Right plate
      svg.appendChild(svgEl('rect', {
        x: rightCursor, y: y, width: spec.w, height: spec.h, rx: 4,
        fill: spec.fill, stroke: spec.stroke, 'stroke-width': 1.5,
      }));
      svg.appendChild(svgEl('text', {
        x: rightCursor + spec.w / 2, y: cy + 4, 'text-anchor': 'middle', fill: spec.text,
        'font-family': 'Archivo, system-ui, sans-serif', 'font-weight': '800', 'font-size': spec.w <= 15 ? '9' : '11',
      }, spec.label));
      rightCursor += spec.w + 2;
    });

    // End clips when plates exist
    if (solution.perSide.length > 0) {
      svg.appendChild(svgEl('rect', { x: Math.max(26, leftCursor - 8), y: cy - 11, width: 8, height: 22, rx: 2, fill: '#F3D438', stroke: '#20231F', 'stroke-width': 1 }));
      svg.appendChild(svgEl('rect', { x: Math.min(686, rightCursor), y: cy - 11, width: 8, height: 22, rx: 2, fill: '#F3D438', stroke: '#20231F', 'stroke-width': 1 }));
    }

    var ariaText = solution.perSide.length
      ? 'Barra de ' + barKg + ' kg com ' + solution.perSide.join(', ') + ' kg de cada lado, somando ' + fmtKg(solution.totalKg) + ' kg.'
      : 'Barra vazia de ' + barKg + ' kg, sem anilhas.';
    svg.setAttribute('aria-label', ariaText);
  }

  function summarizePlates(perSide) {
    if (!perSide.length) return 'Nenhuma anilha (somente a barra)';
    var counts = [];
    perSide.forEach(function (p) {
      var last = counts[counts.length - 1];
      if (last && last.p === p) last.n += 1;
      else counts.push({ p: p, n: 1 });
    });
    return counts.map(function (c) { return c.n + '×' + fmtKg(c.p) + ' kg'; }).join(' + ');
  }

  function getTargetBarbellLoad(e1rm) {
    var rawLoad;
    if (state.loadMode === 'custom' && state.selectedCell) rawLoad = state.selectedCell.load;
    else if (state.loadMode === '90') rawLoad = e1rm * 0.9;
    else if (state.loadMode === '80') rawLoad = e1rm * 0.8;
    else if (state.loadMode === '70') rawLoad = e1rm * 0.7;
    else rawLoad = state.weight;
    var kg = state.unit === 'lb' ? rawLoad * LB_TO_KG : rawLoad;
    return { display: rawLoad, kg: kg };
  }

  function render() {
    var weight = Math.max(1, Number(state.weight) || 1);
    var reps = Math.min(15, Math.max(1, Math.round(Number(state.reps) || 1)));
    var rir = Math.min(4, Math.max(0, Math.round(Number(state.rir) || 0)));
    var e1rm = estimate1RM(weight, reps, rir);
    var brzycki = estimateBrzycki(weight, reps, rir);

    document.getElementById('weight-unit-label').textContent = state.unit;
    document.getElementById('out-1rm').textContent = fmt1(e1rm);
    document.getElementById('out-1rm-unit').textContent = state.unit;
    document.getElementById('out-eff').textContent = (reps + rir) + ' (' + reps + ' + RIR ' + rir + ')';
    document.getElementById('out-brzycki').textContent = brzycki ? fmt1(brzycki) + ' ' + state.unit : '—';

    // Keep custom cell synced with recalculated 1RM
    if (state.loadMode === 'custom' && state.selectedCell) {
      state.selectedCell.load = weightFor(e1rm, state.selectedCell.reps, state.selectedCell.rir);
    }

    // Barbell plate loader
    var target = getTargetBarbellLoad(e1rm);
    var sol = solvePlates(target.kg, state.barKg, state.plates);
    renderBarbellSvg(sol, state.barKg);

    var sideKg = (sol.totalKg - state.barKg) / 2;
    document.getElementById('plate-total-label').textContent =
      'Total na barra: ' + fmtKg(sol.totalKg) + ' kg' + (state.unit === 'lb' ? ' (alvo ' + fmt1(target.display) + ' lb ≈ ' + fmt1(target.kg) + ' kg)' : '');
    document.getElementById('plate-per-side-label').textContent =
      'Por lado (' + fmtKg(sideKg) + ' kg): ' + summarizePlates(sol.perSide);

    var noteEl = document.getElementById('plate-note');
    if (sol.underBar) {
      noteEl.textContent = 'A carga alvo (' + fmt1(target.kg) + ' kg) é menor que a barra escolhida (' + state.barKg + ' kg). Selecione uma barra mais leve ou use halteres.';
    } else if (!state.plates.length) {
      noteEl.textContent = 'Marque pelo menos uma anilha disponível abaixo para calcular a montagem.';
    } else if (Math.abs(sol.diffKg) >= 0.1) {
      noteEl.textContent = 'Com suas anilhas disponíveis, a montagem mais próxima de ' + fmt1(target.kg) + ' kg é ' + fmtKg(sol.totalKg) + ' kg (diferença de ' + (sol.diffKg > 0 ? '+' : '') + fmtKg(sol.diffKg) + ' kg).';
    } else if (state.loadMode === 'custom' && state.selectedCell) {
      noteEl.textContent = 'Montando a carga da tabela: ' + state.selectedCell.reps + ' reps em RIR ' + state.selectedCell.rir + ' (' + fmt1(state.selectedCell.load) + ' ' + state.unit + ').';
    } else {
      noteEl.textContent = 'Toque em qualquer célula da tabela de RIR abaixo para montar aquela carga direto na barra.';
    }

    // RIR Table
    var tbody = document.getElementById('rir-tbody');
    tbody.textContent = '';
    REP_ROWS.forEach(function (r) {
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      th.setAttribute('scope', 'row');
      th.textContent = r + (r === 1 ? ' rep' : ' reps');
      tr.appendChild(th);

      RIR_COLS.forEach(function (c) {
        var td = document.createElement('td');
        var load = weightFor(e1rm, r, c);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rir-cell';
        if (r === reps && c === rir) btn.classList.add('is-current');
        if (state.loadMode === 'custom' && state.selectedCell && state.selectedCell.reps === r && state.selectedCell.rir === c) {
          btn.classList.add('is-loaded');
        }
        btn.textContent = fmt1(load) + ' ' + state.unit;
        btn.setAttribute('aria-label', 'Montar ' + fmt1(load) + ' ' + state.unit + ' (' + r + ' reps, RIR ' + c + ') na barra');
        btn.dataset.reps = String(r);
        btn.dataset.rir = String(c);
        btn.addEventListener('click', function () {
          state.loadMode = 'custom';
          state.selectedCell = { reps: r, rir: c, load: load };
          syncLoadChips();
          render();
        });
        td.appendChild(btn);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function syncLoadChips() {
    document.querySelectorAll('[data-load]').forEach(function (chip) {
      chip.setAttribute('aria-pressed', chip.getAttribute('data-load') === state.loadMode ? 'true' : 'false');
    });
  }

  function init() {
    var weightInput = document.getElementById('lift-weight');
    var repsInput = document.getElementById('lift-reps');
    var barSelect = document.getElementById('bar-type');

    weightInput.addEventListener('input', function () {
      var v = parseFloat(String(weightInput.value).replace(',', '.'));
      if (v > 0) { state.weight = v; render(); }
    });
    repsInput.addEventListener('input', function () {
      var v = parseInt(repsInput.value, 10);
      if (v >= 1 && v <= 15) { state.reps = v; render(); }
    });
    barSelect.addEventListener('change', function () {
      state.barKg = Number(barSelect.value) || 20;
      render();
    });

    document.getElementById('unit-kg').addEventListener('click', function () {
      if (state.unit === 'kg') return;
      state.unit = 'kg';
      state.weight = Math.round(state.weight * LB_TO_KG * 2) / 2;
      weightInput.value = String(state.weight);
      document.getElementById('unit-kg').setAttribute('aria-pressed', 'true');
      document.getElementById('unit-lb').setAttribute('aria-pressed', 'false');
      render();
    });
    document.getElementById('unit-lb').addEventListener('click', function () {
      if (state.unit === 'lb') return;
      state.unit = 'lb';
      state.weight = Math.round((state.weight / LB_TO_KG) * 2) / 2;
      weightInput.value = String(state.weight);
      document.getElementById('unit-lb').setAttribute('aria-pressed', 'true');
      document.getElementById('unit-kg').setAttribute('aria-pressed', 'false');
      render();
    });

    document.querySelectorAll('#rir-buttons [data-rir]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.rir = Number(btn.getAttribute('data-rir'));
        document.querySelectorAll('#rir-buttons [data-rir]').forEach(function (other) {
          other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
        });
        render();
      });
    });

    document.querySelectorAll('[data-load]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.loadMode = chip.getAttribute('data-load');
        state.selectedCell = null;
        syncLoadChips();
        render();
      });
    });

    document.querySelectorAll('#plate-checks input[type="checkbox"]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        state.plates = Array.prototype.slice.call(document.querySelectorAll('#plate-checks input[type="checkbox"]:checked'))
          .map(function (el) { return Number(el.value); });
        render();
      });
    });

    render();
  }

  window.Kilo1RMTool = {
    estimate1RM: estimate1RM,
    estimateBrzycki: estimateBrzycki,
    weightFor: weightFor,
    solvePlates: solvePlates,
    getState: function () { return state; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
