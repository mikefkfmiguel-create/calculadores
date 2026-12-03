// Lógica das zonas do Ecrã Complexo — partilhada entre a aba integrada
// em index.html e a app dedicada em ecra-complexo.html. Depende de
// utils.js (fmt, fmtInt, escapeXml, showToast, addOption, etc.) e de um
// array global LED_TILES_DATA já preenchido antes de chamar calcLedZones().

  // Ecrã complexo — múltiplas zonas de LED (pitches/modelos diferentes por zona)
  var lzList = document.getElementById("lz-list");
  var lzNextId = 1;
  var lzLastTotals = null;
  // Cor atribuída a cada nome-base de zona fica fixa depois de decidida uma
  // vez (ver lzGroupColorMap) — nunca se reatribui às zonas existentes só
  // porque a ordem das zonas mudou (ex: depois de arrastar uma zona para
  // antes de outra na lista), senão as cores "saltavam" entre zonas sem a
  // zona em si ter mudado.
  var lzColorAssignments = {};
  var lzNextColorIndex = 0;
  var lzPopupFechadoEm = 0;
  var lzPopupEmArrasto = false;

  function lzZoneModelOptionsHtml() {
    return '<option value="custom">Personalizado…</option>';
  }

  function lzPopulateModelSelect(sel) {
    while (sel.options.length > 1) sel.remove(0);
    if (!LED_TILES_DATA.length) return;
    var order = stockFirstIndices(LED_TILES_DATA);
    order.forEach(function (i) {
      var t = LED_TILES_DATA[i];
      addOption(sel, String(i), t.modelo + " — " + t.label, false, i, !t.mercado);
    });
    sel.selectedIndex = 0;
    updateSelectStockColor(sel);
    sel.dataset.mercado = "painel LED";
    lzAttachModelSearch(sel);
  }

  function lzCardWH(card) {
    // TV/Projeção não são feitas de tiles — a largura/altura é a que se
    // escreveu, sem arredondar a um nº de módulos de um catálogo de LED que
    // nem se aplica a este tipo de ecrã.
    if (card.querySelector(".lz-tipo").value !== "led") {
      var w = parseFloat(card.querySelector(".lz-target-w").value);
      var h = parseFloat(card.querySelector(".lz-target-h").value);
      return { w: isNaN(w) ? 0 : w, h: isNaN(h) ? 0 : h };
    }
    var mw = parseFloat(card.querySelector(".lz-mw").value);
    var mh = parseFloat(card.querySelector(".lz-mh").value);
    var activeSeg = card.querySelector(".lz-sizemode-seg .seg-btn.active");
    var mx, my;
    if (activeSeg && activeSeg.dataset.sizemode === "meters") {
      var tw = parseFloat(card.querySelector(".lz-target-w").value);
      var th = parseFloat(card.querySelector(".lz-target-h").value);
      mx = (isNaN(tw) || !(mw > 0)) ? NaN : Math.max(1, Math.ceil((tw * 1000) / mw));
      my = (isNaN(th) || !(mh > 0)) ? NaN : Math.max(1, Math.ceil((th * 1000) / mh));
    } else {
      mx = parseFloat(card.querySelector(".lz-mx").value);
      my = parseFloat(card.querySelector(".lz-my").value);
    }
    return { w: (mx * mw) / 1000, h: (my * mh) / 1000 };
  }

  function lzLeftCard(card) {
    var x = parseFloat(card.querySelector(".lz-posx").value);
    var wh = lzCardWH(card);
    return (isNaN(x) ? 0 : x) - (wh.w || 0) / 2;
  }

  function lzTopCard(card) {
    var y = parseFloat(card.querySelector(".lz-posy").value);
    var wh = lzCardWH(card);
    return (isNaN(y) ? 0 : y) - (wh.h || 0) / 2;
  }

  function lzLeftZona(z) { return z.posX - z.w / 2; }
  function lzTopZona(z) { return z.posY - z.h / 2; }

  /**
   * A BASE DO CONJUNTO ACIMA DO CHÃO, em metros.
   *
   * O alçado desta aba mede as zonas umas às outras e mais nada — não tem
   * chão. Quem monta é que sabe a que altura aquilo fica, e até aqui não
   * tinha onde o dizer: o 3D acabava a pôr a base do conjunto na altura do
   * palco, que é o que lhe sobrava.
   *
   * Devolve `null` (e não 0) quando o campo não existe: este ficheiro
   * também corre no ecra-complexo.html, que não tem a barra. `null` no
   * payload quer dizer "não sei", e do outro lado isso é diferente de
   * "zero" — zero é o ecrã pousado no chão.
   */
  var LZ_BASE_CHAO_KEY = "calculadores-base-chao-v1";

  /**
   * As caixas onde este número aparece. São VÁRIAS e é UMA SÓ: a da aba Ecrã
   * Complexo, a da janela solta, e a da aba Ecrã LED (v4.33). Quem trabalhava
   * só na do LED mandava o ecrã para o 3D com o valor da outra aba -- 1 m por
   * omissão -- sem ter onde o ver nem onde o mudar. A altura ia na mesma; era
   * invisível, que é a pior maneira de um número estar certo.
   */
  function lzCaixasDaBase() {
    return Array.prototype.slice.call(document.querySelectorAll(".lz-campo-base-chao"));
  }

  function lzBaseAcimaDoChao() {
    var caixas = lzCaixasDaBase();
    for (var i = 0; i < caixas.length; i++) {
      var v = parseFloat(caixas[i].value);
      if (!isNaN(v) && v >= 0) return v;
    }
    return null;
  }

  /**
   * AS FOLGAS ENTRE ECRÃS.
   *
   * Pedido a olhar para um conjunto de quatro: *"aqui dava jeito saber o
   * tamanho dos gaps visualmente entre ecrãs"*. O número já existia na soma
   * ("Dimensão do conjunto (com gaps)"), mas para saber quanto media CADA um
   * era preciso ir aos limites X de cada zona na coluna ao lado e fazer a
   * subtração de cabeça — com quatro zonas são três subtrações, em cima de um
   * cliente.
   *
   * Mede-se só entre zonas que se CRUZAM NA VERTICAL: duas zonas em filas
   * diferentes não têm folga entre si, têm outra coisa qualquer, e escrever um
   * número ali era inventar uma medida que ninguém pode confirmar com a fita.
   *
   * Fica aqui, e não dentro do desenho, porque o desenho e o texto que se
   * copia têm de dizer o MESMO número — é a regra da casa, e é o defeito que
   * já custou caro nesta app mais do que uma vez.
   */
  /**
   * O FUNDO ENTRE DUAS ZONAS -- o que este desenho não sabe mostrar.
   *
   * Este diagrama é a folha do conjunto: largura e altura, que é o que vira
   * canvas de píxeis. Não tem terceira dimensão. Mas as zonas que voltam do
   * Preview 3D trazem, cada uma, o sítio onde ficaram NA SALA (`preview3d`:
   * ↔, fundo, altura, rodar) -- e duas zonas que aqui se sobrepõem podem estar
   * a metros uma da outra, uma à frente da outra.
   *
   * Reportado a olhar para as duas apps lado a lado, com nove zonas montadas no
   * 3D e o diagrama a dizer "sobrepõe 0,50 m" três vezes: *"vê o que falta"*.
   * Faltava isto -- e faltava nos dois sentidos: o número do fundo não se via
   * em lado nenhum desta app, e a palavra "sobrepõe" dizia colisão onde não
   * havia nenhuma.
   *
   * Devolve a diferença de fundo em metros, ou 0 quando não há informação do
   * 3D (que é o caso de um projeto que nunca lá foi).
   */
  function lzFundoEntre(a, b) {
    var pa = a && a.preview3d, pb = b && b.preview3d;
    if (!pa && !pb) return 0;
    var za = pa ? (parseFloat(pa.dz) || 0) : 0;
    var zb = pb ? (parseFloat(pb.dz) || 0) : 0;
    return Math.abs(za - zb);
  }
  // Abaixo disto são a mesma parede: 20 cm é menos do que a espessura de um
  // ecrã com estrutura, e chamar-lhe "a fundos diferentes" era desculpar uma
  // colisão a sério.
  var LZ_FUNDO_QUE_SEPARA = 0.2;

  function lzFolgasEntreZonas(zonas) {
    var folgas = [];
    var ordenadas = zonas.slice().sort(function (a, b) { return lzLeftZona(a) - lzLeftZona(b); });
    ordenadas.forEach(function (z, i) {
      var esq = lzLeftZona(z), topo = lzTopZona(z), baixo = topo + z.h;
      var vizinho = null, borda = -Infinity;
      for (var k = 0; k < i; k++) {
        var p = ordenadas[k];
        var pTopo = lzTopZona(p), pBaixo = pTopo + p.h;
        if (Math.min(baixo, pBaixo) - Math.max(topo, pTopo) <= 0) continue;   // filas diferentes
        var pDir = lzLeftZona(p) + p.w;
        // O vizinho é o que está mais à direita de todos os que ficam ATRÁS:
        // com três tiras seguidas, a folga da terceira é para a segunda, não
        // para a primeira.
        if (pDir > borda) { borda = pDir; vizinho = p; }
      }
      if (!vizinho) return;
      var medida = esq - borda;
      // Encostados não têm nada a dizer, e meio milímetro de arredondamento
      // não é uma folga -- escrever "0,00 m" era ruído com ar de medida.
      if (Math.abs(medida) < 0.005) return;
      var cTopo = Math.max(topo, lzTopZona(vizinho)), cBaixo = Math.min(baixo, lzTopZona(vizinho) + vizinho.h);
      folgas.push({
        de: vizinho.name, para: z.name, medida: medida,
        x0: Math.min(borda, esq), x1: Math.max(borda, esq), y: (cTopo + cBaixo) / 2,
        // Quanto é que as duas estão afastadas EM FUNDO na sala. Ver
        // lzFundoEntre(): é o que distingue duas zonas que se chocam de duas
        // que passam uma à frente da outra.
        fundo: lzFundoEntre(vizinho, z)
      });
    });
    return folgas;
  }

  // X/Y são o centro da zona. A zona nova nasce à direita da caixa total
  // existente, mas logo a seguir o conjunto todo é recentrado para o zero
  // continuar a ser o centro visual.
  function lzNextDefaultPos() {
    var maxRight = null;
    document.querySelectorAll("#lz-list .card").forEach(function (card) {
      var wh = lzCardWH(card);
      if (!isNaN(wh.w)) {
        var right = lzLeftCard(card) + wh.w;
        maxRight = maxRight === null ? right : Math.max(maxRight, right);
      }
    });
    return { x: maxRight === null ? 0 : Math.round((maxRight + 1.1) * 100) / 100, y: 0 };
  }

  function lzCardsParaCentro() {
    var cards = Array.from(document.querySelectorAll("#lz-list .card"));
    var visiveis = cards.filter(function (card) {
      var cb = card.querySelector(".lz-visible");
      return !cb || cb.checked;
    });
    return visiveis.length ? visiveis : cards;
  }

  function lzRecentrarZonas() {
    var base = lzCardsParaCentro().filter(function (card) {
      var wh = lzCardWH(card);
      return wh.w > 0;
    });
    if (!base.length) return;
    var minX = null, minY = null, maxX = null, maxY = null;
    base.forEach(function (card) {
      var wh = lzCardWH(card);
      var left = lzLeftCard(card), top = lzTopCard(card);
      minX = minX === null ? left : Math.min(minX, left);
      minY = minY === null ? top : Math.min(minY, top);
      maxX = maxX === null ? left + wh.w : Math.max(maxX, left + wh.w);
      maxY = maxY === null ? top + wh.h : Math.max(maxY, top + wh.h);
    });
    var centroX = (minX + maxX) / 2, centroY = (minY + maxY) / 2;
    if (Math.abs(centroX) < 0.005 && Math.abs(centroY) < 0.005) return;
    document.querySelectorAll("#lz-list .card").forEach(function (card) {
      var xInput = card.querySelector(".lz-posx"), yInput = card.querySelector(".lz-posy");
      var posX = parseFloat(xInput.value), posY = parseFloat(yInput.value);
      if (isNaN(posX)) posX = 0;
      if (isNaN(posY)) posY = 0;
      xInput.value = Math.round((posX - centroX) * 100) / 100;
      yInput.value = Math.round((posY - centroY) * 100) / 100;
    });
  }

  // Rótulo/unidade/valor por omissão de cada modo de indicar a curvatura —
  // partilhado entre o popup de edição (troca ao clicar no seg-btn) e a
  // restauração a partir do localStorage (lzApplyOptsToCard).
  function lzCurveModeMeta(mode) {
    if (mode === "radius") return { label: "Raio desejado", unit: "m", value: "5", step: "0.1" };
    if (mode === "chord") return { label: "Corda desejada (espaço a preencher)", unit: "m", value: "5", step: "0.1" };
    return { label: "Ângulo por tile", unit: "°", value: "5", step: "0.5" };
  }

  // Abre o popup de edição sempre centrado (limpa qualquer posição de um
  // arrasto anterior) — usado em vez de dialog.showModal() diretamente em
  // todos os sítios que abrem este popup.
  function lzOpenZoneDialog(dialog) {
    if (!dialog) return;
    // Nunca duas ao mesmo tempo. Uma `<dialog>` modal tapa a página inteira,
    // por isso duas empilhadas são a app travada -- fecha-se a de cima e
    // aparece a de baixo. Fecha-se aqui com `close()` directo e não com o
    // lzFecharZoneDialog, de propósito: aquele marca "acabou de fechar", que
    // é a trava do botão "+ Ecrã", e isto não é um fecho de quem estava a
    // trabalhar -- é arrumar o que ficou para trás.
    document.querySelectorAll(".lz-details-dialog[open]").forEach(function (outra) {
      if (outra !== dialog) { try { outra.close(); } catch (e) {} }
    });
    dialog.style.position = "";
    dialog.style.left = "";
    dialog.style.top = "";
    dialog.style.margin = "";
    dialog.showModal();
  }

  function lzFecharZoneDialog(dialog) {
    if (!dialog) return;
    lzPopupFechadoEm = Date.now();
    dialog.close();
  }

  function lzTemPopupAberto() {
    return !!document.querySelector(".lz-details-dialog[open]");
  }

  // Arrastar o popup de edição pelo cabeçalho (lz-dialog-head) — pedido
  // direto: sem isto o popup, sempre centrado, tapa o diagrama por baixo e
  // não há como ver os dois ao mesmo tempo. Só o cabeçalho arrasta (não o
  // botão de fechar); a posição fica só para esta sessão de abertura —
  // lzOpenZoneDialog recentra sempre que o popup volta a abrir.
  (function () {
    var drag = null;
    document.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button !== 0) return;
      var head = e.target.closest(".lz-dialog-head");
      if (!head || e.target.closest(".lz-dialog-close")) return;
      var dialog = head.closest(".lz-details-dialog");
      if (!dialog || !dialog.open) return;
      var rect = dialog.getBoundingClientRect();
      drag = { dialog: dialog, head: head, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startLeft: rect.left, startTop: rect.top };
      lzPopupEmArrasto = true;
      dialog.classList.add("lz-popup-dragging");
      document.body.classList.add("lz-popup-dragging");
      dialog.style.margin = "0";
      dialog.style.left = rect.left + "px";
      dialog.style.top = rect.top + "px";
      if (head.setPointerCapture) {
        try { head.setPointerCapture(e.pointerId); } catch (err) {}
      }
      e.preventDefault();
      e.stopPropagation();
    });
    document.addEventListener("pointermove", function (e) {
      if (!drag) return;
      if (e.pointerId != null && e.pointerId !== drag.pointerId) return;
      var rect = drag.dialog.getBoundingClientRect();
      var margin = 24;
      var maxLeft = window.innerWidth - margin, maxTop = window.innerHeight - margin;
      var newLeft = Math.min(Math.max(drag.startLeft + (e.clientX - drag.startX), margin - rect.width), maxLeft);
      var newTop = Math.min(Math.max(drag.startTop + (e.clientY - drag.startY), 0), maxTop - margin);
      drag.dialog.style.left = newLeft + "px";
      drag.dialog.style.top = newTop + "px";
      e.preventDefault();
      e.stopPropagation();
    });
    function endDrag(e) {
      if (e && drag && e.pointerId != null && e.pointerId !== drag.pointerId) return;
      if (drag && drag.head && drag.head.releasePointerCapture) {
        try { drag.head.releasePointerCapture(drag.pointerId); } catch (err) {}
      }
      if (drag && drag.dialog) drag.dialog.classList.remove("lz-popup-dragging");
      document.body.classList.remove("lz-popup-dragging");
      drag = null;
      lzPopupEmArrasto = false;
    }
    document.addEventListener("pointerup", endDrag);
    document.addEventListener("pointercancel", endDrag);
    window.addEventListener("blur", endDrag);
  })();

  // Aplica modelo/tamanho (mas nunca posição — cada zona mantém a sua) a um
  // card já existente. Usada tanto para preencher um card acabado de criar
  // como para "Atualizar réplicas" nos já existentes.
  function lzApplyOptsToCard(card, opts) {
    if (opts && opts.modelValue != null) {
      var modelSel = card.querySelector(".lz-model");
      var hasOption = Array.prototype.some.call(modelSel.options, function (o) { return o.value === opts.modelValue; });
      modelSel.value = hasOption ? opts.modelValue : "custom";
      updateSelectStockColor(modelSel);
    }
    lzApplyModel(card);
    lzApplyTipoVisibility(card);
    if (!opts) return;
    // Por omissão "led" (var declarado no <select> do template) — projetos
    // antigos sem este campo no localStorage não mudam de comportamento.
    if (opts.tipo != null) card.querySelector(".lz-tipo").value = opts.tipo;
    if (opts.visible != null) card.querySelector(".lz-visible").checked = opts.visible;
    if (opts.mw != null) card.querySelector(".lz-mw").value = opts.mw;
    if (opts.mh != null) card.querySelector(".lz-mh").value = opts.mh;
    if (opts.rx != null) card.querySelector(".lz-rx").value = opts.rx;
    if (opts.ry != null) card.querySelector(".lz-ry").value = opts.ry;
    if (opts.weight != null) card.querySelector(".lz-weight").value = opts.weight;
    if (opts.amp != null) card.querySelector(".lz-amp").value = opts.amp;
    if (opts.ampMax != null) card.querySelector(".lz-ampmax").value = opts.ampMax;
    // Resolução nativa das zonas de delay (TV/projeção). Ao contrário do
    // rx/ry do LED -- que são píxeis POR TILE e têm valor por omissão --
    // estes ficam em branco quando não se sabem, e em branco quer mesmo
    // dizer "não conhecida" (ver CLAUDE.md: não inventar dados técnicos).
    if (opts.delayRx != null) card.querySelector(".lz-delay-rx").value = opts.delayRx;
    if (opts.delayRy != null) card.querySelector(".lz-delay-ry").value = opts.delayRy;
    // TV/Projeção não têm o seletor de "tiles vs metros" (está escondido,
    // ver lzApplyTipoVisibility) — para esses tipos o tamanho É sempre a
    // largura/altura em metros, se não isto ficava a restaurar o "nº de
    // tiles" por omissão (4x3) em vez do que a pessoa escreveu, sempre que a
    // gravação antiga trazia "sizeMode: tiles" de antes de mudar o tipo.
    var tipoRestaurado = opts.tipo != null ? opts.tipo : card.querySelector(".lz-tipo").value;
    var isMeters = tipoRestaurado !== "led" || opts.sizeMode === "meters";
    card.querySelectorAll(".lz-sizemode-seg .seg-btn").forEach(function (b) { b.classList.toggle("active", (b.dataset.sizemode === "meters") === isMeters); });
    card.querySelector(".lz-tiles-inputs").style.display = isMeters ? "none" : "grid";
    card.querySelector(".lz-meters-inputs").style.display = isMeters ? "grid" : "none";
    card.querySelector(".lz-mx").readOnly = isMeters;
    card.querySelector(".lz-my").readOnly = isMeters;
    if (isMeters) {
      if (opts.targetW != null) card.querySelector(".lz-target-w").value = opts.targetW;
      if (opts.targetH != null) card.querySelector(".lz-target-h").value = opts.targetH;
    } else {
      if (opts.mx != null) card.querySelector(".lz-mx").value = opts.mx;
      if (opts.my != null) card.querySelector(".lz-my").value = opts.my;
    }
    if (opts.curveEnabled != null) {
      card.querySelector(".lz-curve-enabled").checked = opts.curveEnabled;
      card.querySelector(".lz-curve-fields").style.display = opts.curveEnabled ? "block" : "none";
    }
    if (opts.curveMode != null) {
      card.querySelectorAll(".lz-curve-mode-seg .seg-btn").forEach(function (b) { b.classList.toggle("active", b.dataset.curvemode === opts.curveMode); });
      var curveMeta = lzCurveModeMeta(opts.curveMode);
      card.querySelector(".lz-curve-value-label").textContent = curveMeta.label;
      card.querySelector(".lz-curve-value-unit").textContent = curveMeta.unit;
    }
    if (opts.curveValue != null) card.querySelector(".lz-curve-value").value = opts.curveValue;
    if (opts.curveDir != null) card.querySelector(".lz-curve-dir").value = opts.curveDir;
    lzApplyTipoVisibility(card);
  }

  // TV e Projeção não são tiles de LED — não têm catálogo, não têm
  // "personalizado" (mm/px/peso/amp) e não se contam por tile nem se
  // curvam. Escondem-se os campos que só fazem sentido para LED, e o
  // tamanho da zona passa a vir direto da largura/altura em metros, sem
  // arredondar a um nº de tiles (ver lzCardWH e calcLedZones).
  function lzApplyTipoVisibility(card) {
    var tipo = card.querySelector(".lz-tipo").value;
    var isLed = tipo === "led";
    // O curva-fields tem lógica própria (liga/desliga com a checkbox "Zona
    // curva") — aqui só se decide se aparece a hipótese de todo, não o
    // estado dela; por isso fica de fora do reset genérico de baixo.
    card.querySelectorAll(".lz-led-only:not(.lz-curve-fields)").forEach(function (el) {
      el.style.display = isLed ? "" : "none";
    });
    // A diagonal em polegadas só faz sentido para uma TV a sério — uma
    // projeção não se vende em polegadas, é a imagem que um projetor lança
    // num ecrã, do tamanho que a distância/lente derem.
    card.querySelectorAll(".lz-tv-only").forEach(function (el) {
      el.style.display = (tipo === "tv") ? "" : "none";
    });
    // A resolução nativa é dos dois tipos de delay: uma TV tem-na do
    // catálogo, uma projeção tem a do projetor. Num ecrã LED a resolução
    // é conta do pitch × nº de tiles, e por isso lá não se escreve à mão.
    card.querySelectorAll(".lz-delay-only").forEach(function (el) {
      el.style.display = isLed ? "none" : "";
    });
    if (isLed) {
      lzApplyModel(card);
      var activeSeg = card.querySelector(".lz-sizemode-seg .seg-btn.active");
      var isMeters = activeSeg && activeSeg.dataset.sizemode === "meters";
      card.querySelector(".lz-tiles-inputs").style.display = isMeters ? "none" : "grid";
      card.querySelector(".lz-meters-inputs").style.display = isMeters ? "grid" : "none";
      var curveEnabled = card.querySelector(".lz-curve-enabled").checked;
      card.querySelector(".lz-curve-fields").style.display = curveEnabled ? "block" : "none";
    } else {
      card.querySelectorAll(".lz-custom-fields").forEach(function (el) { el.style.display = "none"; });
      card.querySelector(".lz-tiles-inputs").style.display = "none";
      card.querySelector(".lz-meters-inputs").style.display = "grid";
      card.querySelector(".lz-curve-fields").style.display = "none";
    }
  }

  function lzOptsFromCard(card) {
    var activeSeg = card.querySelector(".lz-sizemode-seg .seg-btn.active");
    var curveModeSeg = card.querySelector(".lz-curve-mode-seg .seg-btn.active");
    return {
      visible: card.querySelector(".lz-visible").checked,
      modelValue: card.querySelector(".lz-model").value,
      tipo: card.querySelector(".lz-tipo").value,
      posMode: "center",
      sizeMode: activeSeg ? activeSeg.dataset.sizemode : "tiles",
      mx: card.querySelector(".lz-mx").value,
      my: card.querySelector(".lz-my").value,
      targetW: card.querySelector(".lz-target-w").value,
      targetH: card.querySelector(".lz-target-h").value,
      mw: card.querySelector(".lz-mw").value,
      mh: card.querySelector(".lz-mh").value,
      rx: card.querySelector(".lz-rx").value,
      ry: card.querySelector(".lz-ry").value,
      weight: card.querySelector(".lz-weight").value,
      amp: card.querySelector(".lz-amp").value,
      ampMax: card.querySelector(".lz-ampmax").value,
      delayRx: card.querySelector(".lz-delay-rx").value,
      delayRy: card.querySelector(".lz-delay-ry").value,
      curveEnabled: card.querySelector(".lz-curve-enabled").checked,
      curveMode: curveModeSeg ? curveModeSeg.dataset.curvemode : "angle",
      curveValue: card.querySelector(".lz-curve-value").value,
      curveDir: card.querySelector(".lz-curve-dir").value
    };
  }

  // A identidade de uma zona, que tem de sobreviver a tudo: renomear, trocar
  // de modelo, gravar e reabrir, ir ao Preview e voltar. Antes disto o
  // "zoneId" era uma sequência (z1, z2...) refeita a cada arranque, e os
  // ajustes de posição no 3D guardavam-se pelo NOME -- renomear uma zona ou
  // trocar o modelo da TV (que muda o nome-base) deitava fora a arrumação
  // toda. Pedido direto: "tem de existir nele para depois eu arrumar as peças
  // todas que vieram da calculadora".
  function lzNovoZid() {
    return "z" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  // `startOpen` abre o editor da zona acabada de criar. É o que se quer no
  // "+ Ecrã" à mão, e é o que NUNCA se quer a repor um projeto.
  //
  // Era ao contrário: quem não dissesse nada levava com o editor aberto. Dos
  // onze sítios que chamam isto, nove diziam `false` de propósito e dois
  // esqueceram-se -- os dois que repõem um projeto. Um ficheiro com sete zonas
  // abria sete caixas modais empilhadas, e a app ficava travada: fechava-se
  // uma e aparecia a seguinte. Reportado assim: *"está a dar erro ao abrir,
  // fica travada a app"*.
  //
  // Por isso o silêncio passou a ser o que não faz nada. Um argumento
  // esquecido volta a acontecer; o que não pode é custar a app.
  function lzAddZone(name, opts, startOpen) {
    lzNextId++;
    var id = (opts && opts.zid) || lzNovoZid();
    var defaultPos = lzNextDefaultPos();
    var card = document.createElement("div");
    card.className = "card";
    card.dataset.zoneId = id;
    card.innerHTML =
      '<div style="display:flex; justify-content:flex-start; align-items:flex-end; gap:10px; margin-bottom:14px; flex-wrap:wrap;">' +
        '<div class="field" style="width:32px; margin-bottom:0;">' +
          '<label style="text-align:center;">Sel.</label>' +
          '<div style="display:flex; align-items:center; justify-content:center; height:35px;">' +
            '<input type="checkbox" class="lz-select" title="Selecionar esta zona para mover em bloco">' +
          '</div>' +
        '</div>' +
        '<div class="field" style="width:34px; margin-bottom:0;">' +
          '<label style="text-align:center;">Vis.</label>' +
          '<div style="display:flex; align-items:center; justify-content:center; height:35px;">' +
            '<input type="checkbox" class="lz-visible" checked title="Incluir esta zona no desenho, nas contas do conjunto e nos PNG exportados — desmarca para a esconder sem apagar">' +
          '</div>' +
        '</div>' +
        '<div class="field" style="width:34px; margin-bottom:0;">' +
          '<label style="text-align:center;">Ref.</label>' +
          '<div style="display:flex; align-items:center; justify-content:center; height:35px;">' +
            '<input type="checkbox" class="lz-ref" title="Usar o pitch desta zona como referência do canvas combinado (posições/tamanhos das outras zonas convertidos para este pitch). Sem nenhuma marcada, usa-se a zona mais alta (m) — que pode mudar sozinha ao adicionar/remover zonas.">' +
          '</div>' +
        '</div>' +
        '<div class="field" style="width:44px; margin-bottom:0;">' +
          '<label style="text-align:center;">Cor</label>' +
          '<div style="display:flex; flex-direction:column; align-items:center; gap:2px; height:35px; justify-content:center;">' +
            '<input type="color" class="lz-color-input" title="Cor desta zona — por omissão as zonas com o mesmo nome-base (ex: &quot;Lateral&quot;, &quot;Lateral 2&quot;) partilham cor automática; escolhe aqui para dar uma cor própria só a esta." style="width:26px; height:22px; padding:0; border:none; background:none; cursor:pointer;">' +
            '<button type="button" class="lz-color-reset" title="Repor cor automática (por grupo)" style="font-size:9.5px; line-height:1; padding:0; border:none; background:none; color:var(--ink-faint); cursor:pointer; text-decoration:underline; visibility:hidden;">auto</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="lz-readout-row">' +
        '<div>' +
          '<strong class="lz-name-display"></strong>' +
          '<div class="hint lz-readout">—</div>' +
        '</div>' +
        '<button type="button" class="copy lz-edit-btn" title="Abre o nome, posição, cópias, modelo, tamanho e curvatura desta zona num popup próprio">✎ Editar</button>' +
      '</div>' +
      '<div class="hint lz-curve-readout">Curvatura: desligada</div>' +
      '<dialog class="lz-details-dialog">' +
      '<div class="lz-dialog-body">' +
        '<div class="lz-dialog-head" title="Arrasta para mover o popup e ver o que está por baixo">' +
          '<span class="lz-drag-handle" aria-hidden="true"></span>' +
          '<strong class="lz-dialog-title">Editar zona</strong>' +
          '<button type="button" class="lz-dialog-close" aria-label="Fechar" title="Fechar">✕</button>' +
        '</div>' +
        '<div class="field">' +
          '<label>Nome da zona</label>' +
          // O nome vai escapado porque quase todos os modelos de TV têm
          // aspas no nome (a diagonal em polegadas: 'Monitor 13" JOHNWILL').
          // Sem isto a aspa fechava o atributo e a zona ficava a chamar-se
          // "Monitor 13" -- reportado a ver o relatório com as TVs lá.
          '<div class="inputgroup"><input type="text" class="lz-name" value="' + escapeXml(name || ("Zona " + (lzNextId - 1))) + '"></div>' +
        '</div>' +
        '<div class="row2 lz-position-inputs">' +
          '<div class="field"><label>Centro X (horizontal)</label><div class="inputgroup"><input class="lz-posx" type="number" inputmode="decimal" value="0" step="0.01"><span class="unit">m</span></div></div>' +
          '<div class="field"><label>Centro Y (vertical)</label><div class="inputgroup"><input class="lz-posy" type="number" inputmode="decimal" value="0" step="0.01"><span class="unit">m</span></div></div>' +
        '</div>' +
        '<div class="field lz-led-only">' +
          '<label>Modelo de tile</label>' +
          '<select class="lz-model plain">' + lzZoneModelOptionsHtml() + '</select>' +
        '</div>' +
        '<div class="field">' +
          '<label>Tipo de ecrã</label>' +
          '<select class="lz-tipo plain">' +
            '<option value="led" selected>LED</option>' +
            '<option value="tv">TV (delay)</option>' +
            '<option value="projecao">Projeção (delay)</option>' +
          '</select>' +
        '</div>' +
        '<div class="field lz-led-only">' +
          '<label>Como queres indicar o tamanho desta zona?</label>' +
          '<div class="seg lz-sizemode-seg">' +
            '<button type="button" class="seg-btn active" data-sizemode="tiles">Nº de tiles</button>' +
            '<button type="button" class="seg-btn" data-sizemode="meters">Medida da zona (m)</button>' +
          '</div>' +
        '</div>' +
        '<div class="row2 lz-tiles-inputs">' +
          '<div class="field"><label>Tiles na horizontal</label><div class="inputgroup"><input class="lz-mx" type="number" value="4" min="1" step="1"></div></div>' +
          '<div class="field"><label>Tiles na vertical</label><div class="inputgroup"><input class="lz-my" type="number" value="3" min="1" step="1"></div></div>' +
        '</div>' +
        '<div class="field lz-tv-only" style="display:none;">' +
          '<label>Diagonal (uma TV vende-se assim, não por largura × altura)</label>' +
          '<div class="inputgroup"><input class="lz-tv-polegadas" type="number" inputmode="decimal" min="1" step="1" placeholder="ex: 55"><span class="unit">"</span></div>' +
        '</div>' +
        '<p class="hint lz-tv-only" style="display:none; margin-top:-6px;">Escreve a diagonal e a largura/altura abaixo calculam-se sozinhas (ecrã 16:9 — o formato de qualquer TV à venda hoje). Só mexas na largura/altura se for mesmo um caso fora do 16:9.</p>' +
        '<div class="row2 lz-delay-only" style="display:none;">' +
          '<div class="field"><label>Píxeis (horizontal)</label><div class="inputgroup"><input class="lz-delay-rx" type="number" inputmode="numeric" min="1" step="1" placeholder="1920"><span class="unit">px</span></div></div>' +
          '<div class="field"><label>Píxeis (vertical)</label><div class="inputgroup"><input class="lz-delay-ry" type="number" inputmode="numeric" min="1" step="1" placeholder="1080"><span class="unit">px</span></div></div>' +
        '</div>' +
        '<p class="hint lz-delay-only" style="display:none; margin-top:-6px;">Resolução nativa desta saída. Uma TV vinda da aba TVs traz a do catálogo, quando lá está. Em branco fica "não conhecida" — nunca se inventa.</p>' +
        '<div class="row2 lz-meters-inputs" style="display:none;">' +
          '<div class="field"><label>Largura desejada</label><div class="inputgroup"><input class="lz-target-w" type="number" inputmode="decimal" value="2.0" min="0.1" step="0.1"><span class="unit">m</span></div></div>' +
          '<div class="field"><label>Altura desejada</label><div class="inputgroup"><input class="lz-target-h" type="number" inputmode="decimal" value="1.5" min="0.1" step="0.1"><span class="unit">m</span></div></div>' +
        '</div>' +
        '<div class="row2 lz-custom-fields" style="display:none;">' +
          '<div class="field"><label>Largura módulo</label><div class="inputgroup"><input class="lz-mw" type="number" value="500" min="1" step="1"><span class="unit">mm</span></div></div>' +
          '<div class="field"><label>Altura módulo</label><div class="inputgroup"><input class="lz-mh" type="number" value="500" min="1" step="1"><span class="unit">mm</span></div></div>' +
        '</div>' +
        '<div class="row2 lz-custom-fields" style="display:none;">' +
          '<div class="field"><label>Píxeis (horizontal)</label><div class="inputgroup"><input class="lz-rx" type="number" value="128" min="1" step="1"><span class="unit">px</span></div></div>' +
          '<div class="field"><label>Píxeis (vertical)</label><div class="inputgroup"><input class="lz-ry" type="number" value="128" min="1" step="1"><span class="unit">px</span></div></div>' +
        '</div>' +
        '<div class="row2 lz-custom-fields" style="display:none;">' +
          '<div class="field"><label>Peso por tile</label><div class="inputgroup"><input class="lz-weight" type="number" inputmode="decimal" value="6.0" min="0" step="0.1"><span class="unit">kg</span></div></div>' +
          '<div class="field"><label>Amp máx. por tile</label><div class="inputgroup"><input class="lz-amp" type="number" inputmode="decimal" value="0.52" min="0" step="0.01"><span class="unit">A</span></div></div>' +
        '</div>' +
        '<div class="field lz-led-only">' +
          '<label>Corrente máx. de saída (A)</label>' +
          '<div class="inputgroup"><input class="lz-ampmax" type="number" inputmode="decimal" placeholder="ex.: 10" min="0" step="0.1"><span class="unit">A</span></div>' +
          '<div class="hint">Opcional. O máximo que o conector de passagem de cada cabinet aguenta (ficha do fabricante, 10 a 32 A): serve para contar quantos ligar em série por entrada. Vazio = sem este cálculo.</div>' +
        '</div>' +
        '<div class="field lz-led-only">' +
          '<label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-weight:400;">' +
            '<input type="checkbox" class="lz-curve-enabled" style="width:auto;">' +
            'Zona curva' +
          '</label>' +
        '</div>' +
        '<div class="lz-curve-fields lz-led-only" style="display:none;">' +
          '<div class="field">' +
            '<label>Como queres indicar a curvatura?</label>' +
            '<div class="seg lz-curve-mode-seg">' +
              '<button type="button" class="seg-btn active" data-curvemode="angle">Ângulo por tile</button>' +
              '<button type="button" class="seg-btn" data-curvemode="radius">Raio desejado</button>' +
              '<button type="button" class="seg-btn" data-curvemode="chord">Corda desejada</button>' +
            '</div>' +
          '</div>' +
          '<div class="row2">' +
            '<div class="field">' +
              '<label class="lz-curve-value-label">Ângulo por tile</label>' +
              '<div class="inputgroup"><input class="lz-curve-value" type="number" inputmode="decimal" value="5" min="0" step="0.5"><span class="unit lz-curve-value-unit">°</span></div>' +
            '</div>' +
            '<div class="field">' +
              '<label>Direção</label>' +
              '<select class="lz-curve-dir plain">' +
                '<option value="concave" selected>Côncavo (para o público)</option>' +
                '<option value="convex">Convexo (para fora)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="field">' +
            '<label>Vista de cima (referência — não afeta o desenho do conjunto nem as contas)</label>' +
            '<svg class="lz-curve-preview" viewBox="0 0 100 40" preserveAspectRatio="xMidYMid meet" style="display:block; width:100%; max-height:140px; background:var(--paper); border:1px solid var(--line-soft); border-radius:8px;"></svg>' +
          '</div>' +
        '</div>' +
        '<div class="divider">Réplicas</div>' +
        '<div class="row2">' +
          '<div class="field"><label>Cópias</label><div class="inputgroup"><input type="number" class="lz-dup-count" value="1" min="1" step="1"></div></div>' +
          '<div class="field"><label>Gap p/ cópia</label><div class="inputgroup"><input type="number" class="lz-dup-gap" value="0.05" min="0" step="0.01"></div></div>' +
        '</div>' +
        '<div class="field">' +
          '<label>Direção cópias</label>' +
          '<select class="lz-dup-dir plain">' +
            '<option value="h" selected>→ horizontal</option>' +
            '<option value="v">↓ vertical</option>' +
          '</select>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">' +
          '<button type="button" class="copy lz-duplicate" title="Cria o nº de zonas indicado em Cópias, iguais a esta, em fila com o gap e direção indicados">Aplicar réplicas</button>' +
          '<button type="button" class="copy lz-update-replicas" title="Aplica o modelo/tamanho desta zona às outras zonas com o mesmo nome-base (ex: &quot;Lateral 2&quot;, &quot;Lateral 3&quot;), sem criar novas nem mexer nas posições delas">Atualizar réplicas</button>' +
        '</div>' +
        '<div class="lz-dialog-danger">' +
          '<button type="button" class="copy lz-remove">Remover esta zona</button>' +
        '</div>' +
      '</div>' +
      '</dialog>';
    lzList.appendChild(card);
    lzPopulateModelSelect(card.querySelector(".lz-model"));
    lzApplyOptsToCard(card, opts);
    var posX = (opts && opts.posX != null) ? parseFloat(opts.posX) : defaultPos.x;
    var posY = (opts && opts.posY != null) ? parseFloat(opts.posY) : defaultPos.y;
    if (isNaN(posX)) posX = 0;
    if (isNaN(posY)) posY = 0;
    if (opts && opts.posX != null && opts.posMode !== "center") {
      var whInicial = lzCardWH(card);
      posX += (whInicial.w || 0) / 2;
      posY += (whInicial.h || 0) / 2;
    }
    card.querySelector(".lz-posx").value = Math.round(posX * 100) / 100;
    card.querySelector(".lz-posy").value = Math.round(posY * 100) / 100;
    // "ref" fica de fora de lzOptsFromCard/lzApplyOptsToCard de propósito —
    // só se aplica ao restaurar do localStorage, nunca a duplicar ("Aplicar
    // réplicas") ou a "Atualizar réplicas" (essas usam essas duas funções),
    // senão duplicar a zona de referência criava várias a competir.
    if (opts && opts.ref) card.querySelector(".lz-ref").checked = true;
    if (opts && opts.colorOverride) card.dataset.colorOverride = opts.colorOverride;
    // De que aba veio esta zona (TVs, Ecrã LED). Sem isto, uma ida e volta ao
    // Preview devolvia cartões sem marca, e a sincronização seguinte dessa aba
    // -- que começa por remover "os seus" cartões -- não encontrava nenhum e
    // ACRESCENTAVA outra fila: 4 TVs viravam 8. Bug real, apanhado a testar o
    // depósito.
    if (opts && opts.origem === "tv") card.dataset.origemTv = "1";
    if (opts && opts.origem === "led") card.dataset.origemLed = "1";
    // Posição/rotação em 3D vinda do Preview — guardada tal e qual, para
    // voltar de lá intacta. Fica no dataset (como a cor própria) e não em
    // lzOptsFromCard de propósito: duplicar uma zona não deve criar duas
    // zonas montadas exatamente no mesmo sítio da sala.
    if (opts && opts.preview3d) {
      try { card.dataset.preview3d = JSON.stringify(opts.preview3d); } catch (e) {}
    }
    calcLedZones();
    if (startOpen) lzOpenZoneDialog(card.querySelector(".lz-details-dialog"));
    return card;
  }

  // Sincroniza as zonas de TV com a calculadora "TVs" -- pedido direto: "o
  // 3D tem de ir buscar tudo do projeto e não apenas o ecrã complexo" (TVs
  // confirmado no âmbito). A app já sabe desenhar uma zona tipo "TV
  // (delay)" (o "+ Ecrã" já deixa escolher esse tipo à mão); isto só cria
  // essas zonas em lote a partir do catálogo/quantidade da aba TVs, numa
  // fila lado a lado, em vez de à mão uma a uma.
  //
  // Chamada de novo sempre que a aba TVs recalcula (diagonal/formato/
  // quantidade mudam, ou o interruptor "Adicionar ao projeto" é ligado ou
  // desligado) -- por isso começa sempre por tirar as zonas da sincronização
  // ANTERIOR (marcadas no dataset), senão mudar de 2 para 4 unidades ia
  // empilhando as antigas em vez de as substituir.
  // Um arranque a frio NÃO é uma decisão de desligar.
  //
  // Os interruptores "Adicionar ao projeto" (TVs, Ecrã LED) não se guardam
  // -- nem os campos dessas abas --, por isso ao abrir a app chegam aqui
  // desligados, e chegam DEPOIS de lzRestoreFromStorage() já ter reposto as
  // zonas. Sem esta guarda esse primeiro calcTV()/calcLed() apagava as
  // zonas acabadas de restaurar: marcava-se "Adicionar ao projeto",
  // fechava-se a app, e no dia seguinte as TVs já lá não estavam. Bug que
  // já cá estava e que deitava a funcionalidade toda fora -- apanhado a
  // testar a resolução das TVs, a recarregar a página.
  //
  // Só uma acção do utilizador nessas abas autoriza mexer nas zonas -- e o
  // próprio interruptor é uma dessas acções (o "armar" ouve a aba toda, em
  // captura, ver index.html). Por isso a regra não precisa de exceção
  // nenhuma para o "ativo": enquanto ninguém lá tocar, a sincronização não
  // toca em nada. Isto também evita o caminho ao contrário -- um calcLed()
  // disparado de outro sítio (mudar de unidades, de standard) refazer a
  // zona do ecrã a partir dos valores por omissão da aba.
  var lzSyncArmado = { tv: false, led: false };
  window.lzArmarSync = function (qual) {
    if (qual in lzSyncArmado) lzSyncArmado[qual] = true;
  };

  /**
   * MARCADO MAS AUSENTE: repor o que o interruptor promete.
   *
   * A guarda acima existe por uma boa razão -- sem ela, o primeiro calcTV() de
   * cada arranque apagava as zonas acabadas de restaurar. Mas tem um preço: o
   * "Adicionar ao projeto" e as zonas passam a ser duas verdades guardadas em
   * sítios diferentes, e qualquer caminho que apague umas sem desmarcar o
   * outro deixa a app a prometer uma coisa e a desenhar outra. Reportado:
   * *"as TVs do projeto tive de desmarcar e marcar o adicionar para que
   * aparecessem no 3D"* -- ou seja, a caixa dizia que sim e o 3D não tinha
   * nada, e a única saída era mexer na caixa para armar a sincronização.
   *
   * Corre uma vez, no fim do arranque, quando as zonas e os campos de cada aba
   * já estão repostos. Só CRIA o que está marcado e não existe -- nunca apaga
   * nada, e por isso não pode repetir o bug que a guarda foi lá pôr.
   */
  function lzReconciliarMarcados(calculadoras) {
    [{ chave: "tv", caixa: "tv-addproject", marca: "origem-tv" },
     { chave: "led", caixa: "l-addproject", marca: "origem-led" }].forEach(function (f) {
      var cb = document.getElementById(f.caixa);
      if (!cb || !cb.checked) return;
      if (lzList.querySelector('.card[data-' + f.marca + '="1"]')) return;
      var calc = calculadoras && calculadoras[f.chave];
      if (typeof calc !== "function") return;
      lzSyncArmado[f.chave] = true;
      calc();
    });
  }
  window.lzReconciliarMarcados = lzReconciliarMarcados;

  function lzSincronizarTVs(spec) {
    if (!lzSyncArmado.tv) return;
    // Os ids da fila anterior, pela ordem em que estavam. Recriar a fila do
    // zero dava a cada TV um id novo -- e para quem está do outro lado (o 3D)
    // isso são peças NOVAS de cada vez que se mexe na quantidade: a arrumação
    // perde-se e, com o depósito, tudo volta a ficar por montar. A 3ª TV de
    // antes continua a ser a 3ª TV de agora.
    var idsAnteriores = [];
    lzList.querySelectorAll('.card[data-origem-tv="1"]').forEach(function (card) {
      idsAnteriores.push(card.dataset.zoneId);
      card.remove();
    });
    if (spec && spec.ativo && spec.qty > 0 && spec.w > 0 && spec.h > 0) {
      var gap = 0.05;
      var totalW = spec.qty * spec.w + (spec.qty - 1) * gap;
      // Centrada quando é a única coisa no projeto -- que é o sítio certo para
      // uma fila de delays sozinha. Havendo já outra coisa (um ecrã LED, por
      // exemplo), a fila arranca à direita dela: centrar às cegas punha as TVs
      // exatamente por cima do ecrã principal, e sair daí à mão é pior do que
      // recebê-las já ao lado. Ver lzNextDefaultPos(), mesmo critério.
      var maxRight = null;
      lzList.querySelectorAll(".card").forEach(function (outro) {
        var wh = lzCardWH(outro);
        if (isNaN(wh.w)) return;
        var right = lzLeftCard(outro) + wh.w;
        maxRight = maxRight === null ? right : Math.max(maxRight, right);
      });
      var inicioX = maxRight === null ? -totalW / 2 : maxRight + 1.1;
      for (var i = 0; i < spec.qty; i++) {
        var nome = spec.nomeBase + (spec.qty > 1 ? " " + (i + 1) : "");
        var card = lzAddZone(nome, {
          zid: idsAnteriores[i] || null,
          tipo: "tv",
          sizeMode: "meters",
          targetW: Math.round(spec.w * 1000) / 1000,
          targetH: Math.round(spec.h * 1000) / 1000,
          posX: inicioX + i * (spec.w + gap) + spec.w / 2,
          posY: spec.h / 2,
          posMode: "center",
          // A resolução nativa vem do catálogo (data/tvs.json) quando lá
          // está. Sem ela a zona ficava a dizer "0×0 px" -- um zero que se
          // lê como medida e não é: o que se sabe é que NÃO se sabe.
          delayRx: spec.rx > 0 ? spec.rx : "",
          delayRy: spec.ry > 0 ? spec.ry : "",
          visible: true
        }, false);
        card.dataset.origemTv = "1";
      }
    }
    calcLedZones();
  }
  window.lzSincronizarTVs = lzSincronizarTVs;

  // O mesmo que lzSincronizarTVs, para a aba "Ecrã LED" (ecrã único). Antes
  // desta função, marcar lá "Adicionar ao projeto" só preenchia os campos da
  // aba Projeto (relatório em texto) -- nunca criava zona nenhuma, e como o
  // único caminho para o 3D é a ponte das zonas, o ecrã simplesmente não
  // existia lá. Reportado direto: a regra passa a ser uma só -- marcado = está
  // no projeto = está no 3D.
  //
  // Cria uma zona de LED a sério (modelo de tile + grelha + curvatura), não um
  // rectângulo em metros: assim a zona traz consigo pitch, peso e amps, e a
  // aba Ecrã Complexo continua a ser a dona da verdade sobre o conjunto.
  function lzSincronizarLed(spec) {
    // Mesma guarda das TVs -- ver lzSyncArmado.
    if (!lzSyncArmado.led) return;
    var existente = lzList.querySelector('.card[data-origem-led="1"]');
    var copias = Array.prototype.slice.call(lzList.querySelectorAll('.card[data-origem-led-copia="1"]'));
    if (!spec || !spec.ativo || !(spec.mx > 0) || !(spec.my > 0)) {
      if (existente || copias.length) {
        if (existente) existente.remove();
        copias.forEach(function (c) { c.remove(); });
        calcLedZones();
      }
      return;
    }
    var opts = {
      tipo: "led",
      modelValue: spec.modelValue,
      ampMax: spec.ampMax == null ? "" : spec.ampMax,
      sizeMode: "tiles",
      mx: spec.mx,
      my: spec.my,
      curveEnabled: spec.curveEnabled,
      curveMode: spec.curveMode,
      curveValue: spec.curveValue,
      curveDir: spec.curveDir,
      visible: true
    };
    // Ao contrário das TVs (onde a quantidade muda e obriga a recriar a fila),
    // aqui há sempre uma zona só -- por isso ACTUALIZA-SE no sítio em vez de
    // apagar e criar outra. É o que preserva a posição, o nome que lhe tenhas
    // dado e a arrumação feita no 3D: recriar o cartão a cada tecla escrita na
    // aba Ecrã LED punha a zona de volta na posição de fábrica.
    if (existente) {
      lzApplyOptsToCard(existente, opts);
      // O NOME SEGUE O MODELO, quando ainda é o nome que a app lhe deu.
      //
      // Preservar o nome é decisão tomada (logo acima) e continua de pé para
      // um nome ESCRITO por alguém. Mas o nome inicial não foi escrito por
      // ninguém: é o modelo do tile. Trocar o tile na aba Ecrã LED e deixar o
      // nome antigo dava uma zona chamada "Unilumin Upad III/IV P2.6" com
      // tiles YESTECH MG65 lá dentro, e a ficha logo por baixo a dizer as duas
      // coisas ao mesmo tempo. Reportado assim: "aqui está confuso, ou sem
      // lembrança do vizinho de trás".
      //
      // Só se reescreve enquanto o nome for exactamente o que a app lá pôs da
      // última vez. Quem renomeou a zona fica com o nome dele.
      var campoNome = existente.querySelector(".lz-name");
      var nomeNovo = spec.nome || "Ecrã LED";
      if (campoNome && lzNomeEhAutomatico(existente, campoNome.value.trim())) {
        campoNome.value = nomeNovo;
        existente.dataset.nomeAutomatico = nomeNovo;
        campoNome.dispatchEvent(new Event("input", { bubbles: true }));
      }
      lzAcertarCopiasDoLed(existente, spec, opts);
      calcLedZones();
      return;
    }
    var card = lzAddZone(spec.nome || "Ecrã LED", opts, false);
    card.dataset.origemLed = "1";
    card.dataset.nomeAutomatico = spec.nome || "Ecrã LED";
    lzAcertarCopiasDoLed(card, spec, opts);
    calcLedZones();
  }
  /**
   * OS ECRÃS IGUAIS, na sala.
   *
   * A quantidade da aba Ecrã LED multiplicava tiles, peso e amperagem e
   * deixava UM ecrã no 3D. Reportado assim: *"na calculadora marquei 3 e o 3D
   * apenas mostra um"*. Tinha razão -- três ecrãs iguais ocupam três sítios, e
   * um desenho com um só não é o desenho da montagem.
   *
   * Não se inventa aqui um esquema de colocação: usa-se o das RÉPLICAS, que já
   * existe no diálogo da zona e que ele já conhece -- em fila, com o gap que
   * lá estiver escrito. O sítio é um ponto de partida, não uma decisão: as
   * cópias arrastam-se no 3D como qualquer outra zona.
   *
   * Uma cópia que já existe só recebe modelo e tamanho, nunca posição. É a
   * mesma regra do botão "Atualizar réplicas", e pela mesma razão: quem já as
   * arrumou na sala não quer que mudar o tile lhas atire outra vez para a fila.
   */
  function lzAcertarCopiasDoLed(principal, spec, opts) {
    var quantas = Math.max(1, Math.round(spec.qtd || 1));
    var querCopias = quantas - 1;
    var copias = Array.prototype.slice.call(lzList.querySelectorAll('.card[data-origem-led-copia="1"]'));
    // A mais: saem as últimas, que são as que ele acabou de deixar de querer.
    while (copias.length > querCopias) copias.pop().remove();
    var nomeBase = principal.querySelector(".lz-name").value.trim() || "Ecrã LED";
    copias.forEach(function (c, i) {
      lzApplyOptsToCard(c, opts);
      var campo = c.querySelector(".lz-name");
      if (campo && lzNomeEhAutomatico(c, campo.value.trim())) {
        campo.value = nomeBase + " " + (i + 2);
        c.dataset.nomeAutomatico = campo.value;
      }
    });
    if (copias.length >= querCopias) return;
    // Em falta: nascem em fila, a partir da última que lá estiver.
    var gap = parseFloat(principal.querySelector(".lz-dup-gap").value);
    if (isNaN(gap)) gap = 0;
    var wh = lzCardWH(principal);
    var baseX = parseFloat(principal.querySelector(".lz-posx").value) || 0;
    var baseY = parseFloat(principal.querySelector(".lz-posy").value) || 0;
    for (var i = copias.length; i < querCopias; i++) {
      var novas = Object.assign({}, opts);
      novas.posX = baseX + (i + 1) * ((wh.w || 0) + gap);
      novas.posY = baseY;
      novas.posMode = "center";
      var nova = lzAddZone(nomeBase + " " + (i + 2), novas, false);
      nova.dataset.origemLedCopia = "1";
      nova.dataset.nomeAutomatico = nomeBase + " " + (i + 2);
    }
  }

  window.lzSincronizarLed = lzSincronizarLed;

  /**
   * O nome desta zona ainda é o que a app lhe deu, ou alguém o escreveu?
   *
   * Normalmente basta comparar com o que ficou guardado no cartão. As zonas
   * criadas ANTES desta marca existir não a têm -- e são precisamente as que
   * estão com o nome errado hoje. Para essas pergunta-se ao catálogo: se o
   * nome é, tal e qual, o modelo de um tile conhecido, foi a app que o pôs.
   * É a diferença entre uma adivinhação e uma verificação.
   */
  function lzNomeEhAutomatico(card, nomeAtual) {
    if (card.dataset.nomeAutomatico) return nomeAtual === card.dataset.nomeAutomatico;
    if (nomeAtual === "Ecrã LED") return true;
    return typeof LED_TILES_DATA !== "undefined" && LED_TILES_DATA.some(function (t) {
      return t && t.modelo === nomeAtual;
    });
  }

  function lzBaseName(name) {
    var m = name.match(/^(.*?)\s+\d+$/);
    return (m ? m[1] : name).trim();
  }

  // Cor por grupo (zonas com o mesmo nome-base, ex: "Lateral"/"Lateral
  // 2"/"Lateral 3" partilham cor) — paleta categórica com boa distinção em
  // daltonismo, nas variantes escuras (a app fica sempre em tema escuro).
  var LZ_GROUP_PALETTE = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
  // Chave de agrupamento de cor de uma zona — só agrupa pelo nome-base
  // (ex: "Lateral 2" -> "Lateral") quando existe mesmo uma zona chamada
  // exatamente "Lateral" (a réplica original, criada por "Aplicar
  // réplicas"). Sem essa zona-raiz, cada zona fica com a sua própria cor —
  // senão zonas avulsas com o nome por omissão ("Zona 1", "Zona 2", "Zona
  // 3", nunca renomeadas) ficavam todas coladas na mesma cor, por
  // coincidirem no mesmo nome-base sem serem réplicas de facto.
  function lzColorKey(z, zones) {
    var base = lzBaseName(z.name);
    if (base === z.name) return z.name;
    var hasRoot = zones.some(function (o) { return o.name === base; });
    return hasRoot ? base : z.name;
  }
  // Cor efetiva de uma zona — a escolhida à mão para essa zona específica
  // (se houver), senão a automática do grupo.
  function lzZoneColor(z, colorMap, zones) {
    return z.colorOverride || colorMap[lzColorKey(z, zones)];
  }
  function lzGroupColorMap(zones) {
    var map = {};
    zones.forEach(function (z) {
      var key = lzColorKey(z, zones);
      if (!(key in lzColorAssignments)) {
        lzColorAssignments[key] = LZ_GROUP_PALETTE[lzNextColorIndex % LZ_GROUP_PALETTE.length];
        lzNextColorIndex++;
      }
      map[key] = lzColorAssignments[key];
    });
    return map;
  }
  // Arruma os cards na lista pela posição das zonas (mais à esquerda
  // primeiro, X depois Y como desempate) em vez de pela ordem em que foram
  // criados — mais fácil de encontrar o card certo depois de mexer em
  // posições. Não reordena enquanto o utilizador está a escrever num campo
  // de posição (perderia o foco a meio da edição); só quando o campo é
  // confirmado (blur) ou noutras ações (adicionar, duplicar, mover em bloco).
  // ------------------------------------------------------------------ ver em 3D
  //
  // O preview vive noutro projeto e nao sabe nada de tiles, pitch nem
  // catalogos -- de proposito. Quem sabe isso e este ficheiro, e por isso e
  // daqui que saem as zonas JA EM METROS. Assim um modelo de LED novo nao
  // obriga a mexer la, e nunca ha dois sitios a discordar sobre o tamanho da
  // mesma parede.
  var LZ_PREVIEW_URL = new URL("../preview/", location.href).href;

  function lzPayloadPreview() {
    // A cúpula da aba Dome, quando lá está marcada "Adicionar ao projeto" --
    // a mesma regra de tudo o resto: marcado = está no projeto = está no 3D.
    // Vem por uma função posta em window pela própria aba, para este ficheiro
    // (que também corre sozinho no ecra-complexo.html) não precisar de
    // conhecer os campos dela.
    var dome = (typeof window.lzDomeParaPreview === "function") ? window.lzDomeParaPreview() : null;
    // Um projeto só com cúpula é um projeto: sem esta exceção, marcar o dome
    // e não ter zona nenhuma não mandava nada para o 3D -- que foi
    // exactamente a pergunta "como adiciono para poder ver no 3D".
    if (!lzLastTotals || !lzLastTotals.zones || !lzLastTotals.zones.length) {
      if (!dome) return null;
    }
    var zones = (lzLastTotals && lzLastTotals.zones) ? lzLastTotals.zones : [];
    var colorMap = (lzLastTotals && lzLastTotals.colorMap) || lzGroupColorMap(zones);
    // O nome do projeto (aba Projeto, "#proj-nome") é o que aparece no
    // viewport do Preview -- ignorá-lo e mandar sempre uma descrição
    // genérica ("Ecrã LED — 3 zona(s)") tornava o nome do evento invisível
    // lá, mesmo já escrito aqui. Só cai na descrição quando o campo estiver
    // mesmo vazio (projeto ainda sem nome).
    var nomeProjetoEl = document.getElementById("proj-nome");
    var nomeProjeto = nomeProjetoEl ? nomeProjetoEl.value.trim() : "";
    // A versão de quem escreveu isto -- pedido direto a seguir a uma tarde a
    // adivinhar, por curl à produção, se um bug já tinha sido publicado ou
    // não. Sem isto, um ficheiro/link não diz de que versão dos Calculadores
    // veio, e "já corrigi, porque é que ainda aparece o de antes?" fica sem
    // resposta rápida.
    var versaoEl = document.getElementById("app-versao");
    var origemVersao = versaoEl ? versaoEl.textContent.trim() : null;

    // O standard de distância de visualização escolhido na aba "Distância de
    // Visualização" -- pedido direto ("dá para escolher o Standard... de
    // forma a ser o usado em todos os cálculos"), para a Cobertura do
    // Preview deixar de usar uma regra fixa e passar a usar esta mesma. Vai
    // já RESOLVIDO (basis/min/max em número, não a chave "avixa"/nível) para
    // o Preview não ter de conhecer VIEW_STANDARDS/AVIXA_CONTENT — só a
    // fórmula final. `typeof` guardado porque este ficheiro também corre
    // sozinho em ecra-complexo.html, sem a aba Distância de Visualização.
    var standard = null;
    if (typeof VIEW_STANDARDS !== "undefined" && typeof vStandardKey !== "undefined") {
      var std = VIEW_STANDARDS[vStandardKey];
      if (std) {
        var maxResolvido = std.basis === "height"
          ? AVIXA_CONTENT[vAvixaContentKey].mult
          : std.max;
        standard = { basis: std.basis, min: std.min, max: maxResolvido,
          label: typeof viewRuleDescription === "function" ? viewRuleDescription() : null,
          // Quanto do ecrã é que a conta usa: "16-9" ou "total". Vai no
          // payload para o conforto do 3D obedecer ao mesmo interruptor --
          // foi metade do pedido. Sem isto, o Preview continuava a decidir
          // sozinho se dividia o ecrã, e as duas apps voltavam a discordar.
          area: (typeof vAreaKey !== "undefined") ? vAreaKey : null };
      }
    }

    return {
      v: 1,
      origem: "calculadores",
      origemVersao: origemVersao,
      // A ALTURA AO CHÃO da base do conjunto. Este alçado só sabe posições
      // relativas entre zonas; é este número que lhe dá um chão, e sem ele o
      // Preview só podia adivinhar pelo palco. Vai como null quando o campo
      // não existe (a janela solta não o tem) — e o Preview, com null, faz o
      // que já fazia, que é o que os projetos antigos esperam.
      alturaDoChao: lzBaseAcimaDoChao(),
      nome: nomeProjeto || (zones.length
        ? ("Ecrã LED — " + zones.length + " zona(s)")
        : (dome ? "Dome — " + dome.diametro + " m" : "Projeto")),
      dsm: (lzDsmN > 0) ? { n: lzDsmN, w: lzDsmW, h: lzDsmH } : null,
      // A cúpula: só as medidas. O Preview não precisa de saber de
      // projetores, lúmenes nem dome masters -- só o que tem de desenhar.
      dome: dome,
      standard: standard,
      zonas: zones.map(function (z) {
        // A curvatura vem em graus POR TILE; o total sao os angulos entre
        // paineis, que sao um a menos do que o numero de paineis.
        var curva = null;
        if (z.curve && z.curve.angleDeg && z.curve.n > 1) {
          curva = {
            modo: "angulo",
            valor: z.curve.angleDeg * (z.curve.n - 1),
            dir: z.curve.convex ? "convexo" : "concavo"
          };
        }
        return {
          nome: z.name,
          // A identidade da zona (ver lzNovoZid). O Preview guarda a
          // arrumação por este id, não pelo nome -- assim renomear aqui, ou
          // trocar o modelo da TV, deixa de deitar fora o que lá foi posto.
          id: z.id || null,
          // De que aba veio -- para a marca sobreviver à ida e volta ao 3D
          // (ver lzAddZone). Sem ela, a fila de TVs duplicava no sync
          // seguinte.
          origem: z.origem || null,
          x: lzLeftZona(z), y: lzTopZona(z),
          w: z.w, h: z.h,
          cor: lzZoneColor(z, colorMap, zones),
          curva: curva,
          tipo: z.tipo || "led",
          tiles: { x: z.mx, y: z.my },
          // Uma saída de delay de que não se saiba a resolução vai como
          // null, não como 0×0: do outro lado "zero píxeis" somava-se ao
          // total do projeto como se fosse uma medida.
          res: (z.resConhecida === false) ? null : { x: z.totalPx, y: z.totalPy },
          peso: z.weight,
          amp: z.amp,
          // Posição/rotação em 3D: não é nada que se calcule aqui (aqui só
          // se sabe o alçado, em metros) — vem do Preview e volta lá
          // intacta, para uma zona trazida de lá não perder o sítio onde
          // estava montada só por ter passado pelos Calculadores.
          preview: z.preview3d || null
        };
      })
    };
  }

  var LZ_CHAVE_PREVIEW = "mikeapps-projeto-v1";

  function lzPreview3dDoCard(card) {
    var raw = card.dataset.preview3d;
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  // ------------------------------------------------------- vir do Preview
  //
  // O sentido inverso de lzPayloadPreview(): as zonas chegam JA EM METROS
  // (o Preview não sabe nada de tiles, pitch nem catálogos, de propósito) e
  // é aqui que voltam a ser tiles. Nada de contas de pitch do outro lado:
  // quando a zona traz tiles+resolução, deduz-se o tile que ela usava e
  // procura-se esse tile no catálogo dos Calculadores — só se não houver
  // nenhum igual é que fica "Personalizado" com essas medidas. Uma zona
  // criada de raiz no Preview (só largura×altura) entra em metros e são
  // estas calculadoras a decidir o nº de tiles, como sempre.
  var LZ_TOL_MM = 0.6;

  function lzModeloDoCatalogo(mw, mh, rx, ry) {
    // Ordem com o meu inventário à frente (mesma de lzPopulateModelSelect):
    // havendo dois tiles iguais na base, o que a empresa tem é o certo.
    var ordem = (typeof stockFirstIndices === "function")
      ? stockFirstIndices(LED_TILES_DATA)
      : LED_TILES_DATA.map(function (_, i) { return i; });
    for (var k = 0; k < ordem.length; k++) {
      var t = LED_TILES_DATA[ordem[k]];
      if (Math.abs(t.mw - mw) <= LZ_TOL_MM && Math.abs(t.mh - mh) <= LZ_TOL_MM &&
          t.rx === rx && t.ry === ry) return ordem[k];
    }
    return -1;
  }

  function lzOptsDeZonaDoPreview(z) {
    var w = parseFloat(z.w), h = parseFloat(z.h);
    var x = parseFloat(z.x), y = parseFloat(z.y);
    var tiles = z.tiles || null;
    var res = z.res || null;
    var opts = {
      name: z.nome || "Zona",
      // O id que foi daqui volta de lá intacto -- é o que faz a zona ser "a
      // mesma zona" depois de uma ida e volta ao 3D.
      zid: z.id || null,
      origem: z.origem || null,
      visible: true,
      tipo: z.tipo || "led",
      posX: !isNaN(x) && w > 0 ? x + w / 2 : 0,
      posY: !isNaN(y) && h > 0 ? y + h / 2 : 0,
      posMode: "center",
      colorOverride: z.cor || null,
      preview3d: z.preview || null
    };

    var mx = tiles ? parseInt(tiles.x, 10) : NaN;
    var my = tiles ? parseInt(tiles.y, 10) : NaN;
    var temTiles = mx > 0 && my > 0 && w > 0 && h > 0;

    if (temTiles) {
      opts.sizeMode = "tiles";
      opts.mx = mx;
      opts.my = my;
      var mw = Math.round((w * 1000 / mx) * 10) / 10;
      var mh = Math.round((h * 1000 / my) * 10) / 10;
      var rx = res ? Math.round(parseFloat(res.x) / mx) : NaN;
      var ry = res ? Math.round(parseFloat(res.y) / my) : NaN;
      var idx = (rx > 0 && ry > 0) ? lzModeloDoCatalogo(mw, mh, rx, ry) : -1;
      if (idx >= 0) {
        // Modelo conhecido: pitch, peso e amperagem vêm do catálogo daqui,
        // nunca do que veio do Preview — é este o sítio onde esses dados
        // vivem, e não vale a pena ter dois a discordar.
        opts.modelValue = String(idx);
      } else {
        opts.modelValue = "custom";
        opts.mw = mw;
        opts.mh = mh;
        if (rx > 0) opts.rx = rx;
        if (ry > 0) opts.ry = ry;
        var numTiles = mx * my;
        var peso = parseFloat(z.peso), amp = parseFloat(z.amp);
        if (peso > 0) opts.weight = Math.round((peso / numTiles) * 100) / 100;
        if (amp > 0) opts.amp = Math.round((amp / numTiles) * 1000) / 1000;
      }
    } else {
      // Zona criada no Preview: só se sabe o tamanho em metros. O modelo
      // fica o que estiver por omissão e o nº de tiles é conta destas
      // calculadoras.
      opts.sizeMode = "meters";
      if (w > 0) opts.targetW = Math.round(w * 1000) / 1000;
      if (h > 0) opts.targetH = Math.round(h * 1000) / 1000;
      // Uma zona de delay não tem tiles, por isso cai sempre aqui -- e a
      // resolução nativa que levou daqui tem de voltar intacta, senão uma
      // ida ao 3D apagava a resolução da TV que veio do catálogo.
      if (opts.tipo !== "led" && res) {
        var resX = parseFloat(res.x), resY = parseFloat(res.y);
        if (resX > 0 && resY > 0) { opts.delayRx = Math.round(resX); opts.delayRy = Math.round(resY); }
      }
    }

    var curva = z.curva;
    if (curva && parseFloat(curva.valor) > 0) {
      var modo = String(curva.modo || "angulo").toLowerCase();
      opts.curveEnabled = true;
      opts.curveDir = (String(curva.dir || "").toLowerCase().indexOf("conv") === 0) ? "convex" : "concave";
      if (modo === "raio" || modo === "radius") {
        opts.curveMode = "radius";
        opts.curveValue = curva.valor;
      } else if (modo === "corda" || modo === "chord") {
        opts.curveMode = "chord";
        opts.curveValue = curva.valor;
      } else {
        // Saiu daqui como arco total (ângulos ENTRE painéis = nº de
        // painéis − 1); volta a ser ângulo por tile.
        opts.curveMode = "angle";
        opts.curveValue = (mx > 1)
          ? Math.round((parseFloat(curva.valor) / (mx - 1)) * 100) / 100
          : curva.valor;
      }
    }
    return opts;
  }

  // SUSTO: com a v2.48 do Preview a passar a devolver sozinho (mikeapps-ecra-v1)
  // sempre que o Auto está ligado, isto entrou num loop -- importar um projeto
  // do Preview chama calcLedZones(), que sempre escrevia de volta para o
  // Preview (mikeapps-projeto-v1) mesmo quando a "alteração" era só ACABAR de
  // aplicar o que tinha chegado de lá. Com os dois lados automáticos ao mesmo
  // tempo, cada um ecoava de volta o que o outro tinha acabado de mandar, para
  // sempre. Esta bandeira fica ligada durante toda a importação (não só o
  // primeiro recálculo -- lzAddZone chama calcLedZones() por zona) para
  // lzGuardarParaPreview() saber que não é uma alteração local.
  var lzAImportarDoPreview = false;

  // A MESMA IDEIA, PARA O ARRANQUE.
  //
  // O lzForcarParaPreview() APAGA a chave quando não há zonas -- e faz bem,
  // porque tirar a última zona tem mesmo de a tirar do 3D. Só que desde a
  // v3.82 a app abre limpa: se o primeiro recálculo corresse como uma
  // alteração normal, abrir os Calculadores com a sincronização ligada
  // apagava o projeto que estava à espera no Preview, sem ninguém ter tocado
  // em nada.
  //
  // Enquanto esta bandeira estiver ligada, o automático cala-se. O caminho
  // manual ("Ver em 3D", "Sincronizar") passa pelo lzForcarParaPreview() e
  // nunca é travado -- quem carrega num botão está a pedir.
  var lzAArrancar = true;
  window.lzArranqueTerminado = function () { lzAArrancar = false; };

  // Devolve o nº de zonas trazidas (0 se não havia nada de jeito).
  function lzImportarProjetoDoPreview(projeto) {
    if (!projeto || !Array.isArray(projeto.zonas) || !projeto.zonas.length) return 0;
    if (!lzList) return 0;
    lzAImportarDoPreview = true;
    try {
      lzPushUndo();
      lzList.innerHTML = "";
      projeto.zonas.forEach(function (z) {
        lzAddZone(z.nome || "Zona", lzOptsDeZonaDoPreview(z), false);
      });
      if (projeto.dsm) lzAplicarDsm(projeto.dsm);
      calcLedZones();
      var usezones = document.getElementById("proj-led-usezones");
      if (usezones && !usezones.checked) {
        usezones.checked = true;
        usezones.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } finally {
      lzAImportarDoPreview = false;
    }
    return projeto.zonas.length;
  }
  window.lzImportarProjetoDoPreview = lzImportarProjetoDoPreview;

  function lzGuardarParaPreview() {
    // A meio de aplicar o que acabou de chegar do Preview — não ecoar de
    // volta, é a mesma alteração que ele já tem.
    if (lzAImportarDoPreview) return;
    // A arrancar: o que a app tem agora não é uma alteração de ninguém.
    if (lzAArrancar) return;
    // Escrita automática (corre a cada recálculo): com a sincronização
    // automática desligada não passa nada sozinho. O caminho manual ("Ver
    // em 3D"/"Sincronizar") continua a escrever à mesma, por lzForcarParaPreview.
    if (typeof syncAutoLigada === "function" && !syncAutoLigada()) return;
    lzForcarParaPreview();
  }

  function lzForcarParaPreview() {
    try {
      var payload = lzPayloadPreview();
      if (payload) localStorage.setItem(LZ_CHAVE_PREVIEW, JSON.stringify(payload));
      else localStorage.removeItem(LZ_CHAVE_PREVIEW);
    } catch (e) { /* sem localStorage os Calculadores funcionam na mesma */ }
  }

  // Uma cúpula SOZINHA não tem zonas -- e quem escreve para o Preview é o
  // calcLedZones(), que corre por zona. Resultado: um projeto só de cúpula
  // nunca reescrevia a ponte ao abrir a app, e ficava preso ao que lá estava
  // da última vez. Foi por aqui que os projetores da cúpula (v3.48) não
  // apareciam no 3D de uma cúpula montada ANTES deles: o campo novo nunca
  // chegava lá sem se mexer à mão num campo da aba Dome.
  //
  // Escreve só o campo "dome", por cima do que já estiver guardado. Montar
  // aqui o payload inteiro era pior: a esta altura ainda não há zonas
  // nenhumas em lista, e apagava as que a ponte trouxesse (as que tivessem
  // vindo do Preview, por exemplo).
  window.lzActualizarDomeNaPonte = function () {
    if (lzAImportarDoPreview) return;
    if (typeof syncAutoLigada === "function" && !syncAutoLigada()) return;
    var dome = (typeof window.lzDomeParaPreview === "function") ? window.lzDomeParaPreview() : null;
    if (!dome) return;
    try {
      var raw = localStorage.getItem(LZ_CHAVE_PREVIEW);
      var payload = raw ? JSON.parse(raw) : null;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        lzForcarParaPreview();
        return;
      }
      payload.dome = dome;
      localStorage.setItem(LZ_CHAVE_PREVIEW, JSON.stringify(payload));
    } catch (e) { /* sem localStorage os Calculadores funcionam na mesma */ }
  };

  // Escrever o nome (aba Projeto, "#proj-nome") só entrava no que vai para o
  // Preview no recálculo SEGUINTE das zonas -- se a pessoa só mudasse o nome
  // (sem tocar em zona nenhuma a seguir), a sincronização automática ficava
  // presa no nome antigo. Reportado direto: "não segue o nome que lhe dou".
  // Escrever aqui o mesmo caminho que o DSM já usa (ver lzSaveDsm acima).
  (function ligarNomeAoPreview() {
    var el = document.getElementById("proj-nome");
    if (!el) return;
    el.addEventListener("input", lzGuardarParaPreview);
    el.addEventListener("change", lzGuardarParaPreview);
  })();

  function lzParaBase64Url(texto) {
    var bytes = new TextEncoder().encode(texto);
    var binario = "";
    for (var i = 0; i < bytes.length; i++) binario += String.fromCharCode(bytes[i]);
    // base64url: o + e o / nao sobrevivem a uma barra de enderecos
    return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_");
  }

  function lzAbrirPreview() {
    var payload = lzPayloadPreview();
    if (!payload) {
      alert("Nao ha zonas visiveis para mostrar. Cria uma zona primeiro.");
      return;
    }
    var endereco = LZ_PREVIEW_URL + "#p=" + lzParaBase64Url(JSON.stringify(payload));
    // Um endereco enorme nao chega ao outro lado: alguns browsers cortam.
    if (endereco.length > 30000) {
      alert("O projeto e grande de mais para viajar no endereco (" +
            Math.round(endereco.length / 1024) + " KB). Abre o preview e cola la o JSON.");
      return;
    }
    // A mesma janela de todas as outras pontes para o Preview: um separador
    // novo por cada clique era o que la estava, e nao e isso que se quer.
    window.open(endereco, "mikeapps-preview");
  }

  function lzSortCardsByPosition() {
    // Reordenar o card que contém um <dialog> aberto retira o popup do sítio
    // (e em alguns browsers fecha-o). Enquanto se está a editar, a ordem da
    // lista fica quieta; ao fechar/novo recálculo volta a ordenar normalmente.
    if (lzTemPopupAberto() || lzPopupEmArrasto) return;
    var active = document.activeElement;
    if (active && lzList.contains(active) && (active.classList.contains("lz-posx") || active.classList.contains("lz-posy"))) return;
    var cards = Array.from(lzList.querySelectorAll(".card"));
    cards.sort(function (a, b) {
      var ax = parseFloat(a.querySelector(".lz-posx").value) || 0, ay = parseFloat(a.querySelector(".lz-posy").value) || 0;
      var bx = parseFloat(b.querySelector(".lz-posx").value) || 0, by = parseFloat(b.querySelector(".lz-posy").value) || 0;
      return ax - bx || ay - by;
    });
    var alreadySorted = cards.every(function (c, i) { return lzList.children[i] === c; });
    if (alreadySorted) return;
    cards.forEach(function (c) { lzList.appendChild(c); });
  }
  function lzHexToRgba(hex, alpha) {
    var h = hex.replace("#", "");
    var r = parseInt(h.substring(0, 2), 16), g = parseInt(h.substring(2, 4), 16), b = parseInt(h.substring(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  }

  function lzApplyModel(card) {
    var sel = card.querySelector(".lz-model");
    var isCustom = sel.value === "custom";
    card.querySelectorAll(".lz-custom-fields").forEach(function (el) { el.style.display = isCustom ? "grid" : "none"; });
    if (isCustom) return;
    var t = LED_TILES_DATA[parseInt(sel.value, 10)];
    if (!t) return;
    card.querySelector(".lz-mw").value = t.mw;
    card.querySelector(".lz-mh").value = t.mh;
    card.querySelector(".lz-rx").value = t.rx;
    card.querySelector(".lz-ry").value = t.ry;
    card.querySelector(".lz-weight").value = t.weight == null ? "" : t.weight;
    card.querySelector(".lz-amp").value = t.amp == null ? "" : t.amp;
    // O catálogo não traz a corrente máx. de saída (não se inventa); se um dia
    // trouxer, entra aqui -- sem pisar o que a pessoa já escreveu.
    var campoAmpMax = card.querySelector(".lz-ampmax");
    if (campoAmpMax && t.ampSaidaMax != null && campoAmpMax.value === "") campoAmpMax.value = t.ampSaidaMax;
  }

  document.querySelectorAll("#lz-add, #lz-add-top, #lz-add-canvas").forEach(function (btn) {
    btn.addEventListener("click", function () {
      if (lzTemPopupAberto() || Date.now() - lzPopupFechadoEm < 400) return;
      lzPushUndo();
      lzAddZone(null, null, true);   // à mão: aqui sim, o editor abre-se
      lzRecentrarZonas();
      calcLedZones();
    });
  });
  // Uma zona que veio de outra aba (Ecrã LED, TVs) é DELA: enquanto o
  // "Adicionar ao projeto" dessa aba estiver ligado, a sincronização recria-a
  // no recálculo seguinte. Reportado assim: *"cria forma de apagar o ecrã de
  // base do projeto, pois aparece sempre um led"* -- apagava-se e voltava, e
  // um botão "Remover esta zona" que não remove é pior do que não existir.
  //
  // Quem corta a ligação é a própria aba (window.lzZonaRemovidaDaOrigem, em
  // index.html): é ela que sabe quais são os seus campos e o que significa
  // tirar UMA unidade de uma fila. Aqui só se conta o que se removeu.
  function lzLigacoesDe(cards) {
    var c = { led: 0, tv: 0 };
    Array.prototype.forEach.call(cards, function (card) {
      if (card.dataset.origemLed === "1") c.led++;
      if (card.dataset.origemTv === "1") c.tv++;
    });
    return c;
  }
  function lzCortarLigacoes(c) {
    if (typeof window.lzZonaRemovidaDaOrigem !== "function") return;
    if (c.led) window.lzZonaRemovidaDaOrigem("led", c.led);
    if (c.tv) window.lzZonaRemovidaDaOrigem("tv", c.tv);
  }

  var lzClearZonesBtn = document.getElementById("lz-clear-zones");
  if (lzClearZonesBtn) {
    lzClearZonesBtn.addEventListener("click", function () {
      if (!lzList.children.length) return;
      appConfirm("Remover todas as zonas desta lista? Dá para desfazer a seguir (Ctrl+Z). As zonas que vieram das abas Ecrã LED e TVs também saem do projeto — senão voltavam no recálculo seguinte. As contas dessas abas ficam como estão.").then(function (ok) {
        if (!ok) return;
        lzPushUndo();
        var ligacoes = lzLigacoesDe(lzList.querySelectorAll(".card"));
        lzList.innerHTML = "";
        lzCortarLigacoes(ligacoes);
        calcLedZones();
        showToast("Zonas removidas. Ctrl+Z para desfazer.");
      });
    });
  }
  document.getElementById("lz-preview-bar").addEventListener("click", function () {
    var totalsCard = document.getElementById("lz-totals-card");
    totalsCard.open = true;
    totalsCard.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  document.querySelectorAll(".lz-canvas-mode-seg .seg-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      lzSetCanvasMode(btn.dataset.canvasmode);
      document.querySelectorAll(".lz-canvas-mode-seg").forEach(function (seg) {
        seg.querySelectorAll(".seg-btn").forEach(function (b) { b.classList.toggle("active", b.dataset.canvasmode === lzCanvasMode); });
      });
      if (typeof calcProjeto === "function") calcProjeto();
    });
  });

  // Na página "Ecrã Complexo" à parte, o diagrama (#ecra-fixed-top) já foi
  // fixo no topo, com o resto da página a ganhar uma margem de compensação
  // calculada aqui via ResizeObserver — mas essa compensação ficava
  // sistematicamente desactualizada sempre que o diagrama mudava de altura
  // sem isso ser apanhado a tempo, escondendo o cabeçalho e cortando o
  // topo dos cards por baixo. O diagrama passou a fluxo normal (ver
  // "#ecra-fixed-top" em css/app.css) — sem posição fixa não há nada para
  // compensar, por isso esta função deixou de ser precisa.

  // Clicar numa zona no diagrama (ou na coluna de detalhes) salta para o
  // card de edição correspondente na lista — mais rápido do que procurar
  // pelo nome numa lista comprida.
  function lzJumpToZoneCard(zoneId) {
    var card = lzList.querySelector('.card[data-zone-id="' + zoneId + '"]');
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    card.classList.remove("lz-flash");
    void card.offsetWidth;
    card.classList.add("lz-flash");
    var dialog = card.querySelector(".lz-details-dialog");
    lzOpenZoneDialog(dialog);
  }
  document.getElementById("lz-diagram").addEventListener("click", function (e) {
    if (lzJustDragged) { lzJustDragged = false; return; }
    var rect = e.target.closest("[data-zone-id]");
    if (rect && rect.dataset.zoneId) lzJumpToZoneCard(rect.dataset.zoneId);
  });

  // Arrastar uma zona diretamente no diagrama — atalho visual para o
  // posicionamento; os campos Centro X/Y continuam a ser a forma de fazer
  // o ajuste fino. Ctrl durante o arrasto reduz o movimento para 20%,
  // sem salto ao ligar/desligar o modificador a meio. Usa
  // Pointer Events (rato, caneta e touch no mesmo código) com os
  // listeners de movimento/soltar no document, não no próprio <rect> —
  // esse elemento é destruído e recriado a cada redesenho do SVG, por
  // isso não pode ser o alvo de um pointer capture que sobrevive ao
  // arrasto todo.
  var lzDrag = null;
  var lzJustDragged = false;
  var LZ_DRAG_CLICK_THRESHOLD_PX = 4;

  function lzSvgPoint(svg, clientX, clientY) {
    var pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    var ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    var p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  document.getElementById("lz-diagram").addEventListener("pointerdown", function (e) {
    if (e.button != null && e.button !== 0) return; // só botão esquerdo/toque/caneta principal
    var rect = e.target.closest("[data-zone-id]");
    if (!rect || !rect.dataset.zoneId) return;
    var card = lzList.querySelector('.card[data-zone-id="' + rect.dataset.zoneId + '"]');
    if (!card) return;
    var xInput = card.querySelector(".lz-posx"), yInput = card.querySelector(".lz-posy");
    if (!xInput || !yInput) return;
    var svg = document.getElementById("lz-diagram");
    var start = lzSvgPoint(svg, e.clientX, e.clientY);
    lzDrag = {
      svg: svg, xInput: xInput, yInput: yInput,
      startClientX: e.clientX, startClientY: e.clientY,
      lastSvgX: start.x, lastSvgY: start.y,
      currentPosX: parseFloat(xInput.value) || 0, currentPosY: parseFloat(yInput.value) || 0,
      moved: false, pending: false
    };
    // Mantém a lista sem reordenar durante o arrasto (mesma proteção já
    // usada quando se edita X/Y à mão) — reordena só uma vez no fim.
    xInput.focus({ preventScroll: true });
    svg.classList.add("lz-dragging");
    e.preventDefault();
  });

  document.addEventListener("pointermove", function (e) {
    if (!lzDrag) return;
    if (!lzDrag.moved) {
      var dClientX = e.clientX - lzDrag.startClientX, dClientY = e.clientY - lzDrag.startClientY;
      if (Math.hypot(dClientX, dClientY) < LZ_DRAG_CLICK_THRESHOLD_PX) return;
      lzDrag.moved = true;
      lzPushUndo();
    }
    var cur = lzSvgPoint(lzDrag.svg, e.clientX, e.clientY);
    var fino = e.ctrlKey ? 0.2 : 1;
    lzDrag.currentPosX += (cur.x - lzDrag.lastSvgX) * fino;
    lzDrag.currentPosY += (cur.y - lzDrag.lastSvgY) * fino;
    lzDrag.lastSvgX = cur.x;
    lzDrag.lastSvgY = cur.y;
    if (lzDrag.pending) return;
    lzDrag.pending = true;
    requestAnimationFrame(function () {
      if (!lzDrag) return;
      lzDrag.pending = false;
      var newX = Math.round(lzDrag.currentPosX * 100) / 100;
      var newY = Math.round(lzDrag.currentPosY * 100) / 100;
      lzDrag.xInput.value = newX.toFixed(2);
      lzDrag.yInput.value = newY.toFixed(2);
      calcLedZones();
    });
  });

  function lzEndDrag() {
    if (!lzDrag) return;
    var moved = lzDrag.moved;
    var xInput = lzDrag.xInput;
    lzDrag.svg.classList.remove("lz-dragging");
    lzDrag = null;
    if (moved) {
      lzJustDragged = true;
      // Reposição de segurança — nem todos os browsers/dispositivos disparam
      // um "click" a seguir ao mouseup/pointerup de um arrasto (foi o caso
      // encontrado em testes automatizados); sem isto, se esse click nunca
      // vier, a flag ficava presa a "true" e engolia o próximo clique
      // genuíno de saltar para outra zona.
      setTimeout(function () { lzJustDragged = false; }, 300);
      xInput.blur(); // liberta a proteção de "não reordenar" e aplica o sort final
      calcLedZones();
    }
  }

  document.addEventListener("pointerup", lzEndDrag);
  document.addEventListener("pointercancel", lzEndDrag);
  document.getElementById("lz-diagram-details").addEventListener("click", function (e) {
    var row = e.target.closest(".lz-detail-row[data-zone-id]");
    if (row && row.dataset.zoneId) lzJumpToZoneCard(row.dataset.zoneId);
  });

  // A altura ao chão: guarda-se e recalcula-se como qualquer outro campo —
  // é o recálculo que reescreve a ponte para o 3D.
  (function () {
    var caixas = lzCaixasDaBase();
    if (!caixas.length) return;
    var guardado = null;
    try { guardado = localStorage.getItem(LZ_BASE_CHAO_KEY); } catch (e) {}
    if (guardado != null && guardado !== "") {
      caixas.forEach(function (c) { c.value = guardado; });
    }
    caixas.forEach(function (caixa) {
      caixa.addEventListener("input", function () {
        try { localStorage.setItem(LZ_BASE_CHAO_KEY, caixa.value); } catch (e) {}
        // As outras caixas acompanham -- são a mesma coisa vista de sítios
        // diferentes, e duas que discordassem eram pior do que uma só.
        caixas.forEach(function (outra) {
          if (outra !== caixa && outra.value !== caixa.value) outra.value = caixa.value;
        });
        calcLedZones();
      });
    });
  })();

  document.getElementById("lz-select-all").addEventListener("click", function () {
    lzList.querySelectorAll(".lz-select").forEach(function (cb) { cb.checked = true; });
    calcLedZones();
  });
  document.getElementById("lz-select-none").addEventListener("click", function () {
    lzList.querySelectorAll(".lz-select").forEach(function (cb) { cb.checked = false; });
    calcLedZones();
  });
  document.getElementById("lz-bulk-move").addEventListener("click", function () {
    var dx = parseFloat(document.getElementById("lz-bulk-dx").value) || 0;
    var dy = parseFloat(document.getElementById("lz-bulk-dy").value) || 0;
    if (!dx && !dy) { showToast("Indica um deslocamento em X e/ou Y primeiro."); return; }
    var selected = lzList.querySelectorAll(".lz-select:checked");
    if (!selected.length) { showToast("Marca a caixa \"Sel.\" de pelo menos uma zona primeiro — são as que vão ser deslocadas."); return; }
    lzPushUndo();
    selected.forEach(function (cb) {
      var card = cb.closest(".card");
      var xInput = card.querySelector(".lz-posx"), yInput = card.querySelector(".lz-posy");
      xInput.value = (Math.round(((parseFloat(xInput.value) || 0) + dx) * 100) / 100).toFixed(2);
      yInput.value = (Math.round(((parseFloat(yInput.value) || 0) + dy) * 100) / 100).toFixed(2);
    });
    calcLedZones();
  });

  lzList.addEventListener("click", function (e) {
    var editBtn = e.target.closest(".lz-edit-btn");
    if (editBtn) {
      lzOpenZoneDialog(editBtn.closest(".card").querySelector(".lz-details-dialog"));
      return;
    }
    var dialogCloseBtn = e.target.closest(".lz-dialog-close");
    if (dialogCloseBtn) {
      lzFecharZoneDialog(dialogCloseBtn.closest(".lz-details-dialog"));
      return;
    }
    if (e.target.classList.contains("lz-details-dialog")) {
      // No avançado, o botão "+ Adicionar zona" pode ficar por trás do
      // popup. Fechar por clique no fundo ficava demasiado sensível em
      // touchpads/ecrãs táteis e parecia criar outra zona por engano.
      return;
    }
    var colorResetBtn = e.target.closest(".lz-color-reset");
    if (colorResetBtn) {
      delete colorResetBtn.closest(".card").dataset.colorOverride;
      calcLedZones();
      return;
    }
    var removeBtn = e.target.closest(".lz-remove");
    if (removeBtn) {
      lzPushUndo();
      var cardARemover = removeBtn.closest(".card");
      var ligacoes = lzLigacoesDe([cardARemover]);
      cardARemover.remove();
      lzCortarLigacoes(ligacoes);
      calcLedZones();
      return;
    }
    var dupBtn = e.target.closest(".lz-duplicate");
    if (dupBtn) {
      lzPushUndo();
      var srcCard = dupBtn.closest(".card");
      var count = Math.max(1, parseInt(srcCard.querySelector(".lz-dup-count").value, 10) || 1);
      var srcName = srcCard.querySelector(".lz-name").value.trim() || "Zona";
      var opts = lzOptsFromCard(srcCard);
      var root = lzBaseName(srcName) || srcName;
      var maxIndex = 0, rootCount = 0;
      document.querySelectorAll("#lz-list .lz-name").forEach(function (inp) {
        var n = inp.value.trim();
        if (lzBaseName(n) !== root) return;
        rootCount++;
        var m = n.match(/^.*?\s+(\d+)$/);
        if (m) maxIndex = Math.max(maxIndex, parseInt(m[1], 10));
      });
      var nextIdx = maxIndex > 0 ? maxIndex + 1 : rootCount + 1;
      var srcWH = lzCardWH(srcCard);
      var srcPosX = parseFloat(srcCard.querySelector(".lz-posx").value) || 0;
      var srcPosY = parseFloat(srcCard.querySelector(".lz-posy").value) || 0;
      var dupGap = parseFloat(srcCard.querySelector(".lz-dup-gap").value);
      if (isNaN(dupGap)) dupGap = 0;
      var dupDir = srcCard.querySelector(".lz-dup-dir").value;
      for (var i = 0; i < count; i++) {
        var step = (i + 1) * ((dupDir === "v" ? srcWH.h : srcWH.w) + dupGap);
        opts.posX = dupDir === "v" ? srcPosX : srcPosX + step;
        opts.posY = dupDir === "v" ? srcPosY + step : srcPosY;
        lzAddZone(root + " " + (nextIdx + i), opts, false);
      }
      return;
    }
    var updBtn = e.target.closest(".lz-update-replicas");
    if (updBtn) {
      var updSrcCard = updBtn.closest(".card");
      var updSrcName = updSrcCard.querySelector(".lz-name").value.trim() || "Zona";
      var updRoot = lzBaseName(updSrcName) || updSrcName;
      var updOpts = lzOptsFromCard(updSrcCard);
      var toUpdate = Array.from(document.querySelectorAll("#lz-list .card")).filter(function (card) {
        return card !== updSrcCard && lzBaseName(card.querySelector(".lz-name").value.trim()) === updRoot;
      });
      if (!toUpdate.length) {
        showToast("Não encontrei outras zonas com o mesmo nome-base (\"" + updRoot + "\") para atualizar — usa \"Aplicar réplicas\" primeiro para as criar.");
        return;
      }
      lzPushUndo();
      toUpdate.forEach(function (card) { lzApplyOptsToCard(card, updOpts); });
      calcLedZones();
      return;
    }
    var modeBtn = e.target.closest(".lz-sizemode-seg .seg-btn");
    if (modeBtn) {
      var card = modeBtn.closest(".card");
      card.querySelectorAll(".lz-sizemode-seg .seg-btn").forEach(function (b) { b.classList.remove("active"); });
      modeBtn.classList.add("active");
      var isMeters = modeBtn.dataset.sizemode === "meters";
      card.querySelector(".lz-tiles-inputs").style.display = isMeters ? "none" : "grid";
      card.querySelector(".lz-meters-inputs").style.display = isMeters ? "grid" : "none";
      card.querySelector(".lz-mx").readOnly = isMeters;
      card.querySelector(".lz-my").readOnly = isMeters;
      calcLedZones();
    }
    var curveModeBtn = e.target.closest(".lz-curve-mode-seg .seg-btn");
    if (curveModeBtn) {
      var curveCard = curveModeBtn.closest(".card");
      curveCard.querySelectorAll(".lz-curve-mode-seg .seg-btn").forEach(function (b) { b.classList.remove("active"); });
      curveModeBtn.classList.add("active");
      var curveMeta = lzCurveModeMeta(curveModeBtn.dataset.curvemode);
      var valueInput = curveCard.querySelector(".lz-curve-value");
      curveCard.querySelector(".lz-curve-value-label").textContent = curveMeta.label;
      curveCard.querySelector(".lz-curve-value-unit").textContent = curveMeta.unit;
      valueInput.value = curveMeta.value;
      valueInput.step = curveMeta.step;
      calcLedZones();
    }
  });
  lzList.addEventListener("change", function (e) {
    if (e.target.classList.contains("lz-model")) {
      // A corrente máx. de saída é do modelo: ao trocar, a antiga já não vale.
      var campoAmpMaxTroca = e.target.closest(".card").querySelector(".lz-ampmax");
      if (campoAmpMaxTroca) campoAmpMaxTroca.value = "";
      lzApplyModel(e.target.closest(".card"));
      updateSelectStockColor(e.target);
    }
    // Só uma zona pode ser a referência de pitch de cada vez (como um
    // radio) — marcar uma desmarca as outras.
    if (e.target.classList.contains("lz-ref") && e.target.checked) {
      lzList.querySelectorAll(".lz-ref").forEach(function (cb) { if (cb !== e.target) cb.checked = false; });
    }
    if (e.target.classList.contains("lz-curve-enabled")) {
      e.target.closest(".card").querySelector(".lz-curve-fields").style.display = e.target.checked ? "block" : "none";
    }
    if (e.target.classList.contains("lz-tipo")) {
      lzApplyTipoVisibility(e.target.closest(".card"));
    }
    calcLedZones();
  });
  lzList.addEventListener("input", function (e) {
    if (e.target.classList.contains("lz-color-input")) {
      e.target.closest(".card").dataset.colorOverride = e.target.value;
    }
    if (e.target.classList.contains("lz-tv-polegadas")) {
      var medidas = lzMedidasDePolegadas16x9(e.target.value);
      if (medidas) {
        var card = e.target.closest(".card");
        card.querySelector(".lz-target-w").value = medidas.w.toFixed(3);
        card.querySelector(".lz-target-h").value = medidas.h.toFixed(3);
      }
    }
    calcLedZones();
  });

  // Desenha um diagrama SVG à escala das zonas (posição + tamanho), para dar
  // uma noção visual do conjunto e devolve a caixa (bounding box) que as
  // envolve — usada para "dimensão do conjunto" (já com os gaps incluídos,
  // ao contrário da área total que é só a soma das áreas de cada zona).
  // Pontos (não escalados, largura de tile = 1) da "espinha" de uma zona
  // curva — um arco de círculo aproximado por n cordas iguais (um ponto por
  // junta entre tiles), centrado em X e com o desvio em Y (a "barriga" da
  // curva) medido a partir da corda entre as duas pontas — mesma geometria
  // de calcCurvature (js/utils.js), só que aqui devolve os pontos em vez de
  // só as medidas agregadas, para desenhar o esquema no diagrama.
  function lzCurveSpinePoints(n, angleDeg, convex) {
    var count = Math.max(1, Math.round(n) || 1);
    if (!(angleDeg > 1e-6)) {
      var flat = [];
      for (var i = 0; i <= count; i++) flat.push({ x: i - count / 2, y: 0 });
      return flat;
    }
    var thetaRad = angleDeg * Math.PI / 180;
    var radius = 1 / (2 * Math.sin(thetaRad / 2));
    var halfTotalRad = (thetaRad * count) / 2;
    var cosHalf = Math.cos(halfTotalRad);
    var sign = convex ? 1 : -1;
    var pts = [];
    for (var j = 0; j <= count; j++) {
      var a = -halfTotalRad + j * thetaRad;
      pts.push({ x: radius * Math.sin(a), y: sign * radius * (Math.cos(a) - cosHalf) });
    }
    return pts;
  }

  // Pré-visualização da curvatura no popup de edição — uma "vista de
  // cima" isolada, só de referência, com a sua própria escala (nunca a do
  // desenho do conjunto). Por ficar fora do desenho do conjunto, não
  // mexe na "Dimensão do conjunto" nem no canvas em píxeis.
  function lzRenderCurvePreview(svg, n, angleDeg, convex) {
    if (!svg) return;
    if (!(angleDeg > 1e-6)) { svg.innerHTML = ""; return; }
    var spine = lzCurveSpinePoints(n, angleDeg, convex);
    var xs = spine.map(function (p) { return p.x; });
    var ys = spine.map(function (p) { return p.y; });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var w = (maxX - minX) || 1, h = (maxY - minY) || (w * 0.2);
    var pad = Math.max(w, h) * 0.18;
    var vbW = w + pad * 2, vbH = h + pad * 2;
    var strokeW = Math.max(vbW, vbH) * 0.025;
    var d = spine.map(function (p, i) {
      return (i === 0 ? "M" : "L") + (p.x - minX + pad).toFixed(4) + "," + (p.y - minY + pad).toFixed(4);
    }).join(" ");
    var style = getComputedStyle(document.documentElement);
    var teal = style.getPropertyValue("--teal-500").trim() || "#2AA6A0";
    svg.setAttribute("viewBox", "0 0 " + vbW.toFixed(4) + " " + vbH.toFixed(4));
    svg.innerHTML = '<path d="' + d + '" fill="none" stroke="' + teal + '" stroke-width="' + strokeW.toFixed(4) + '" stroke-linecap="round" stroke-linejoin="round"/>';
  }

  function lzRenderDiagram(zones, colorMap, pm) {
    var wrap = document.getElementById("lz-diagram-wrap");
    var svg = document.getElementById("lz-diagram");
    var legend = document.getElementById("lz-diagram-legend");
    var valid = zones.filter(function (z) {
      return isFinite(z.posX) && isFinite(z.posY) && z.w > 0 && z.h > 0;
    });
    if (!valid.length) {
      wrap.style.display = "none";
      svg.innerHTML = "";
      legend.innerHTML = "";
      return null;
    }
    wrap.style.display = "block";
    // Nunca conta com a "barriga" da curva aqui — o desenho do conjunto e
    // a "Dimensão do conjunto"/canvas em píxeis (que usam este bbox) têm
    // de ficar exatamente iguais a uma zona reta com o mesmo w/h; a
    // curvatura é só uma referência visual, à parte, no popup de cada
    // zona (ver lzRenderCurvePreview), nunca mexe nestas contas.
    var minX = Math.min.apply(null, valid.map(lzLeftZona));
    var minY = Math.min.apply(null, valid.map(lzTopZona));
    var maxX = Math.max.apply(null, valid.map(function (z) { return lzLeftZona(z) + z.w; }));
    var maxY = Math.max.apply(null, valid.map(function (z) { return lzTopZona(z) + z.h; }));
    var totalW = maxX - minX, totalH = maxY - minY;
    var unit = Math.max(totalW, totalH) || 1;
    var fontSize = unit * 0.028;
    var strokeW = unit * 0.004, radius = unit * 0.006;
    // A legenda fica acima de cada zona (fora do retângulo) — dentro do
    // retângulo fica ilegível quando as zonas são pequenas ou têm gaps
    // apertados entre si. O padding de topo tem de caber a linha de texto,
    // e o da direita tem de caber a legenda mais larga (estimativa de
    // largura de texto, já que não há como medir texto real num SVG gerado
    // à parte do DOM).
    var labelGap = fontSize * 0.5;
    var padSide = unit * 0.06;
    // A legenda no desenho fica só com o nome — curta, para não colidir
    // entre zonas vizinhas apertadas. O tamanho/posição de cada uma fica
    // na coluna de detalhes ao lado (fora do desenho).
    var labels = valid.map(function (z) {
      return { z: z, text: z.name, textW: z.name.length * fontSize * 0.56, level: 0 };
    });
    var maxLabelRight = 0;
    labels.forEach(function (l) {
      maxLabelRight = Math.max(maxLabelRight, (lzLeftZona(l.z) - minX) + l.textW);
    });
    var padRight = Math.max(padSide, maxLabelRight - totalW + padSide);

    // Zonas vizinhas (mesma posição Y, ex: várias tiras lado a lado, ou Y
    // só ligeiramente diferente, ex: uma tira ao lado de um ecrã maior) têm
    // legendas mais largas do que elas próprias — sem isto ficavam coladas
    // ou sobrepostas. Deteta colisão real em 2D (não só zonas com o mesmo
    // Y exato) e empilha as que colidem em "andares" alternados por cima,
    // tal como no mapa de píxeis exportado.
    var rowH = fontSize * 1.7;
    var gapPad = unit * 0.012;
    // Em clusters apertados (ex: várias tiras estreitas lado a lado num
    // canto arredondado), empilhar TODAS as legendas em conflito fazia o
    // desenho começar com uma pilha alta e ilegível de nomes por cima do
    // canto. A partir de 3 níveis, deixa de empilhar mais e simplesmente
    // não desenha a legenda extra dessa zona no desenho — o nome continua
    // sempre disponível na coluna de detalhes ao lado (e clicável lá), só
    // deixa de repetir por cima do desenho quando já não cabe legível.
    var maxStackLevel = 2;
    var placedBoxes = [];
    labels.slice().sort(function (a, b) { return (lzLeftZona(a.z) - minX) - (lzLeftZona(b.z) - minX); }).forEach(function (l) {
      var x0 = lzLeftZona(l.z) - minX, x1 = x0 + l.textW;
      var baseY = lzTopZona(l.z) - minY;
      var lvl = 0;
      while (true) {
        var y1 = baseY - labelGap - lvl * rowH, y0 = y1 - fontSize;
        var overlaps = placedBoxes.some(function (p) {
          return x0 < p.x1 + gapPad && x1 + gapPad > p.x0 && y0 < p.y1 && y1 > p.y0;
        });
        if (!overlaps) {
          l.level = lvl;
          placedBoxes.push({ x0: x0, x1: x1, y0: y0, y1: y1 });
          break;
        }
        if (lvl >= maxStackLevel) {
          l.hidden = true;
          break;
        }
        lvl++;
      }
    });
    var maxLevel = labels.reduce(function (m, l) { return l.hidden ? m : Math.max(m, l.level); }, 0);
    var padTop = Math.max(unit * 0.06, fontSize * 1.8) + maxLevel * rowH;
    var padBottom = fontSize * 2.4;

    var style = getComputedStyle(document.documentElement);
    var ink = style.getPropertyValue("--ink").trim() || "#10181F";
    var inkFaint = style.getPropertyValue("--ink-faint").trim() || "#7C8994";
    var rose = style.getPropertyValue("--rose-500").trim() || "#D14D78";

    var vbW = totalW + padSide + padRight, vbH = totalH + padTop + padBottom;
    svg.setAttribute("viewBox", "0 0 " + vbW + " " + vbH);

    // O retângulo do conjunto todo fica marcado a rosa (= gap, sem LED) por
    // baixo; as zonas com LED desenham-se por cima, cada uma com a cor do
    // seu grupo (mesmo nome-base), "tapando" essa marca onde há ecrã real —
    // distingue de imediato o que é pixel do que é só espaço vazio, e
    // agrupa visualmente zonas relacionadas (ex: as várias tiras).
    var parts = ['<rect x="' + padSide + '" y="' + padTop + '" width="' + totalW + '" height="' + totalH + '" fill="' + rose + '" fill-opacity="0.12" stroke="' + rose + '" stroke-width="' + strokeW + '" stroke-dasharray="' + (strokeW * 2.5) + ' ' + (strokeW * 2.5) + '"/>'];
    var zoneTitle = "Clicar para saltar para esta zona na lista, ou arrastar para mover (Ctrl = movimento fino; os campos Centro X/Y ficam para o ajuste fino)";
    labels.forEach(function (l) {
      var z = l.z;
      var x = lzLeftZona(z) - minX + padSide, y = lzTopZona(z) - minY + padTop;
      var color = lzZoneColor(z, colorMap, zones);
      // A curvatura (quando ligada) é só referência, vista à parte no
      // popup de edição da zona (lzRenderCurvePreview) — no desenho do
      // conjunto todas as zonas desenham-se sempre como o retângulo reto
      // normal, curvas ou não, para nunca mexer nas contas do conjunto
      // (dimensão/canvas) nem no espaço que ocupam ali.
      parts.push('<rect data-zone-id="' + escapeXml(z.id || "") + '" x="' + x + '" y="' + y + '" width="' + z.w + '" height="' + z.h + '" fill="' + color + '" fill-opacity="0.55" stroke="' + color + '" stroke-width="' + strokeW + '" rx="' + radius + '" style="cursor:grab;"><title>' + zoneTitle + '</title></rect>');
      if (!l.hidden) {
        parts.push('<text x="' + x + '" y="' + (y - labelGap - l.level * rowH) + '" font-size="' + fontSize + '" fill="' + ink + '" text-anchor="start">' + escapeXml(l.text) + '</text>');
      }
    });

    var folgas = lzFolgasEntreZonas(valid);

    // Uma sobreposição NÃO é uma folga negativa escrita a medo: é outra coisa,
    // e quem monta tem de a ver como problema. Por isso muda de cor e de
    // palavra, em vez de aparecer como "-0,12 m" no meio das outras.
    var corAviso = style.getPropertyValue("--danger-600").trim() || "#C0392B";
    var paper = style.getPropertyValue("--paper").trim() || "#0E1418";
    // AS COTAS NÃO SE TAPAM UMAS ÀS OUTRAS.
    //
    // Reportado a olhar para seis tiras com 0,05 m entre elas: *"vês o problema
    // das etiquetas"*. E via-se — as cotas ficavam todas na mesma linha, umas
    // por cima das outras, e uma delas cortada a meio ("sobrepõe 0", sem o
    // número). Um número que não se lê inteiro é pior do que número nenhum:
    // parece uma medida e não é.
    //
    // A causa é simples e não tem volta: uma folga de 0,05 m tem 5 cm de largura
    // no desenho e o texto precisa de uns 80. Por isso não se aperta o texto --
    // empilha-se, e cada cota leva uma linha fina até à folga de que fala.
    //
    // É a mesma receita que as legendas dos NOMES já usavam aqui em cima, e a
    // mesma que as etiquetas do 3D levaram pela mesma razão.
    // E não se tapam com as LEGENDAS DOS NOMES, que se arrumam ali em cima com
    // este mesmo método. Eram dois sistemas a desviar-se cada um do seu lado,
    // cegos um ao outro: as cotas fugiam umas das outras e iam aterrar em cima
    // do "tira 4". Por isso a lista de sítios ocupados COMEÇA com as caixas dos
    // nomes já colocados (placedBoxes, sem os cantos do desenho somados).
    var alturaDaCota = fontSize * 1.25;
    var caixasDeCota = placedBoxes.map(function (p) {
      return { x0: p.x0 + padSide, x1: p.x1 + padSide, y0: p.y0 + padTop, y1: p.y1 + padTop };
    });
    folgas.forEach(function (g) {
      g._x0 = g.x0 - minX + padSide;
      g._x1 = g.x1 - minX + padSide;
      g._y = g.y - minY + padTop;
      // SOBREPOR NA FOLHA NÃO É CHOCAR NA SALA.
      //
      // Duas zonas que se cruzam aqui, mas que o 3D pôs a fundos diferentes,
      // passam uma à frente da outra -- e dizer-lhes "sobrepõe" é dar um alarme
      // a quem montou aquilo de propósito. Continua a escrever-se a medida
      // (no canvas de píxeis a sobreposição é real e conta), mas com a palavra
      // certa e sem a cor de perigo. Ver lzFundoEntre().
      g._sobrepoe = g.medida < 0 && !(g.fundo > LZ_FUNDO_QUE_SEPARA);
      g._cruza = g.medida < 0 && g.fundo > LZ_FUNDO_QUE_SEPARA;
      // "cruza 0,50 m" e mais nada. A primeira versão escrevia também o fundo
      // ("· 3,60 m de fundo") e ficava com o dobro do comprimento -- numa
      // janela estreita, com seis ou sete cotas, uma etiqueta comprida é uma
      // etiqueta que empurra as outras para cima ou sai pela borda. O número do
      // fundo não se perde: está ao lado, na linha de cada zona, que é onde se
      // vai buscar o resto dos números dela.
      g._t = g._cruza
        ? "cruza " + fmt(-g.medida, 2) + " m"
        : (g._sobrepoe ? "sobrepõe " + fmt(-g.medida, 2) + " m" : fmt(g.medida, 2) + " m");
      g._tw = g._t.length * fontSize * 0.56 + fontSize * 0.4;
      g._cx = (g._x0 + g._x1) / 2;
    });
    // Da esquerda para a direita: assim uma cota só tem de se desviar das que
    // já ficaram para trás, e o resultado é estável (o mesmo desenho dá sempre
    // o mesmo arranjo, em vez de saltar conforme a ordem das zonas).
    folgas.slice().sort(function (a, b) { return a._cx - b._cx; }).forEach(function (g) {
      var tique = fontSize * 0.5;
      var nivel = 0;
      while (nivel < 8) {
        var ty = g._y - tique - fontSize * 0.45 - nivel * alturaDaCota;
        var caixa = { x0: g._cx - g._tw / 2, x1: g._cx + g._tw / 2,
                      y0: ty - fontSize * 0.85, y1: ty + fontSize * 0.3 };
        var choca = caixasDeCota.some(function (c) {
          return caixa.x0 < c.x1 && c.x0 < caixa.x1 && caixa.y0 < c.y1 && c.y0 < caixa.y1;
        });
        if (!choca) { g._ty = ty; caixasDeCota.push(caixa); return; }
        nivel++;
      }
      // Oito andares sem lugar é um desenho onde nenhuma cota se lia -- nesse
      // caso a última fica onde calha, em vez de desaparecer sem explicação.
      // A caixa entra na lista à mesma: é por esta lista que o viewBox cresce
      // logo a seguir, e uma cota que não entrasse ficava cortada na borda --
      // que é o defeito que a arrumação existe para evitar.
      g._ty = g._y - tique - fontSize * 0.45 - 7 * alturaDaCota;
      caixasDeCota.push({ x0: g._cx - g._tw / 2, x1: g._cx + g._tw / 2,
                          y0: g._ty - fontSize * 0.85, y1: g._ty + fontSize * 0.3 });
    });

    // E O DESENHO CRESCE PARA AS RECEBER.
    //
    // Empilhar resolvia a sobreposição e criava a seguinte: as cotas dos andares
    // de cima saíam pela borda do viewBox e ficavam cortadas -- que é o mesmo
    // defeito com outra roupa (um número que não se lê inteiro). A margem de
    // cima é calculada para as legendas dos nomes e não sabe destas.
    //
    // Em vez de as apertar cá para dentro, abre-se a janela: mexer só na origem
    // e no tamanho do viewBox não desloca NADA do que já está desenhado, só
    // deixa aparecer o espaço que faltava.
    var margem = fontSize * 0.3;
    var maisAcima = 0, maisAEsquerda = 0, maisADireita = vbW;
    caixasDeCota.forEach(function (c) {
      if (c.y0 - margem < maisAcima) maisAcima = c.y0 - margem;
      if (c.x0 - margem < maisAEsquerda) maisAEsquerda = c.x0 - margem;
      if (c.x1 + margem > maisADireita) maisADireita = c.x1 + margem;
    });
    if (maisAcima < 0 || maisAEsquerda < 0 || maisADireita > vbW) {
      svg.setAttribute("viewBox", maisAEsquerda + " " + maisAcima + " " +
        (maisADireita - maisAEsquerda) + " " + (vbH - maisAcima));
    }

    folgas.forEach(function (g) {
      var cor = g._sobrepoe ? corAviso : rose;
      var tique = fontSize * 0.5;
      // Linha de cota com tiques nas pontas, como numa folha de desenho.
      parts.push('<path d="M' + g._x0 + ' ' + (g._y - tique) + 'V' + (g._y + tique) +
        'M' + g._x0 + ' ' + g._y + 'H' + g._x1 +
        'M' + g._x1 + ' ' + (g._y - tique) + 'V' + (g._y + tique) +
        '" stroke="' + cor + '" stroke-width="' + strokeW + '" fill="none"/>');
      // A linha fina que liga o número à folga de que ele fala. Sem ela, uma
      // cota empilhada três andares acima podia ser de qualquer uma das folgas
      // ao lado -- e adivinhar qual é qual foi exactamente a queixa que deu
      // origem às etiquetas com nome no 3D.
      var topoDaCota = g._ty + fontSize * 0.3;
      if (topoDaCota < g._y - tique - fontSize * 0.1) {
        parts.push('<path d="M' + g._cx + ' ' + (g._y - tique) + 'V' + topoDaCota +
          '" stroke="' + cor + '" stroke-width="' + (strokeW * 0.6) +
          '" stroke-dasharray="' + (strokeW * 2) + ' ' + (strokeW * 2) + '" fill="none"/>');
      }
      // O texto leva uma placa por baixo: uma folga estreita tem o número mais
      // largo do que ela, e sem isto ele ficava por cima do ecrã do lado, na
      // cor dele, ilegível.
      parts.push('<rect x="' + (g._cx - g._tw / 2) + '" y="' + (g._ty - fontSize * 0.85) +
        '" width="' + g._tw + '" height="' + (fontSize * 1.15) +
        '" fill="' + paper + '" fill-opacity="0.92" rx="' + (fontSize * 0.2) + '"/>');
      parts.push('<text x="' + g._cx + '" y="' + g._ty + '" font-size="' + (fontSize * 0.85) +
        '" fill="' + cor + '" text-anchor="middle">' + escapeXml(g._t) + '</text>');
    });

    // Legenda de rodapé com o tamanho total do conjunto — dá para ver de
    // imediato sem ter de olhar para os cartões de resultado ao lado.
    var captionText = "Conjunto: " + fmt(totalW, 2) + "×" + fmt(totalH, 2) + "m" +
      (pm ? " — canvas: " + fmtInt(pm.canvasW) + "×" + fmtInt(pm.canvasH) + "px" + (pm.mixedPitch ? " (aprox.)" : "") : "");
    parts.push('<text x="' + padSide + '" y="' + (padTop + totalH + padBottom * 0.62) + '" font-size="' + (fontSize * 0.9) + '" fill="' + inkFaint + '" text-anchor="start">' + escapeXml(captionText) + '</text>');

    svg.innerHTML = parts.join("");

    var groupNames = [];
    Object.keys(colorMap).forEach(function (key) { if (valid.some(function (z) { return lzColorKey(z, zones) === key; })) groupNames.push(key); });
    legend.innerHTML = groupNames.map(function (key) {
      return '<span><span style="display:inline-block; width:10px; height:10px; border-radius:2px; background:' + colorMap[key] + '; opacity:0.75; margin-right:5px; vertical-align:-1px;"></span>' + escapeXml(key) + '</span>';
    }).join("") +
      '<span><span style="display:inline-block; width:10px; height:10px; border-radius:2px; background:' + rose + '; opacity:0.3; border:1px dashed ' + rose + '; margin-right:5px; vertical-align:-1px;"></span>gap (sem LED)</span>' +
      // A palavra explica-se aqui, uma vez, e só quando existe no desenho --
      // em vez de cada etiqueta carregar a explicação às costas.
      (folgas.some(function (g) { return g._cruza; })
        ? '<span><b>cruza</b> = sobrepõem-se nesta folha (e no canvas de píxeis), mas na sala ' +
          'estão a fundos diferentes — o fundo de cada uma está ao lado</span>'
        : "");

    // Coluna de detalhes ao lado do desenho — ordenada como a lista (mais à
    // esquerda primeiro), com a informação toda que antes ia na legenda do
    // desenho (tamanho e ponto de início/fim em metros).
    var details = document.getElementById("lz-diagram-details");
    details.innerHTML = valid.slice().sort(function (a, b) { return a.posX - b.posX || a.posY - b.posY; }).map(function (z) {
      var left = lzLeftZona(z), top = lzTopZona(z);
      var meta = fmt(z.w, 2) + "×" + fmt(z.h, 2) + "m — " + lzTextoRes(z) + " — centro X:" + fmt(z.posX, 2) + " Y:" + fmt(z.posY, 2) +
        "m — limites X:" + fmt(left, 2) + "→" + fmt(left + z.w, 2) + ", Y:" + fmt(top, 2) + "→" + fmt(top + z.h, 2) + "m";
      // ONDE ELA FICOU NA SALA, quando veio do 3D.
      //
      // Estes números atravessam a ponte desde sempre (`preview3d`) e não se
      // viam aqui em lado nenhum: quem arrumou nove zonas no 3D voltava a esta
      // folha e encontrava só a planta chata, sem o fundo nem a rotação que
      // tinha acabado de dar a cada uma. Só se escreve o que foi mexido -- uma
      // zona encostada à parede e direita não tem nada a acrescentar.
      var p3 = z.preview3d;
      if (p3) {
        var noEspaco = [];
        if (Math.abs(parseFloat(p3.dz) || 0) >= 0.01) noEspaco.push("fundo " + fmt(parseFloat(p3.dz), 2) + " m");
        if (Math.abs(parseFloat(p3.dy) || 0) >= 0.01) noEspaco.push("altura " + fmt(parseFloat(p3.dy), 2) + " m");
        if (Math.abs(parseFloat(p3.dx) || 0) >= 0.01) noEspaco.push("↔ " + fmt(parseFloat(p3.dx), 2) + " m");
        if (Math.abs(parseFloat(p3.rot) || 0) >= 0.5) noEspaco.push("rodada " + fmt(parseFloat(p3.rot), 0) + "°");
        if (noEspaco.length) meta += " — no 3D: " + noEspaco.join(", ");
      }
      return '<div class="lz-detail-row" data-zone-id="' + escapeXml(z.id || "") + '">' +
        '<span class="lz-detail-dot" style="background:' + lzZoneColor(z, colorMap, zones) + ';"></span>' +
        '<div><div class="lz-detail-name">' + escapeXml(z.name) + '</div><div class="lz-detail-meta">' + escapeXml(meta) + '</div></div>' +
        '</div>';
    }).join("");

    return { w: totalW, h: totalH };
  }

  // Converte as zonas (posição/tamanho em metros, cada uma com o seu
  // próprio pitch) para um único canvas em píxeis, para exportar para
  // media server. Pitches diferentes entre zonas não têm conversão exata
  // (um metro físico corresponde a nº de píxeis diferente consoante o
  // pitch) — usa-se a zona marcada como "Ref." como referência; sem
  // nenhuma marcada, cai para a zona mais alta em metros (desempate pela
  // maior área, se houver empate na altura).
  // Importante marcar manualmente num setup com pitches misturados: a
  // referência automática muda sozinha ao adicionar/remover zonas, o que
  // recalcula (e desalinha) os píxeis de todas as outras.
  // Como se descreve uma zona numa linha de texto. Havia quatro versões
  // desta frase espalhadas (lista do desenho, resumo do Ecrã Complexo,
  // detalhe do Projeto, resumo do Projeto) e todas escreviam "0×0 tiles" e
  // "0×0 px" para uma TV -- reportado a ver o relatório. Passa a ser um
  // sítio só: uma zona sem tiles não fala de tiles, e píxeis que não se
  // sabem dizem-no por palavras.
  function lzTextoTiles(z) {
    return (z.numTiles > 0) ? (z.mx + "×" + z.my + " tiles (" + fmtInt(z.numTiles) + ")") : null;
  }
  function lzTextoRes(z) {
    return (z.totalPx > 0 && z.totalPy > 0)
      ? (fmtInt(z.totalPx) + "×" + fmtInt(z.totalPy) + " px")
      : "píxeis não conhecidos";
  }
  window.lzTextoTiles = lzTextoTiles;
  window.lzTextoRes = lzTextoRes;

  // Só entram zonas de LED, e isso é dito aqui à letra em vez de ficar a
  // depender do "totalPx > 0" de baixo: enquanto as zonas de delay tinham
  // 0 px ficavam de fora por acidente, e no dia em que passaram a trazer a
  // resolução do catálogo entrariam caladas -- a inflar o canvas que sai
  // daqui para o Sinal & Data Rate, para o Media Server e para o número de
  // processadores de LED do Projeto. Uma TV de delay e um projetor são
  // SAÍDAS PRÓPRIAS, cada uma com a sua resolução nativa (mostradas à
  // parte, ver "saídas de delay" nos totais); não são uma região do canvas
  // que o processador de LED tem de desenhar.
  function lzComputePixelMap(zones) {
    var valid = zones.filter(function (z) {
      return (z.tipo || "led") === "led" &&
        isFinite(z.posX) && isFinite(z.posY) && z.w > 0 && z.h > 0 && z.totalPx > 0 && z.totalPy > 0;
    });
    if (!valid.length) return null;
    valid.forEach(function (z) {
      z.pitchX = (z.w * 1000) / z.totalPx;
      z.pitchY = (z.h * 1000) / z.totalPy;
    });
    var pinnedRef = valid.filter(function (z) { return z.isRef; })[0];
    var ref = pinnedRef || valid.reduce(function (a, b) {
      if (b.h !== a.h) return b.h > a.h ? b : a;
      return (b.w * b.h) > (a.w * a.h) ? b : a;
    });
    var refPitch = (ref.pitchX + ref.pitchY) / 2;
    var mixedPitch = valid.some(function (z) { return Math.abs((z.pitchX + z.pitchY) / 2 - refPitch) > 0.05; });

    var minX = Math.min.apply(null, valid.map(lzLeftZona));
    var minY = Math.min.apply(null, valid.map(lzTopZona));
    valid.forEach(function (z) {
      z.pxX = Math.round(((lzLeftZona(z) - minX) * 1000) / refPitch);
      z.pxY = Math.round(((lzTopZona(z) - minY) * 1000) / refPitch);
      z.pxW = Math.max(1, Math.round((z.w * 1000) / refPitch));
      z.pxH = Math.max(1, Math.round((z.h * 1000) / refPitch));
    });
    // Arredonda sempre para cima ao par seguinte — mesma regra já usada no
    // Blend, a maioria dos processadores/media servers exige resolução
    // final par (nunca ímpar).
    var canvasW = roundUpEven(Math.max.apply(null, valid.map(function (z) { return z.pxX + z.pxW; })));
    var canvasH = roundUpEven(Math.max.apply(null, valid.map(function (z) { return z.pxY + z.pxH; })));
    // "Sem gaps": quanto ocuparia o canvas se as zonas estivessem
    // encostadas umas às outras, sem o espaço vazio entre elas — útil para
    // o processo/sinal (menos píxeis a processar), em vez do canvas com
    // gaps (usado para gerar uma máscara completa para o grafismo). Não há
    // um valor de "gap" guardado à parte, por isso empacota-se tudo lado a
    // lado ao longo do eixo dominante do conjunto (o mesmo critério usado
    // no Blend para repartir por várias ligações): se o conjunto é mais
    // largo que alto, soma-se a largura de cada zona lado a lado e a
    // altura fica a da zona mais alta; se é mais alto que largo, o
    // inverso. Não é um reempacotamento 2D real (não tenta otimizar grelhas
    // irregulares) — é a mesma lógica simples "tudo numa fila".
    var splitWidthNoGaps = canvasW >= canvasH;
    var canvasWNoGaps, canvasHNoGaps;
    if (splitWidthNoGaps) {
      canvasWNoGaps = roundUpEven(valid.reduce(function (s, z) { return s + z.pxW; }, 0));
      canvasHNoGaps = roundUpEven(Math.max.apply(null, valid.map(function (z) { return z.pxH; })));
    } else {
      canvasHNoGaps = roundUpEven(valid.reduce(function (s, z) { return s + z.pxH; }, 0));
      canvasWNoGaps = roundUpEven(Math.max.apply(null, valid.map(function (z) { return z.pxW; })));
    }
    return { zones: valid, canvasW: canvasW, canvasH: canvasH, canvasWNoGaps: canvasWNoGaps, canvasHNoGaps: canvasHNoGaps, refPitch: refPitch, refName: ref.name, mixedPitch: mixedPitch, refPinned: !!pinnedRef };
  }

  // Qual canvas os atalhos "↙ Ecrã Complexo" (Sinal & Data Rate, Projeto,
  // Media Server) devem usar — com gaps (por omissão, igual a sempre) ou
  // sem gaps (menos píxeis, para não sobrecarregar o processo). Persiste
  // entre sessões e entre esta página e o ecra-complexo.html standalone,
  // tal como as próprias zonas. O Grafismo px↔cm não usa isto — usa sempre
  // pm.canvasW/canvasH diretamente, para gerar a máscara completa (com
  // gaps) a entregar ao grafismo, independentemente desta escolha.
  var LZ_CANVAS_MODE_KEY = "calculadores-canvas-mode";
  var lzCanvasMode = "gaps";
  (function () {
    try {
      if (localStorage.getItem(LZ_CANVAS_MODE_KEY) === "nogaps") lzCanvasMode = "nogaps";
    } catch (e) {}
  })();
  function lzSetCanvasMode(mode) {
    lzCanvasMode = mode === "nogaps" ? "nogaps" : "gaps";
    try { localStorage.setItem(LZ_CANVAS_MODE_KEY, lzCanvasMode); } catch (e) {}
  }
  function lzSelectedCanvas(pm) {
    if (!pm) return null;
    return lzCanvasMode === "nogaps"
      ? { w: pm.canvasWNoGaps, h: pm.canvasHNoGaps }
      : { w: pm.canvasW, h: pm.canvasH };
  }

  // DSM — monitores de confiança no palco. Ao contrário das zonas, isto não
  // é um ecrã LED nem faz parte do conjunto: é só uma quantidade + tamanho
  // guardado uma vez por projeto (não por zona), tal como o modo de canvas
  // acima. Persiste entre esta página e ecra-complexo.html da mesma forma.
  // Um monitor ou TV a sério vende-se pela diagonal (polegadas), não por
  // largura x altura — é o número que está na ficha técnica e na fatura.
  // 16:9 é o formato de qualquer ecrã de confiança/consumo à venda hoje
  // (a Pitágoras: largura = D*16/raiz(16²+9²), altura = D*9/raiz(16²+9²)),
  // por isso converte-se sempre nesse formato; quem tiver um caso a sério
  // fora do 16:9 continua a poder escrever a largura/altura à mão por
  // cima do que isto calculou.
  function lzMedidasDePolegadas16x9(polegadas) {
    var d = parseFloat(polegadas);
    if (!(d > 0)) return null;
    var dM = d * 0.0254;
    var diagonalUnidades = Math.sqrt(16 * 16 + 9 * 9);
    return { w: (dM * 16 / diagonalUnidades), h: (dM * 9 / diagonalUnidades) };
  }

  var LZ_DSM_KEY = "calculadores-dsm-v1";
  var lzDsmN = 0, lzDsmW = 0.6, lzDsmH = 0.4;
  // Preenchido pelo bloco abaixo — permite ao importador do Preview repor os
  // DSM sem duplicar a leitura/escrita destes três campos.
  var lzAplicarDsm = function () {};
  // O DSM guardado só volta quando alguém o pedir — ver lzRestoreFromStorage().
  var lzRestaurarDsm = function () {};
  (function () {
    var nEl = document.getElementById("lz-dsm-n");
    var wEl = document.getElementById("lz-dsm-w");
    var hEl = document.getElementById("lz-dsm-h");
    var polEl = document.getElementById("lz-dsm-pol");
    if (!nEl || !wEl || !hEl) return;
    // O DSM NÃO SE REPÕE SOZINHO AO ARRANCAR.
    //
    // Reportado a olhar para um projeto onde nunca tinha sido posto nenhum:
    // *"Dsm???"*. E a causa não era conta nenhuma -- era um desencontro de
    // regras dentro da própria app. A calculadora abre limpa de propósito
    // (não chama lzRestoreFromStorage(), para nenhum valor de arranque se
    // confundir com o do projeto que se vai fazer), mas este bloco lia a sua
    // chave à parte SEM passar por essa porta. As zonas abriam vazias e o DSM
    // abria com o do dia anterior -- e à primeira ida ao 3D lá ia ele junto.
    //
    // O texto da própria aba já dizia o que devia ser: "guardados uma vez
    // para o PROJETO todo". Estava guardado para a app toda.
    //
    // Agora a leitura vive aqui dentro e só corre quando a página a pede.
    // Quem a pede é o ecra-complexo.html, que é a bancada de trabalho e
    // repõe também as zonas: arranjar o arranque da calculadora não pode
    // passar a limpar a mesa a quem está a meio de um conjunto ali.
    lzRestaurarDsm = function () {
      try {
        var raw = localStorage.getItem(LZ_DSM_KEY);
        if (!raw) return;
        var data = JSON.parse(raw);
        if (!data || typeof data !== "object") return;
        if (data.n != null) lzDsmN = parseInt(data.n, 10) || 0;
        if (data.w != null) lzDsmW = parseFloat(data.w) || 0.6;
        if (data.h != null) lzDsmH = parseFloat(data.h) || 0.4;
        nEl.value = lzDsmN;
        wEl.value = lzDsmW;
        hEl.value = lzDsmH;
      } catch (e) {}
    };
    nEl.value = lzDsmN;
    wEl.value = lzDsmW;
    hEl.value = lzDsmH;
    function lzSaveDsm() {
      lzDsmN = Math.max(0, parseInt(nEl.value, 10) || 0);
      lzDsmW = parseFloat(wEl.value) || 0;
      lzDsmH = parseFloat(hEl.value) || 0;
      try { localStorage.setItem(LZ_DSM_KEY, JSON.stringify({ n: lzDsmN, w: lzDsmW, h: lzDsmH })); } catch (e) {}
      lzGuardarParaPreview();
    }
    [nEl, wEl, hEl].forEach(function (el) { el.addEventListener("input", lzSaveDsm); });
    if (polEl) {
      polEl.addEventListener("input", function () {
        var medidas = lzMedidasDePolegadas16x9(polEl.value);
        if (!medidas) return;
        wEl.value = medidas.w.toFixed(3);
        hEl.value = medidas.h.toFixed(3);
        lzSaveDsm();
      });
    }
    lzAplicarDsm = function (dsm) {
      if (!dsm || typeof dsm !== "object") return;
      if (dsm.n != null) nEl.value = Math.max(0, parseInt(dsm.n, 10) || 0);
      if (dsm.w != null) wEl.value = parseFloat(dsm.w) || 0;
      if (dsm.h != null) hEl.value = parseFloat(dsm.h) || 0;
      // O que vem do Preview é sempre largura/altura (não sabe de
      // polegadas) — limpa-se o campo de polegadas para não ficar a
      // mostrar um valor que já não corresponde ao que está nos outros
      // dois, em vez de inventar uma diagonal que ninguém escreveu.
      if (polEl) polEl.value = "";
      lzSaveDsm();
    };
    // Exposto para a aba Projeto poder criar DSM a sério a partir do
    // campo "Ecrãs DSM (monitores de palco)" -- pedido direto: "estou a
    // meter DSM no projeto e não aparecem no 3D, apenas se for ao ecrã
    // complexo". Mesma função já usada quando um DSM chega do Preview,
    // reaproveitada tal e qual (n/w/h — nunca inventa w/h quando não vêm,
    // ver comentário acima).
    window.lzAplicarDsm = lzAplicarDsm;
  })();

  function lzCanvasScale(pm) {
    var MAX_DIM = 4000;
    var longest = Math.max(pm.canvasW, pm.canvasH);
    return longest > MAX_DIM ? MAX_DIM / longest : 1;
  }

  function lzExportPixelMapPNG() {
    var pm = lzLastTotals && lzLastTotals.zones ? lzComputePixelMap(lzLastTotals.zones) : null;
    if (!pm) { showToast("Preenche pelo menos uma zona com modelo/resolução válidos primeiro."); return; }
    var colorMap = (lzLastTotals && lzLastTotals.colorMap) || lzGroupColorMap(pm.zones);
    var scale = lzCanvasScale(pm);
    var baseW = Math.max(1, Math.round(pm.canvasW * scale)), baseH = Math.max(1, Math.round(pm.canvasH * scale));

    // Tamanho de letra com limites absolutos — canvas muito compridos e
    // baixos (ex: várias tiras largas e pouco altas) davam letra minúscula
    // se calculada só a partir da altura, e a legenda geral colava-se à
    // legenda da primeira zona. Usa a média geométrica de W×H como
    // referência de escala, com mínimo e máximo fixos.
    var sizeRef = Math.sqrt(baseW * baseH);
    var fontPx = Math.max(14, Math.min(26, Math.round(sizeRef * 0.018)));
    var labelFont = fontPx + "px sans-serif";
    var captionFontPx = Math.max(13, Math.round(fontPx * 0.85));
    var captionFont = captionFontPx + "px sans-serif";

    var measureCtx = document.createElement("canvas").getContext("2d");
    measureCtx.font = labelFont;
    var labels = pm.zones.map(function (z) {
      var text = z.name + " — " + z.pxW + "×" + z.pxH + "px @ (" + z.pxX + "," + z.pxY + ")";
      return { z: z, text: text, textW: measureCtx.measureText(text).width, level: 0 };
    });
    var maxRight = 0;
    labels.forEach(function (l) {
      maxRight = Math.max(maxRight, l.z.pxX * scale + l.textW);
    });
    var extraRight = Math.max(0, Math.ceil(maxRight - baseW) + 10);

    // Zonas vizinhas na mesma linha (ex: várias tiras lado a lado) têm
    // legendas mais largas do que elas próprias — sem isto, ficavam coladas
    // umas às outras. Empilha as que colidem em "andares" alternados por
    // cima da própria zona, dentro do mesmo grupo (zonas com o mesmo Y).
    var padX = 5, padY = 3, rowGap = 4;
    var rowH = fontPx + padY * 2 + rowGap;
    var groups = {};
    labels.forEach(function (l) { (groups[l.z.pxY] = groups[l.z.pxY] || []).push(l); });
    Object.keys(groups).forEach(function (key) {
      var group = groups[key].sort(function (a, b) { return a.z.pxX - b.z.pxX; });
      var levelRightEdge = [];
      group.forEach(function (l) {
        var x = l.z.pxX * scale;
        var lvl = 0;
        while (levelRightEdge[lvl] !== undefined && x < levelRightEdge[lvl] + 10) lvl++;
        l.level = lvl;
        levelRightEdge[lvl] = x + l.textW + padX * 2;
      });
    });
    var maxLevel = labels.reduce(function (m, l) { return Math.max(m, l.level); }, 0);

    var canvasResLabel = "Canvas: " + pm.canvasW + "×" + pm.canvasH + "px" +
      " — pitch de referência: " + fmt(pm.refPitch, 2) + "mm (\"" + pm.refName + "\"" + (pm.refPinned ? ", marcada" : ", automática — mais alta") + ")" +
      (pm.mixedPitch ? " — pitches diferentes, aproximado" : "") +
      (scale < 1 ? " — imagem reduzida " + fmt(scale * 100, 0) + "%, valores nas legendas são os reais" : "");

    // Faixas de cabeçalho/rodapé em fundo próprio, bem separadas da área do
    // canvas — a legenda geral deixa de disputar espaço com a legenda da
    // primeira zona. A resolução repete-se no rodapé para não ter de subir
    // a imagem toda para a conferir.
    var bandH = Math.round(captionFontPx * 2.4);
    var labelGap = Math.round(fontPx * 1.5);
    var offsetTop = bandH + labelGap + maxLevel * rowH;

    var cw = baseW + extraRight, ch = offsetTop + baseH + bandH;
    var canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0B1116";
    ctx.fillRect(0, 0, cw, ch);

    ctx.fillStyle = "#182028";
    ctx.fillRect(0, 0, cw, bandH);
    ctx.fillRect(0, ch - bandH, cw, bandH);
    ctx.fillStyle = "#D7E0E6";
    ctx.font = captionFont;
    ctx.textBaseline = "middle";
    ctx.fillText(canvasResLabel, 12, bandH / 2);
    ctx.fillText(canvasResLabel, 12, ch - bandH / 2);

    // Marca o canvas todo a rosa (= gap, sem LED) por baixo; as zonas
    // desenham-se por cima com a cor do seu grupo, "tapando" essa marca onde
    // há ecrã real — distingue de imediato pixel real de espaço vazio, e
    // agrupa visualmente zonas relacionadas.
    ctx.fillStyle = "rgba(209,77,120,0.14)";
    ctx.fillRect(0, offsetTop, baseW, baseH);
    ctx.strokeStyle = "rgba(209,77,120,0.6)";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = Math.max(1, Math.round(Math.min(baseW, baseH) * 0.0025));
    ctx.strokeRect(0, offsetTop, baseW, baseH);
    ctx.setLineDash([]);

    ctx.font = labelFont;
    ctx.textBaseline = "bottom";
    labels.forEach(function (l) {
      var z = l.z;
      var x = z.pxX * scale, y = z.pxY * scale + offsetTop, w = z.pxW * scale, h = z.pxH * scale;
      var color = lzZoneColor(z, colorMap, pm.zones) || "#159187";
      ctx.fillStyle = lzHexToRgba(color, 0.6);
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, Math.round(Math.min(baseW, baseH) * 0.0025));
      ctx.strokeRect(x, y, w, h);

      // Legenda com fundo próprio — fica legível mesmo em cima de outra
      // zona/gap. Zonas vizinhas com legendas coladas sobem para o andar
      // seguinte (l.level), calculado acima por grupo.
      var labelBaselineY = y - 6 - l.level * rowH;
      ctx.fillStyle = "rgba(8,12,16,0.82)";
      ctx.fillRect(x - padX, labelBaselineY - fontPx - padY, l.textW + padX * 2, fontPx + padY * 2);
      ctx.fillStyle = "#E7EDF2";
      ctx.fillText(l.text, x, labelBaselineY);
    });

    canvas.toBlob(function (blob) {
      if (blob) saveOrShareBlob("mapa-pixeis-" + Date.now() + ".png", blob);
    }, "image/png");
  }

  function lzExportMaskPNG() {
    var pm = lzLastTotals && lzLastTotals.zones ? lzComputePixelMap(lzLastTotals.zones) : null;
    if (!pm) { showToast("Preenche pelo menos uma zona com modelo/resolução válidos primeiro."); return; }
    var scale = lzCanvasScale(pm);
    var cw = Math.max(1, Math.round(pm.canvasW * scale)), ch = Math.max(1, Math.round(pm.canvasH * scale));
    var canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = "#FFFFFF";
    pm.zones.forEach(function (z) {
      ctx.fillRect(z.pxX * scale, z.pxY * scale, z.pxW * scale, z.pxH * scale);
    });
    canvas.toBlob(function (blob) {
      if (blob) saveOrShareBlob("mascara-" + Date.now() + ".png", blob);
    }, "image/png");
  }

  // "Ver em 3D" só existe em index.html — ecra-complexo.html não o tem.
  // getElementById devolve null nessa página, e um addEventListener direto
  // num null rebentava aqui (TypeError), interrompendo toda a
  // inicialização a partir daqui (undo stack, restauro do localStorage),
  // por isso os três ficam protegidos por segurança e consistência.
  var lzExportMapBtn = document.getElementById("lz-export-map");
  if (lzExportMapBtn) lzExportMapBtn.addEventListener("click", lzExportPixelMapPNG);
  var lzExportMaskBtn = document.getElementById("lz-export-mask");
  if (lzExportMaskBtn) lzExportMaskBtn.addEventListener("click", lzExportMaskPNG);
  var lzVer3dBtn = document.getElementById("lz-ver-3d");
  if (lzVer3dBtn) lzVer3dBtn.addEventListener("click", lzAbrirPreview);

  // As zonas ficam gravadas no localStorage a cada alteração e restauradas
  // ao abrir a app — um refresh acidental (ou o telemóvel a recarregar a
  // PWA em segundo plano) já não apaga um setup complexo de várias zonas,
  // que demora a voltar a preencher à mão.
  // Desfazer/refazer — pilha de snapshots completos da lista de zonas
  // (mesmo formato usado para gravar/restaurar). lzPushUndo() é chamado
  // antes de cada ação que muda a lista (remover, aplicar/atualizar
  // réplicas, mover em bloco, arrastar, adicionar, limpar) — nunca a cada
  // tecla premida a editar um campo, senão o undo ficava granular demais.
  var LZ_UNDO_MAX = 30;
  var lzUndoStack = [];
  var lzRedoStack = [];
  function lzPushUndo() {
    lzUndoStack.push(JSON.stringify(lzSerializeZones()));
    if (lzUndoStack.length > LZ_UNDO_MAX) lzUndoStack.shift();
    lzRedoStack.length = 0;
    lzUpdateUndoRedoButtons();
  }
  function lzApplyZonesSnapshot(data) {
    lzList.innerHTML = "";
    data.forEach(function (opts) { lzAddZone(opts.name, opts, false); });
    calcLedZones();
  }
  function lzUndo() {
    if (!lzUndoStack.length) return;
    lzRedoStack.push(JSON.stringify(lzSerializeZones()));
    lzApplyZonesSnapshot(JSON.parse(lzUndoStack.pop()));
    lzUpdateUndoRedoButtons();
    showToast("Ação desfeita.");
  }
  function lzRedo() {
    if (!lzRedoStack.length) return;
    lzUndoStack.push(JSON.stringify(lzSerializeZones()));
    lzApplyZonesSnapshot(JSON.parse(lzRedoStack.pop()));
    lzUpdateUndoRedoButtons();
    showToast("Ação refeita.");
  }
  function lzUpdateUndoRedoButtons() {
    document.querySelectorAll(".lz-undo").forEach(function (b) { b.disabled = !lzUndoStack.length; });
    document.querySelectorAll(".lz-redo").forEach(function (b) { b.disabled = !lzRedoStack.length; });
  }
  document.querySelectorAll(".lz-undo").forEach(function (b) { b.addEventListener("click", lzUndo); });
  document.querySelectorAll(".lz-redo").forEach(function (b) { b.addEventListener("click", lzRedo); });
  // Ctrl+Z / Cmd+Z e Ctrl+Y / Ctrl+Shift+Z em qualquer lado da página —
  // exceto a escrever num campo de texto, onde o undo nativo do browser
  // (desfazer caracteres) continua a fazer mais sentido.
  document.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var key = e.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    // Só atua se a secção de zonas estiver mesmo visível — em index.html
    // as abas ficam todas no DOM ao mesmo tempo, só escondidas, por isso
    // sem isto o atalho disparava mesmo com outra aba (ex: Blend) aberta.
    if (!lzList.offsetParent) return;
    var t = e.target;
    var isEditable = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    if (isEditable) return;
    if (key === "y" || (key === "z" && e.shiftKey)) { e.preventDefault(); lzRedo(); }
    else if (key === "z") { e.preventDefault(); lzUndo(); }
  });

  var LZ_STORAGE_KEY = "calculadores-zonas-v1";
  function lzSerializeZones() {
    return Array.from(lzList.querySelectorAll(".card")).map(function (card) {
      var opts = lzOptsFromCard(card);
      opts.name = card.querySelector(".lz-name").value;
      opts.zid = card.dataset.zoneId || null;
      opts.origem = card.dataset.origemTv === "1" ? "tv" : (card.dataset.origemLed === "1" ? "led" : null);
      opts.posX = card.querySelector(".lz-posx").value;
      opts.posY = card.querySelector(".lz-posy").value;
      opts.ref = card.querySelector(".lz-ref").checked;
      opts.colorOverride = card.dataset.colorOverride || null;
      opts.preview3d = lzPreview3dDoCard(card);
      return opts;
    });
  }
  // ENQUANTO SE RECEBE, NÃO SE ESCREVE.
  //
  // Sem isto há perda de dados a sério, e foi medida: a janela A acrescenta a
  // zona 1, a B recebe-a e regrava-a, esse eco chega a A -- que entretanto já
  // ia na zona 2 -- e A apaga a zona 2 para ficar igual ao eco. Desaparecia
  // trabalho acabado de escrever, em silêncio, por a app estar a falar
  // sozinha. Quem recebe é um espelho: mostra, e cala-se.
  var lzAReceberDeOutraJanela = false;

  function lzSaveToStorage() {
    if (lzAReceberDeOutraJanela) return;
    try {
      var data = lzSerializeZones();
      if (data.length) localStorage.setItem(LZ_STORAGE_KEY, JSON.stringify(data));
      else localStorage.removeItem(LZ_STORAGE_KEY);
    } catch (e) {}
  }
  function lzRestoreFromStorage() {
    // O DSM vem PRIMEIRO, e fora dos "return" que se seguem: uma bancada onde
    // só foram postos monitores de palco, sem zona nenhuma guardada, saía
    // daqui pela porta do `if (!raw) return` e perdia-os. A porta é a mesma
    // para as duas coisas -- quem a abre quer o que lá deixou, todo.
    lzRestaurarDsm();
    var raw;
    try { raw = localStorage.getItem(LZ_STORAGE_KEY); } catch (e) { return; }
    if (!raw) return;
    var data;
    try { data = JSON.parse(raw); } catch (e) { return; }
    if (!Array.isArray(data) || !data.length) return;
    data.forEach(function (opts) { lzAddZone(opts.name, opts, false); });
  }

  /**
   * AS DUAS JANELAS SÃO A MESMA LISTA.
   *
   * Reportado a trabalhar com as duas abertas: *"como adiciono ao projeto
   * daqui, que não está a desenhar dentro da calculadora no complexo"*. E
   * estava certo: a página solta (ecra-complexo.html) e a aba Ecrã Complexo
   * dos Calculadores GUARDAM na mesma chave — nada se perdia — mas a janela
   * que não fez a mudança nunca ia lá buscar. Quem construísse o conjunto na
   * janela solta via a calculadora do lado vazia, sem nada que o explicasse,
   * e tinha de recarregar para as zonas aparecerem.
   *
   * O `storage` só dispara nas OUTRAS janelas, nunca na que escreveu — que é
   * exactamente quem precisa de ser avisado.
   */
  function lzOuvirOutraJanela() {
    window.addEventListener("storage", function (e) {
      if (e.key !== LZ_STORAGE_KEY) return;
      // Só re-lê se o que chegou for DIFERENTE do que esta janela já tem.
      // Sem esta guarda, cada re-leitura voltava a gravar, a gravação
      // acordava a outra janela, e as duas empurravam-se uma à outra sem fim.
      var aqui;
      try { aqui = JSON.stringify(lzSerializeZones()); } catch (err) { return; }
      if ((e.newValue || "") === aqui) return;
      lzAReceberDeOutraJanela = true;
      try {
        lzList.innerHTML = "";
        // Sem valor nenhum quer dizer que a outra janela limpou as zonas, e
        // limpar é uma decisão tão válida como acrescentar: fica igual a ela.
        if (e.newValue) {
          var data;
          try { data = JSON.parse(e.newValue); } catch (err) { data = null; }
          if (Array.isArray(data)) data.forEach(function (opts) { lzAddZone(opts.name, opts, false); });
        }
        calcLedZones();
      } finally {
        // No `finally` de propósito: se o re-desenho rebentar a meio, a trava
        // tem de cair na mesma — senão esta janela ficava para sempre sem
        // gravar nada, e isso não se via até se perder um projeto.
        lzAReceberDeOutraJanela = false;
      }
      // NUNCA EM SILÊNCIO. Esta app abre limpa de propósito — foi pedido
      // assim, para nada da sessão anterior voltar sozinho. Zonas que
      // aparecem do nada seriam exactamente isso outra vez, e não se
      // distinguiriam de um defeito. Isto é diferente (é uma edição a
      // acontecer AGORA na outra janela), e por isso diz-se que aconteceu.
      if (typeof showToast === "function") {
        var quantas = lzList.querySelectorAll(".card").length;
        // Partido nos sítios onde leva o número: o motor de tradução troca
        // trechos, e um trecho com um número lá dentro nunca bate certo.
        showToast(quantas
          ? "As zonas mudaram na outra janela — esta lista acompanhou (" + quantas + " zonas)."
          : "A outra janela limpou as zonas — esta lista acompanhou.");
      }
    });
  }

  // ALIMENTAÇÃO EM SÉRIE + CONSUMO POR BRILHO dos totais (js/corrente-serie.js).
  // Só ACRESCENTA ao que já se calcula: cada zona LED com «Corrente máx. de
  // saída» preenchida entra na conta; as outras não contam e diz-se quais.
  // O dimensionamento fica pelo máximo; a tabela por brilho é só estimativa.
  var lzAlimEl = null;
  function lzMontarAlimentacao() {
    var cs = window.correnteSerie;
    if (!cs) return;
    var ancora = document.getElementById("lz-out-amp");
    var readout = ancora && ancora.closest(".readout");
    if (!readout) return;
    lzAlimEl = document.createElement("div");
    lzAlimEl.id = "lz-alim";
    lzAlimEl.innerHTML = '<div id="lz-alim-params" style="margin-top:12px;"></div><div id="lz-alim-res"></div>';
    readout.parentNode.insertBefore(lzAlimEl, readout.nextSibling);
    cs.montarParametros(document.getElementById("lz-alim-params"), "lz");
    cs.aoMudar(function () { calcLedZones(); });
  }
  lzMontarAlimentacao();

  // Devolve as linhas de texto do relatório e escreve o resultado no ecrã.
  function lzAlimentacao(zonasLed, totalAmp, pesoDesconhecido) {
    var cs = window.correnteSerie;
    var linhas = [];
    if (!cs || !lzAlimEl) return linhas;
    var alvo = document.getElementById("lz-alim-res");
    if (!zonasLed.length) { alvo.innerHTML = ""; return linhas; }
    var p = cs.parametros();
    var varias = zonasLed.length > 1;
    var contas = zonasLed.map(function (z) {
      return { z: z, res: cs.calcular({ imax: z.ampMax, icab: z.ampTile, n: z.numTiles, margemPct: p.margem }) };
    });
    var feitas = contas.filter(function (c) { return c.res.estado === "ok" || c.res.estado === "nenhum-cabe"; });
    var sem = contas.filter(function (c) { return c.res.estado === "sem-imax" || c.res.estado === "sem-icab"; });
    var html = '<h2 style="margin-top:18px;">Alimentação em série</h2>';
    if (!feitas.length) {
      html += '<p class="note">Indique a corrente máx. de saída (A) para calcular quantos cabinets ligar em série por entrada.</p>';
    } else if (feitas.length === 1 && !varias) {
      html += cs.htmlDetalhe(feitas[0].res);
      linhas = linhas.concat(cs.linhasRelatorio(feitas[0].res));
    } else {
      var soma = cs.somar(feitas.map(function (c) { return c.res; }));
      if (soma.zonas) {
        html += '<div class="readout"><div class="item wide"><div class="k">Entradas de alimentação necessárias (total das zonas)</div><div class="v">' + soma.entradas + '</div></div></div>';
      }
      feitas.forEach(function (c) {
        html += cs.htmlLinhaZona(c.res, c.z.name);
        linhas = linhas.concat(cs.linhasRelatorio(c.res, c.z.name));
      });
      if (soma.zonas) {
        if (soma.entradas > 1) html += '<p class="note">' + ("Trifásica: as entradas repartem-se pelas 3 fases; máx. de entradas por fase = " + Math.ceil(soma.entradas / 3) + ".") + '</p>';
        linhas.push("Entradas de alimentação necessárias (total das zonas): " + soma.entradas);
      }
    }
    if (sem.length && feitas.length) {
      html += '<p class="note">Sem corrente máx. de saída (não contadas): ' + sem.map(function (c) {
        return String(c.z.name).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; });
      }).join(", ") + '.</p>';
    }
    // Consumo estimado por brilho: total das zonas LED e, havendo várias, cada uma.
    // Cabinets em série por brilho: no total só com UMA zona (várias têm cadeias
    // diferentes — nesse caso vai uma linha por zona, na tabela das zonas).
    var serieUnica = !varias && feitas.length === 1
      ? { imax: zonasLed[0].ampMax, icab: zonasLed[0].ampTile, n: zonasLed[0].numTiles, margemPct: p.margem } : null;
    var brilho = pesoDesconhecido ? null : cs.consumoPorBrilho({ itotal: totalAmp, basePct: p.base, tensao: p.tensao, serie: serieUnica });
    if (brilho) {
      html += cs.htmlTabelaConsumo(brilho, { basePct: p.base }, varias ? "Consumo estimado por brilho (total das zonas LED)" : "Consumo estimado por brilho");
      var porZona = varias ? zonasLed.map(function (z) {
        return { nome: z.name, linhas: cs.consumoPorBrilho({ itotal: z.amp, basePct: p.base, tensao: p.tensao,
          serie: { imax: z.ampMax, icab: z.ampTile, n: z.numTiles, margemPct: p.margem } }) };
      }).filter(function (x) { return x.linhas; }) : [];
      if (porZona.length) html += cs.htmlTabelaZonasConsumo(porZona);
      if (p.incluir) {
        linhas = linhas.concat(cs.linhasConsumo(brilho, { basePct: p.base }, varias ? "total das zonas LED" : ""));
        porZona.forEach(function (x) { linhas.push(cs.linhaConsumoZona(x.nome, x.linhas)); });
        linhas.push(cs.linhaAviso());
      }
    }
    alvo.innerHTML = html;
    return linhas;
  }

  function calcLedZones() {
    var cards = lzList.querySelectorAll(".card");
    var totalsCard = document.getElementById("lz-totals-card");
    var diagramCard = document.getElementById("lz-diagram-card");
    var previewBar = document.getElementById("lz-preview-bar");
    var bulkCount = lzList.querySelectorAll(".lz-select:checked").length;
    document.getElementById("lz-bulk-count").textContent = bulkCount + (bulkCount === 1 ? " selecionada" : " selecionadas");
    if (!cards.length) {
      totalsCard.style.display = "none";
      diagramCard.style.display = "none";
      previewBar.classList.remove("lz-has-zones");
      lzLastTotals = null;
      lzSaveToStorage();
      return;
    }
    totalsCard.style.display = "block";
    diagramCard.style.display = "block";
    previewBar.classList.add("lz-has-zones");

    var zones = [];
    cards.forEach(function (card) {
      var name = card.querySelector(".lz-name").value.trim() || "Zona";
      var dialogTitle = card.querySelector(".lz-dialog-title");
      if (dialogTitle) dialogTitle.textContent = "Editar zona — " + name;
      var nameDisplay = card.querySelector(".lz-name-display");
      if (nameDisplay) nameDisplay.textContent = name;
      var posX = parseFloat(card.querySelector(".lz-posx").value);
      var posY = parseFloat(card.querySelector(".lz-posy").value);
      if (isNaN(posX)) posX = 0;
      if (isNaN(posY)) posY = 0;
      var tipo = card.querySelector(".lz-tipo").value;
      var visible = card.querySelector(".lz-visible").checked;
      card.style.opacity = visible ? "" : "0.5";
      var isRef = card.querySelector(".lz-ref").checked;

      // TV e projeção não são tiles: sem catálogo, sem peso/amperagem "por
      // tile" (isso é sabido dum ecrã LED, não dum monitor ou dum canhão) e
      // sem curvatura. Nunca inventar esses números a partir dum tile de LED
      // que por acaso ficou selecionado de antes — ficam a zero/omissos, tal
      // e qual o resto da app faz quando não sabe algo (ver CLAUDE.md).
      if (tipo !== "led") {
        var whDelay = lzCardWH(card);
        var zoneAreaDelay = whDelay.w * whDelay.h;
        var readoutDelay = card.querySelector(".lz-readout");
        var rotuloDelay = tipo === "tv" ? "TV (delay)" : "Projeção (delay)";
        // A resolução é a única coisa que uma zona de delay PODE saber de si
        // (peso e amperagem continuam fora do catálogo). Uma TV sincronizada
        // da aba TVs traz a do data/tvs.json; à mão, escreve-se aqui. Não
        // havendo, fica omissa -- nunca zero.
        var rxDelay = parseFloat(card.querySelector(".lz-delay-rx").value);
        var ryDelay = parseFloat(card.querySelector(".lz-delay-ry").value);
        var temResDelay = rxDelay > 0 && ryDelay > 0;
        if (!temResDelay) { rxDelay = 0; ryDelay = 0; }
        if (!whDelay.w || !whDelay.h) {
          readoutDelay.textContent = "Preenche a largura e a altura desta zona.";
        } else {
          readoutDelay.textContent = rotuloDelay + " — " + fmt(whDelay.w,2) + " x " + fmt(whDelay.h,2) + " m (" + fmt(zoneAreaDelay,2) + " m²) — " +
            (temResDelay ? fmtInt(rxDelay) + "×" + fmtInt(ryDelay) + " px" : "píxeis não conhecidos");
        }
        var curveReadoutDelay = card.querySelector(".lz-curve-readout");
        if (curveReadoutDelay) curveReadoutDelay.textContent = "Curvatura: não aplicável a este tipo de ecrã.";
        lzRenderCurvePreview(card.querySelector(".lz-curve-preview"), 0, 0, false);
        zones.push({ id: card.dataset.zoneId, origem: (card.dataset.origemTv === "1" ? "tv" : (card.dataset.origemLed === "1" ? "led" : null)), name: name, model: rotuloDelay, tipo: tipo, mx: 0, my: 0, numTiles: 0, w: whDelay.w, h: whDelay.h, area: zoneAreaDelay, totalPx: rxDelay, totalPy: ryDelay, pixels: rxDelay * ryDelay, resConhecida: temResDelay, weight: 0, amp: 0, pesoConhecido: false, posX: posX, posY: posY, visible: visible, isRef: isRef, colorOverride: card.dataset.colorOverride || null, preview3d: lzPreview3dDoCard(card), curveText: null, curve: null });
        return;
      }

      var modelSel = card.querySelector(".lz-model");
      var modelLabel = modelSel.value === "custom" ? "Personalizado" : (LED_TILES_DATA[parseInt(modelSel.value, 10)] || {}).modelo || "Personalizado";
      var mw = parseFloat(card.querySelector(".lz-mw").value);
      var mh = parseFloat(card.querySelector(".lz-mh").value);
      var rx = parseFloat(card.querySelector(".lz-rx").value);
      var ry = parseFloat(card.querySelector(".lz-ry").value);
      var weight = parseFloat(card.querySelector(".lz-weight").value);
      var amp = parseFloat(card.querySelector(".lz-amp").value);
      var ampMax = parseFloat(card.querySelector(".lz-ampmax").value);
      var mxInput = card.querySelector(".lz-mx");
      var myInput = card.querySelector(".lz-my");
      var activeSeg = card.querySelector(".lz-sizemode-seg .seg-btn.active");
      var mx, my;
      if (activeSeg && activeSeg.dataset.sizemode === "meters") {
        var targetW = parseFloat(card.querySelector(".lz-target-w").value);
        var targetH = parseFloat(card.querySelector(".lz-target-h").value);
        mx = (isNaN(targetW) || !(mw > 0)) ? NaN : Math.max(1, Math.ceil((targetW * 1000) / mw));
        my = (isNaN(targetH) || !(mh > 0)) ? NaN : Math.max(1, Math.ceil((targetH * 1000) / mh));
        if (!isNaN(mx)) mxInput.value = mx;
        if (!isNaN(my)) myInput.value = my;
      } else {
        mx = parseFloat(mxInput.value);
        my = parseFloat(myInput.value);
      }

      var totalPx = mx * rx, totalPy = my * ry;
      var wM = (mx * mw) / 1000, hM = (my * mh) / 1000;
      var numTiles = mx * my;
      var zoneWeight = isNaN(weight) ? 0 : weight * numTiles;
      var zoneAmp = isNaN(amp) ? 0 : amp * numTiles;
      var zonePixels = totalPx * totalPy;
      var zoneArea = wM * hM;

      var readout = card.querySelector(".lz-readout");
      if ([mw,mh,rx,ry,mx,my].some(isNaN) || mx < 1 || my < 1) {
        readout.textContent = "Preenche os campos desta zona.";
      } else {
        readout.innerHTML = modelLabel + " — " + fmtInt(totalPx) + "×" + fmtInt(totalPy) + " px — " + fmt(wM,2) + " x " + fmt(hM,2) + " m (" + fmt(zoneArea,2) + " m²) — " + fmtInt(numTiles) + " tiles" + (isNaN(weight) ? "" : " — " + fmt(zoneWeight,1) + " kg") + (isNaN(amp) ? "" : " — " + fmt(zoneAmp,2) + " A");
      }

      var curveReadout = card.querySelector(".lz-curve-readout");
      var curveText = null;
      var curveInfo = null;
      if (curveReadout) {
        if (!card.querySelector(".lz-curve-enabled").checked) {
          curveReadout.textContent = "Curvatura: desligada";
        } else {
          var curveModeBtnActive = card.querySelector(".lz-curve-mode-seg .seg-btn.active");
          var curveMode = curveModeBtnActive ? curveModeBtnActive.dataset.curvemode : "angle";
          var curveValue = parseFloat(card.querySelector(".lz-curve-value").value);
          var curveDirValue = card.querySelector(".lz-curve-dir").value;
          var curveDir = curveDirValue === "convex" ? "convexo" : "côncavo";
          var cZone = (isNaN(mw) || isNaN(curveValue)) ? null : resolveCurvature(curveMode, curveValue, mx, mw / 1000);
          if (!cZone) {
            curveReadout.textContent = curveMode === "chord"
              ? "Curvatura: essa corda não é alcançável com este nº de tiles/largura de tile, mesmo dobrando até meia-volta."
              : "Curvatura: esse raio é fisicamente impossível para esta largura de tile.";
          } else {
            curveText = curveDir + ", " + fmt(cZone.angleDegPerTile,2) + "°/tile, raio " + (isFinite(cZone.radiusM) ? fmt(cZone.radiusM,2) + " m" : "∞") +
              ", arco total " + fmt(cZone.totalAngleDeg,1) + "°, corda " + fmt(cZone.chordWidthM,2) + " m, flecha " + fmt(cZone.sagittaM,2) + " m";
            curveReadout.textContent = "Curvatura: " + curveText;
            curveInfo = { n: mx, angleDeg: cZone.angleDegPerTile, convex: curveDirValue === "convex" };
          }
        }
      }
      lzRenderCurvePreview(card.querySelector(".lz-curve-preview"), curveInfo ? curveInfo.n : 0, curveInfo ? curveInfo.angleDeg : 0, curveInfo ? curveInfo.convex : false);

      zones.push({ id: card.dataset.zoneId, origem: (card.dataset.origemTv === "1" ? "tv" : (card.dataset.origemLed === "1" ? "led" : null)), name: name, model: modelLabel, tipo: card.querySelector(".lz-tipo").value, mx: mx, my: my, numTiles: isNaN(numTiles) ? 0 : numTiles, w: wM, h: hM, area: isNaN(zoneArea) ? 0 : zoneArea, totalPx: totalPx, totalPy: totalPy, pixels: isNaN(zonePixels) ? 0 : zonePixels, resConhecida: totalPx > 0 && totalPy > 0, weight: zoneWeight, amp: zoneAmp, ampTile: amp, ampMax: ampMax, pesoConhecido: true, posX: posX, posY: posY, visible: visible, isRef: isRef, colorOverride: card.dataset.colorOverride || null, preview3d: lzPreview3dDoCard(card), curveText: curveText, curve: curveInfo });
    });

    // Zonas desmarcadas em "Vis." ficam de fora do desenho, das contas do
    // conjunto e dos PNG exportados — mas continuam na lista e guardadas,
    // só "apagadas" temporariamente da visualização/exportação.
    var visibleZones = zones.filter(function (z) { return z.visible; });

    var totalTiles = visibleZones.reduce(function (s, z) { return s + z.numTiles; }, 0);
    // "Total de píxeis" é, e continua a ser, o do ecrã LED: é este número
    // que dimensiona os processadores de LED na aba Projeto. Somar-lhe os
    // píxeis de uma TV de delay mandava alugar um processador maior para
    // alimentar monitores que nunca passam por ele.
    var zonasLed = visibleZones.filter(function (z) { return (z.tipo || "led") === "led"; });
    var zonasDelay = visibleZones.filter(function (z) { return (z.tipo || "led") !== "led"; });
    var totalPixels = zonasLed.reduce(function (s, z) { return s + z.pixels; }, 0);
    var totalArea = visibleZones.reduce(function (s, z) { return s + z.area; }, 0);
    // As saídas de delay contam-se à parte, uma a uma: cada TV e cada
    // projeção é uma saída com a sua resolução nativa, não uma região de um
    // canvas comum. Agrupadas por resolução, que é como se pedem ao media
    // server ("4 × 1920×1080").
    var delayPorRes = [];
    var delaySemRes = 0;
    zonasDelay.forEach(function (z) {
      if (!z.resConhecida) { delaySemRes++; return; }
      var achado = delayPorRes.filter(function (g) { return g.x === z.totalPx && g.y === z.totalPy; })[0];
      if (achado) achado.n++;
      else delayPorRes.push({ x: z.totalPx, y: z.totalPy, n: 1 });
    });
    var textoDelay = delayPorRes.map(function (g) {
      return (g.n > 1 ? g.n + " × " : "") + fmtInt(g.x) + "×" + fmtInt(g.y) + " px";
    }).join(", ");
    if (delaySemRes) {
      // Nenhuma conhecida: não vale a pena repetir a contagem, que já vem
      // dita antes do travessão ("2 saídas — 2 sem resolução...").
      textoDelay += textoDelay
        ? (", mais " + delaySemRes + " sem resolução conhecida")
        : "resolução não conhecida";
    }
    // Uma zona de TV ou de Projeção não tem peso nem consumo no catálogo -- o
    // data/tvs.json tem diagonal, formato e resolução, e mais nada. Somá-las
    // como ZERO dava um total que parecia uma medida e não era: um projeto só
    // com TVs dizia "0,0 kg" e "0,00 A", que num cálculo de estrutura e de
    // energia é a mentira mais cara que esta app podia contar.
    //
    // Pedido directo, depois de os zeros passarem a sair no relatório do
    // projeto: *"mete 'não conhecido' em vez de 0,00"*.
    var zonasComPeso = visibleZones.filter(function (z) { return z.pesoConhecido !== false; });
    var zonasSemPeso = visibleZones.length - zonasComPeso.length;
    var totalWeight = zonasComPeso.reduce(function (s, z) { return s + z.weight; }, 0);
    var totalAmp = zonasComPeso.reduce(function (s, z) { return s + z.amp; }, 0);
    // Nenhuma zona de que se saiba o peso -> não há total nenhum a mostrar.
    var pesoDesconhecido = zonasComPeso.length === 0;
    // Há total, mas está incompleto -- dizê-lo, senão lê-se como o peso do
    // conjunto todo quando é só o das zonas LED.
    var notaPesoParcial = (!pesoDesconhecido && zonasSemPeso)
      ? (zonasComPeso.length === 1 ? " (só a zona LED" : " (só as " + zonasComPeso.length + " zonas LED") +
        " — " + zonasSemPeso + (zonasSemPeso === 1 ? " zona sem peso no catálogo)" : " zonas sem peso no catálogo)")
      : "";

    // Tiles e píxeis do conjunto são do LED. Sem zona LED nenhuma o número
    // certo não é zero -- é que a pergunta não se aplica.
    document.getElementById("lz-out-tiles").innerHTML = zonasLed.length ? fmtInt(totalTiles) : "<small>sem zonas LED</small>";
    document.getElementById("lz-out-pixels").innerHTML = zonasLed.length
      ? fmtInt(totalPixels) + "<small>px</small> (" + fmt(totalPixels/1e6,2) + "<small>MP</small>)" + (zonasDelay.length ? "<small> — só o LED</small>" : "")
      : "<small>sem zonas LED</small>";
    var delayWrap = document.getElementById("lz-out-delay-wrap");
    if (delayWrap) {
      delayWrap.style.display = zonasDelay.length ? "" : "none";
      document.getElementById("lz-out-delay").innerHTML = zonasDelay.length
        ? fmtInt(zonasDelay.length) + (zonasDelay.length === 1 ? "<small> saída — </small>" : "<small> saídas — </small>") + escapeXml(textoDelay)
        : "—";
    }
    document.getElementById("lz-out-area").innerHTML = fmt(totalArea,2) + "<small>m²</small>";
    document.getElementById("lz-out-weight").innerHTML = pesoDesconhecido
      ? "<small>não conhecido</small>"
      : fmt(totalWeight,1) + "<small>kg</small>" + (zonasSemPeso ? "<small> — só as LED</small>" : "");
    document.getElementById("lz-out-amp").innerHTML = pesoDesconhecido
      ? "<small>não conhecido</small>"
      : fmt(totalAmp,2) + "<small>A</small> (" + fmt(totalAmp/3,2) + "<small>A/fase</small>)" + (zonasSemPeso ? "<small> — só as LED</small>" : "");

    var linhasAlim = lzAlimentacao(zonasLed, totalAmp, pesoDesconhecido);
    var alimTexto = linhasAlim.join("\n");

    var colorMap = lzGroupColorMap(visibleZones);
    cards.forEach(function (card, i) {
      var colorInput = card.querySelector(".lz-color-input");
      var resetBtn = card.querySelector(".lz-color-reset");
      if (colorInput && document.activeElement !== colorInput) colorInput.value = lzZoneColor(zones[i], colorMap, zones);
      if (resetBtn) resetBtn.style.visibility = zones[i].colorOverride ? "visible" : "hidden";
    });

    var pm = lzComputePixelMap(visibleZones);
    var bbox = lzRenderDiagram(visibleZones, colorMap, pm);
    document.getElementById("lz-out-bbox").innerHTML = bbox ? (fmt(bbox.w,2) + " x " + fmt(bbox.h,2) + "<small>m</small>") : "—";

    var canvasResText = pm ? (fmtInt(pm.canvasW) + " x " + fmtInt(pm.canvasH) + " px") : "—";
    var canvasResNoGapsText = pm ? (fmtInt(pm.canvasWNoGaps) + " x " + fmtInt(pm.canvasHNoGaps) + " px") : "—";
    // Sem zonas LED não há canvas nenhum a mostrar -- mas um traço sozinho
    // lê-se como app avariada. Um projeto só de delays não tem canvas por
    // uma razão, e a razão cabe aqui.
    var semCanvasTexto = zonasDelay.length
      ? "<small>sem zonas LED — as saídas de delay têm cada uma a sua resolução, acima</small>"
      : "—";
    document.getElementById("lz-out-canvasres").innerHTML = pm
      ? (fmtInt(pm.canvasW) + "×" + fmtInt(pm.canvasH) + "<small>px</small>" + (pm.mixedPitch ? " <small>(pitches diferentes — aproximado, ref. \"" + escapeXml(pm.refName) + "\"" + (pm.refPinned ? ", marcada" : ", automática") + ")</small>" : ""))
      : semCanvasTexto;
    var canvasResNoGapsEl = document.getElementById("lz-out-canvasres-nogaps");
    if (canvasResNoGapsEl) {
      canvasResNoGapsEl.innerHTML = pm ? (fmtInt(pm.canvasWNoGaps) + "×" + fmtInt(pm.canvasHNoGaps) + "<small>px</small>") : semCanvasTexto;
    }
    document.querySelectorAll(".lz-canvas-mode-seg").forEach(function (seg) {
      seg.querySelectorAll(".seg-btn").forEach(function (b) { b.classList.toggle("active", b.dataset.canvasmode === lzCanvasMode); });
    });
    var hiddenCount = zones.length - visibleZones.length;
    var barraPartes = [];
    if (pm) barraPartes.push(canvasResText);
    if (zonasLed.length) barraPartes.push(fmtInt(totalTiles) + " tiles");
    if (zonasDelay.length) barraPartes.push(zonasDelay.length + (zonasDelay.length === 1 ? " delay" : " delays"));
    barraPartes.push(visibleZones.length + " zona(s)" + (hiddenCount ? " (" + hiddenCount + " escondida(s))" : ""));
    document.getElementById("lz-preview-bar-text").textContent = barraPartes.join(" · ");

    // Lista de equipamento: cada zona é uma unidade (um bloco de tiles, uma TV
    // ou um projetor de delay). Zonas do mesmo modelo somam-se.
    window.equipamentoRegistar("lz-sum", function () {
      var ordem = [], mapa = {};
      visibleZones.forEach(function (z) {
        var tipo = z.tipo || "led";
        var led = tipo === "led" && z.numTiles > 0;
        var cat = led ? "Ecrã LED" : (tipo === "tv" ? "TVs" : "Projeção");
        var n = led ? z.numTiles : 1;
        var k = cat + "|" + z.model;
        if (!mapa[k]) { mapa[k] = { cat: cat, qtd: 0, nome: z.model, nota: led ? z.name : "" }; ordem.push(k); }
        mapa[k].qtd += n;
        if (led && mapa[k].nota.indexOf(z.name) < 0) mapa[k].nota += ", " + z.name;
      });
      return ordem.map(function (k) { return mapa[k]; });
    });
    document.getElementById("lz-sum").textContent = visibleZones.map(function (z) {
      var tilesTexto = lzTextoTiles(z);
      return z.name + " (centro X:" + fmt(z.posX,2) + "m Y:" + fmt(z.posY,2) + "m): " + z.model + " — " + (tilesTexto ? tilesTexto + ", " : "") + lzTextoRes(z) + ", " + fmt(z.w,2) + " x " + fmt(z.h,2) + " m (" + fmt(z.area,2) + " m²), " + (z.pesoConhecido === false ? "peso e amps não conhecidos" : fmt(z.weight,1) + " kg, " + fmt(z.amp,2) + " A") + (z.curveText ? "\nCurvatura: " + z.curveText : "");
    }).join("\n") + (hiddenCount ? "\n\n(" + hiddenCount + " zona(s) escondida(s), fora destas contas)" : "") + "\n\nTOTAL: " + (zonasLed.length ? fmtInt(totalTiles) + " tiles, " + fmtInt(totalPixels) + " px (" + fmt(totalPixels/1e6,2) + " MP, soma dos píxeis nativos das zonas LED)" : "sem zonas LED") + ", " + fmt(totalArea,2) + " m² (soma das zonas), " + (pesoDesconhecido ? "peso e amps não conhecidos" : fmt(totalWeight,1) + " kg, " + fmt(totalAmp,2) + " A máx. (" + fmt(totalAmp/3,2) + " A/fase)" + notaPesoParcial) +
      (zonasDelay.length ? "\nSaídas de delay (cada uma com a sua resolução, fora do canvas do LED): " + zonasDelay.length + " — " + textoDelay : "") +
      (bbox ? "\nDimensão do conjunto (com gaps): " + fmt(bbox.w,2) + " x " + fmt(bbox.h,2) + " m" : "") +
      // As MESMAS folgas que o desenho mostra, para quem copia este texto para
      // uma folha não ter de as ir medir outra vez.
      (function () {
        var g = lzFolgasEntreZonas(visibleZones);
        if (!g.length) return "";
        return "\nFolgas entre ecrãs: " + g.map(function (x) {
          return x.de + " → " + x.para + ": " + (x.medida < 0
            ? "SOBREPÕEM " + fmt(-x.medida, 2) + " m"
            : fmt(x.medida, 2) + " m");
        }).join(" · ");
      })() +
      (pm ? "\nResolução final do canvas (com gaps): " + canvasResText + (pm.mixedPitch ? " — pitches diferentes, aproximado com o pitch da zona \"" + pm.refName + "\" como referência (" + (pm.refPinned ? "marcada manualmente" : "automática, zona mais alta") + ")" : "") : "") +
      (pm ? "\nResolução final do canvas (sem gaps): " + canvasResNoGapsText + " — usada para o sinal/processo: " + (lzCanvasMode === "nogaps" ? "sem gaps" : "com gaps") : "") +
      (alimTexto ? "\n" + alimTexto : "");

    lzLastTotals = { zones: visibleZones, zonasLed: zonasLed, zonasDelay: zonasDelay, textoDelay: textoDelay, totalTiles: totalTiles, totalPixels: totalPixels, totalArea: totalArea, totalWeight: totalWeight, totalAmp: totalAmp, pesoDesconhecido: pesoDesconhecido, zonasSemPeso: zonasSemPeso, notaPesoParcial: notaPesoParcial, bbox: bbox, pixelMap: pm, colorMap: colorMap, alimTexto: alimTexto };

    // As duas apps vivem no mesmo dominio e partilham o localStorage: e por
    // aqui que elas falam. O preview le isto ao abrir -- e, se estiver aberto
    // noutra aba, o browser avisa-o e ele acompanha sem ninguem carregar nada.
    lzGuardarParaPreview();
    lzSortCardsByPosition();
    lzSaveToStorage();
    if (typeof calcProjeto === "function") calcProjeto();
  }

  /**
   * "ADICIONAR AO PROJETO", DAS DUAS JANELAS.
   *
   * Pedido a construir um conjunto de dez zonas na janela solta: *"e agora
   * como adiciono ao projeto daqui?"*. Não havia como. A caixa existia só na
   * aba Ecrã Complexo da calculadora (z-addproject), e quem trabalhasse na
   * janela solta tinha de saltar para a outra para a marcar -- se soubesse que
   * ela lá estava.
   *
   * As duas páginas partilham localStorage, por isso a decisão vive numa chave
   * e as duas caixas são a mesma caixa. Mesmo padrão do interruptor do LED
   * (calculadores-led-noprojeto-v1), que já existia por esta razão.
   *
   * A caixa de cada página tem o seu id: z-addproject na calculadora (onde ela
   * já vivia e já dispara o syncZonesToProject), lz-addproject na janela
   * solta. Procura-se a que existir.
   */
  var LZ_NOPROJETO_KEY = "calculadores-zonas-noprojeto-v1";
  function lzCaixaDoProjeto() {
    return document.getElementById("z-addproject") || document.getElementById("lz-addproject");
  }
  function lzGuardarNoProjeto() {
    var caixa = lzCaixaDoProjeto();
    if (!caixa) return;
    try { localStorage.setItem(LZ_NOPROJETO_KEY, caixa.checked ? "1" : "0"); } catch (e) {}
  }
  function lzLigarCaixaDoProjeto() {
    var caixa = lzCaixaDoProjeto();
    if (!caixa) return;
    caixa.addEventListener("change", lzGuardarNoProjeto);
    window.addEventListener("storage", function (e) {
      if (e.key !== LZ_NOPROJETO_KEY || e.newValue == null) return;
      var querido = e.newValue === "1";
      if (caixa.checked === querido) return;
      caixa.checked = querido;
      // Dispara o `change` da própria página: na calculadora é ele que chama o
      // syncZonesToProject() e recalcula o projeto. Repetir essa lógica aqui
      // era pô-la em dois sítios -- e este ficheiro corre nas duas páginas,
      // onde só uma delas tem projeto.
      caixa.dispatchEvent(new Event("change", { bubbles: true }));
      if (typeof showToast === "function") {
        showToast(querido
          ? "Estas zonas passaram a ir para o projeto (marcado na outra janela)."
          : "Estas zonas deixaram de ir para o projeto (desmarcado na outra janela).");
      }
    });
  }

  // Ligado aqui, e não em cada página: a aba dos Calculadores e a janela solta
  // usam este mesmo ficheiro, e uma delas ia esquecer-se.
  lzOuvirOutraJanela();
  lzLigarCaixaDoProjeto();
