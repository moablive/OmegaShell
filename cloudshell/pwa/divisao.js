// CloudShell — divisão da tela em quantos painéis se quiser (10/12/2026, pedido do dono: "dividir as telas em quantas
// janelas eu quiser e selecionar as abas; crie esse novo botão para isso").
// Fonte da documentação: Google Doc "Projeto - Astral Wave ／ CloudShell", pasta 📦 Documentação do servidor do Drive.
//
// O botão ▦ (canto da tela, acima do ⌥⇥) pede ao tmux a lista de abas (tecla \e[85~ = User14 → host/botoes.sh abas →
// OSC 7717 {tipo:"divisao"} → botoes.js → evento cs-menu). O seletor deixa marcar as abas que vão aparecer lado a lado
// e escolher o jeito de dividir (grade, colunas ou linhas). Cada painel é um iframe desta mesma página com
// ?painel=<id>&aba=<nº da janela tmux>: o nginx passa os dois ao ssh e o host/sessao.sh anexa uma sessão do mesmo grupo
// do tmux (as abas são as mesmas, mas cada painel tem a sua aba atual e a sua barra de abas, então trocar de aba num
// painel não mexe nos outros). Sair da divisão remove os iframes: as sessões de painel somem sozinhas no host, e as
// abas e o que roda nelas continuam como estavam. O terminal principal fica por baixo, intacto.
(function () {
  'use strict';

  // Dentro de um painel não há divisão dentro de divisão.
  try { if (new URLSearchParams(location.search).get('painel')) return; } catch (e) {}

  var CSS = [
    '#cs-div{position:fixed;right:14px;bottom:92px;z-index:20;border:1px solid rgba(255,255,255,.16);border-radius:14px;',
    'padding:6px 10px;opacity:.6;background:rgba(36,36,46,.7);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);',
    'color:#f2f2f7;font:600 13px system-ui,sans-serif;cursor:pointer}',
    '#cs-div:hover,#cs-div.on{opacity:1}#cs-div.on{border-color:rgba(179,136,255,.7)}',
    '#cs-dv{position:fixed;inset:0;z-index:40;display:none;flex-direction:column;background:#0b0b14;',
    'font:500 13px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#f2f2f7}',
    '#cs-dv.on{display:flex}',
    '#cs-dv .bar{flex:none;display:flex;align-items:center;gap:6px;padding:5px 8px;background:#14141f;',
    'border-bottom:1px solid rgba(255,255,255,.1)}',
    '#cs-dv .bar b{font-size:12px;letter-spacing:.04em;color:rgba(242,242,247,.6);margin-right:auto;white-space:nowrap}',
    '#cs-dv button,#cs-dp button{all:unset;box-sizing:border-box;cursor:pointer;padding:5px 10px;border-radius:9px;',
    'font:600 12px system-ui,sans-serif;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);color:#f2f2f7}',
    '#cs-dv button:hover,#cs-dp button:hover{background:rgba(255,255,255,.15)}',
    '#cs-dv button.sai:hover{border-color:rgba(255,99,99,.7)}',
    '#cs-dv .grade{flex:1;min-height:0;display:grid;gap:3px;padding:3px;background:#05050a}',
    '#cs-dv .pn{min-width:0;min-height:0;display:flex;flex-direction:column;border-radius:6px;overflow:hidden;',
    'border:1px solid rgba(255,255,255,.14);background:#0b0b14}',
    '#cs-dv .pn:focus-within,#cs-dv .pn.foco{border-color:#b388ff}',
    '#cs-dv .pn .cab{flex:none;display:flex;align-items:center;gap:6px;padding:2px 4px 2px 8px;background:#1b1b29;',
    'font-size:11px;color:rgba(242,242,247,.7)}',
    '#cs-dv .pn .cab span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#cs-dv .pn .cab button{padding:0 7px;font-size:12px;line-height:18px}',
    '#cs-dv .pn iframe{flex:1;min-height:0;width:100%;border:0;background:#0b0b14}',
    '#cs-dp{position:fixed;inset:0;z-index:50;display:none;align-items:center;justify-content:center;',
    'background:rgba(8,8,14,.72);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);',
    'font:500 13px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#f2f2f7}',
    '#cs-dp.on{display:flex}',
    '#cs-dp .p{width:min(94vw,520px);max-height:86vh;display:flex;flex-direction:column;padding:16px;border-radius:22px;',
    'background:rgba(36,36,46,.94);border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 60px rgba(0,0,0,.55)}',
    '#cs-dp h2{margin:0 0 4px;font-size:15px}#cs-dp .s{margin:0 0 10px;font-size:11.5px;color:rgba(242,242,247,.55)}',
    '#cs-dp .l{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:2px;margin-bottom:10px}',
    '#cs-dp label{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;cursor:pointer;',
    'font:500 13px ui-monospace,Menlo,monospace}',
    '#cs-dp label:hover{background:rgba(255,255,255,.08)}',
    '#cs-dp label input{width:16px;height:16px;accent-color:#b388ff;flex:none}',
    '#cs-dp label span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#cs-dp label em{font-style:normal;font-size:10.5px;color:rgba(242,242,247,.5)}',
    '#cs-dp .jeito{display:flex;gap:6px;align-items:center;margin-bottom:12px;font-size:12px;color:rgba(242,242,247,.6)}',
    '#cs-dp .jeito button.sel{background:rgba(179,136,255,.3);border-color:rgba(179,136,255,.8)}',
    '#cs-dp .rod{display:flex;gap:8px;justify-content:flex-end}',
    '#cs-dp .rod .ok{background:#b388ff;color:#14141f;border-color:#b388ff}',
    '#cs-dp .rod .ok[disabled]{opacity:.4;cursor:default}',
    '@media (max-width:600px){#cs-div{right:auto;left:64px;bottom:calc(14px + env(safe-area-inset-bottom));min-width:44px;',
    'min-height:44px;padding:0 12px;border-radius:16px;font-size:15px;opacity:.92}}'
  ].join('');

  var t, botao, vista, grade, titulo, seletor, listaEl, jeitoEl, okEl;
  var paineis = [];          // { aba, nome, id, el }
  var jeito = 'grade';       // grade | colunas | linhas
  var contador = 0;
  var espera = null;

  function digita(d) {
    if (!t) t = window.term;
    if (!t) return;
    if (t.input) t.input(d, true);
    else t._core.coreService.triggerDataEvent(d, true);
  }

  function novoId() { contador++; return 'd' + contador + Math.random().toString(36).slice(2, 5); }

  // ---------- painéis ----------
  function desenhaGrade() {
    var n = paineis.length, cols, rows;
    if (jeito === 'colunas') { cols = n; rows = 1; }
    else if (jeito === 'linhas') { cols = 1; rows = n; }
    else { cols = Math.ceil(Math.sqrt(n)); rows = Math.ceil(n / cols); }
    // Celular em pé: uma coluna só, senão cada painel fica com poucas colunas de texto.
    if (window.innerWidth <= 600 && jeito === 'grade') { cols = 1; rows = n; }
    grade.style.gridTemplateColumns = 'repeat(' + cols + ',minmax(0,1fr))';
    grade.style.gridTemplateRows = 'repeat(' + Math.max(rows, 1) + ',minmax(0,1fr))';
    titulo.textContent = '▦ Divisão · ' + n + (n === 1 ? ' painel' : ' painéis');
    botao.classList.toggle('on', vista.classList.contains('on'));
  }

  function criaPainel(aba, nome) {
    var id = novoId();
    var el = document.createElement('div'); el.className = 'pn';
    var cab = document.createElement('div'); cab.className = 'cab';
    var nm = document.createElement('span'); nm.textContent = nome;
    var x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.title = 'Tirar este painel';
    var fr = document.createElement('iframe');
    fr.title = 'Painel ' + nome;
    fr.setAttribute('allow', 'clipboard-read; clipboard-write');
    fr.src = '/?painel=' + id + '&aba=' + aba;
    cab.appendChild(nm); cab.appendChild(x); el.appendChild(cab); el.appendChild(fr);
    var p = { aba: aba, nome: nome, id: id, el: el, fr: fr };
    x.addEventListener('click', function () { tira(p); });
    cab.addEventListener('click', function () { try { fr.contentWindow.focus(); } catch (e) {} });
    return p;
  }

  function tira(p) {
    var i = paineis.indexOf(p);
    if (i < 0) return;
    paineis.splice(i, 1);
    p.el.remove();          // o iframe some: o ssh do painel cai e a sessão filha é destruída no host
    if (!paineis.length) sai(); else desenhaGrade();
  }

  function aplica(escolhidas) {
    // Mantém os painéis das abas que continuam marcadas (sem recarregar o terminal) e cria/remove o resto.
    var novos = [];
    escolhidas.forEach(function (a) {
      var ja = paineis.filter(function (p) { return p.aba === a.id; })[0];
      novos.push(ja || criaPainel(a.id, a.n));
    });
    paineis.forEach(function (p) { if (novos.indexOf(p) < 0) p.el.remove(); });
    paineis = novos;
    paineis.forEach(function (p) { grade.appendChild(p.el); });   // ordem da marcação
    vista.classList.add('on');
    desenhaGrade();
    if (paineis[0]) setTimeout(function () { try { paineis[0].fr.contentWindow.focus(); } catch (e) {} }, 400);
  }

  function sai() {
    paineis.forEach(function (p) { p.el.remove(); });
    paineis = [];
    vista.classList.remove('on');
    botao.classList.remove('on');
    if (t && t.focus) t.focus();
  }

  // ---------- seletor ----------
  var abasDaVez = [];
  function atualizaOk() {
    var n = listaEl.querySelectorAll('input:checked').length;
    okEl.disabled = n < 1;
    okEl.textContent = n < 1 ? 'Marque ao menos uma aba' : 'Dividir em ' + n + (n === 1 ? ' painel' : ' painéis');
  }
  function marcaJeito() {
    Array.prototype.forEach.call(jeitoEl.querySelectorAll('button'), function (b) {
      b.classList.toggle('sel', b.getAttribute('data-j') === jeito);
    });
  }
  function abreSeletor(abas) {
    abasDaVez = abas;
    listaEl.textContent = '';
    abas.forEach(function (a) {
      var lb = document.createElement('label');
      var cx = document.createElement('input'); cx.type = 'checkbox'; cx.value = a.id;
      cx.checked = paineis.some(function (p) { return p.aba === a.id; });
      var sp = document.createElement('span'); sp.textContent = a.n;
      lb.appendChild(cx); lb.appendChild(sp);
      if (a.ativa) { var em = document.createElement('em'); em.textContent = 'aberta agora'; lb.appendChild(em); }
      cx.addEventListener('change', atualizaOk);
      listaEl.appendChild(lb);
    });
    marcaJeito(); atualizaOk();
    seletor.classList.add('on');
    var primeira = listaEl.querySelector('input'); if (primeira) primeira.focus();
  }
  function fechaSeletor() { seletor.classList.remove('on'); if (!vista.classList.contains('on') && t && t.focus) t.focus(); }

  function confirma() {
    var marcadas = Array.prototype.map.call(listaEl.querySelectorAll('input:checked'), function (c) { return c.value; });
    if (!marcadas.length) return;
    // Ordem: a dos painéis que já existem, depois as novas na ordem da lista.
    var ordem = [];
    paineis.forEach(function (p) { if (marcadas.indexOf(p.aba) >= 0) ordem.push(p.aba); });
    marcadas.forEach(function (m) { if (ordem.indexOf(m) < 0) ordem.push(m); });
    var escolhidas = ordem.map(function (id) {
      return abasDaVez.filter(function (a) { return a.id === id; })[0];
    }).filter(Boolean);
    fechaSeletor();
    aplica(escolhidas);
  }

  // Pede a lista ao tmux; sem resposta em 2 s (sessão sem o host novo), avisa em vez de ficar parado.
  function pede() {
    if (espera) return;
    espera = setTimeout(function () {
      espera = null;
      botao.title = 'Sem resposta do servidor: o tmux ainda não tem a tecla da divisão (reinstalar o host do OmegaShell).';
      botao.textContent = '▦ ?';
      setTimeout(function () { botao.textContent = '▦'; }, 3000);
    }, 2000);
    digita('\x1b[85~');
  }

  window.addEventListener('cs-menu', function (ev) {
    var m = ev.detail;
    if (!m || m.tipo !== 'divisao' || !Array.isArray(m.a)) return;
    clearTimeout(espera); espera = null;
    abreSeletor(m.a.map(function (a) { return { id: String(a.id), n: String(a.n), ativa: false }; }));
  });

  function inicia() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

    botao = document.createElement('button'); botao.id = 'cs-div'; botao.type = 'button'; botao.tabIndex = -1;
    botao.textContent = '▦'; botao.title = 'Dividir a tela em painéis e escolher as abas de cada um';
    botao.addEventListener('mousedown', function (e) { e.preventDefault(); });
    botao.addEventListener('click', pede);

    vista = document.createElement('div'); vista.id = 'cs-dv';
    var bar = document.createElement('div'); bar.className = 'bar';
    titulo = document.createElement('b');
    var escolher = document.createElement('button'); escolher.type = 'button'; escolher.textContent = '☑ Escolher abas';
    escolher.addEventListener('click', pede);
    var fim = document.createElement('button'); fim.type = 'button'; fim.className = 'sai'; fim.textContent = '✕ Sair da divisão';
    fim.addEventListener('click', sai);
    bar.appendChild(titulo);
    [['grade', '▦ Grade'], ['colunas', '▥ Colunas'], ['linhas', '▤ Linhas']].forEach(function (j) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = j[1];
      b.addEventListener('click', function () { jeito = j[0]; desenhaGrade(); });
      bar.appendChild(b);
    });
    bar.appendChild(escolher); bar.appendChild(fim);
    grade = document.createElement('div'); grade.className = 'grade';
    vista.appendChild(bar); vista.appendChild(grade);

    seletor = document.createElement('div'); seletor.id = 'cs-dp';
    var p = document.createElement('div'); p.className = 'p';
    var h = document.createElement('h2'); h.textContent = '▦ Dividir a tela';
    var s = document.createElement('p'); s.className = 's';
    s.textContent = 'Marque as abas que vão aparecer lado a lado, uma por painel. Cada painel tem a sua barra de abas.';
    listaEl = document.createElement('div'); listaEl.className = 'l';
    jeitoEl = document.createElement('div'); jeitoEl.className = 'jeito';
    jeitoEl.appendChild(document.createTextNode('Jeito:'));
    [['grade', '▦ Grade'], ['colunas', '▥ Colunas'], ['linhas', '▤ Linhas']].forEach(function (j) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = j[1]; b.setAttribute('data-j', j[0]);
      b.addEventListener('click', function () { jeito = j[0]; marcaJeito(); });
      jeitoEl.appendChild(b);
    });
    var rod = document.createElement('div'); rod.className = 'rod';
    var canc = document.createElement('button'); canc.type = 'button'; canc.textContent = 'Cancelar';
    canc.addEventListener('click', fechaSeletor);
    okEl = document.createElement('button'); okEl.type = 'button'; okEl.className = 'ok';
    okEl.addEventListener('click', confirma);
    rod.appendChild(canc); rod.appendChild(okEl);
    p.appendChild(h); p.appendChild(s); p.appendChild(listaEl); p.appendChild(jeitoEl); p.appendChild(rod);
    seletor.appendChild(p);
    seletor.addEventListener('mousedown', function (e) { if (e.target === seletor) fechaSeletor(); });
    document.addEventListener('keydown', function (e) {
      if (!seletor.classList.contains('on')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechaSeletor(); }
      else if (e.key === 'Enter' && !okEl.disabled) { e.preventDefault(); e.stopPropagation(); confirma(); }
    }, true);

    document.body.appendChild(vista); document.body.appendChild(seletor); document.body.appendChild(botao);
    window.addEventListener('resize', function () { if (vista.classList.contains('on')) desenhaGrade(); });
  }

  // Espera o terminal do ttyd (window.term) e o corpo da página, como os outros scripts.
  var tentativas = 0, tempo = setInterval(function () {
    if ((window.term && document.body) || ++tentativas > 100) {
      clearInterval(tempo);
      if (window.term && document.body) { t = window.term; inicia(); }
    }
  }, 100);
})();
