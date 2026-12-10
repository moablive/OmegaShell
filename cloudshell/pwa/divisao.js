// CloudShell — divisão da tela em quantos painéis se quiser (10/12/2026, pedido do dono: "dividir as telas em quantas
// janelas eu quiser e selecionar as abas; crie esse novo botão para isso").
// Fonte da documentação: Google Doc "Projeto - Astral Wave ／ CloudShell", pasta 📦 Documentação do servidor do Drive.
//
// O botão ▦ (canto da tela, acima do ⌥⇥) pede ao tmux a lista de abas (tecla \e[85~ = User14 → host/botoes.sh abas →
// OSC 7717 {tipo:"divisao"} → botoes.js → evento cs-menu) e pergunta QUAL ABA vai no painel novo: uma das abertas, uma
// aba nova de terminal ou uma nova sessão (omega nova). O 1º clique divide (painel 1 = a aba de agora); cada clique
// seguinte, ou o ＋ da barra, acrescenta outro painel; o ⇄ de cada painel troca a aba dele. Cada painel é um iframe desta mesma página com
// ?painel=<id>&aba=<nº da janela tmux>: o nginx passa os dois ao ssh e o host/sessao.sh anexa uma sessão do mesmo grupo
// do tmux (as abas são as mesmas, mas cada painel tem a sua aba atual e a sua barra de abas, então trocar de aba num
// painel não mexe nos outros). Sair da divisão remove os iframes: as sessões de painel somem sozinhas no host, e as
// abas e o que roda nelas continuam como estavam. O terminal principal fica por baixo, intacto.
(function () {
  'use strict';

  // Dentro de um painel não há botão nem divisão dentro de divisão: o ⌥ V e o ⫼ Dividir do menu daquele painel mandam a
  // lista de abas para a página principal, que abre o seletor (acrescenta um painel).
  var emPainel = false;
  try { emPainel = !!new URLSearchParams(location.search).get('painel'); } catch (e) {}
  if (emPainel) {
    window.addEventListener('cs-menu', function (ev) {
      var m = ev.detail;
      if (m && m.tipo === 'divisao' && window.parent !== window) {
        try { window.parent.postMessage({ cs: 'divisao', m: m }, location.origin); } catch (e) {}
      }
    });
    return;
  }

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
    '#cs-dp .sep{margin:6px 10px 2px;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:rgba(242,242,247,.45)}',
    '#cs-dp .srv{display:flex;align-items:center;gap:8px;margin:8px 8px 2px;font-size:11px;font-weight:600;color:#b388ff;letter-spacing:.03em}',
    '#cs-dp .srv img,#cs-dv .cab img{height:20px;max-width:46px;object-fit:contain;flex:none}',
    '#cs-dp .srv i,#cs-dv .cab i{font-style:normal;width:20px;height:20px;border-radius:6px;background:rgba(255,255,255,.12);display:inline-flex;align-items:center;justify-content:center;font-size:11px;flex:none}',
    '#cs-dp label .pt{width:9px;height:9px;border-radius:50%;flex:none;background:rgba(255,255,255,.2)}',
    '#cs-dp label .ia{flex:none;width:22px;height:22px;display:flex;align-items:center;justify-content:center}',
    '#cs-dp label .ia svg{width:22px;height:22px}',
    '#cs-dp .jeito{display:flex;gap:6px;align-items:center;margin-bottom:12px;font-size:12px;color:rgba(242,242,247,.6)}',
    '#cs-dp .jeito button.sel{background:rgba(179,136,255,.3);border-color:rgba(179,136,255,.8)}',
    '#cs-dp .rod{display:flex;gap:8px;justify-content:flex-end}',
    '#cs-dp .rod .ok{background:#b388ff;color:#14141f;border-color:#b388ff}',
    '#cs-dp .rod .ok[disabled]{opacity:.4;cursor:default}',
    '@media (max-width:600px){#cs-div{right:auto;left:64px;bottom:calc(14px + env(safe-area-inset-bottom));min-width:44px;',
    'min-height:44px;padding:0 12px;border-radius:16px;font-size:15px;opacity:.92}}'
  ].join('');

  var t, botao, vista, grade, titulo, seletor, listaEl, jeitoEl, okEl, tituloSel;
  var paineis = [];          // { aba, nome, id, el, fr }
  var jeito = 'colunas';     // grade | colunas | linhas
  var contador = 0;
  var espera = null;
  var modo = null;           // null = acrescentar um painel; um painel = trocar a aba dele
  var abasDaVez = [];

  function digita(d) {
    if (!t) t = window.term;
    if (!t) return;
    if (t.input) t.input(d, true);
    else t._core.coreService.triggerDataEvent(d, true);
  }

  function novoId() { contador++; return 'd' + contador + Math.random().toString(36).slice(2, 5); }

  // Servidor da aba pelo prefixo do nome da janela (o mesmo da barra de abas do tmux): logo e nome do servidor.
  var SERVIDORES = [
    ['awlsrv', 'awlsrv', 'awlsrv'], ['bf', 'srv2', 'srv2'],
    ['mac', 'mac', 'mac'], ['pdv', 'pdv-casadecarnes', 'PDV Casa de Carnes']
  ];
  var IA = { claude: 1, gemini: 1, terminal: 1 };   // tipos que têm logo em window.csIcone
  function servidorDe(nome) {
    for (var i = 0; i < SERVIDORES.length; i++) if (nome.indexOf(SERVIDORES[i][0] + '-') === 0) return SERVIDORES[i];
    return null;
  }
  function rotuloDe(a) {
    if (a.nome) return a.nome;
    var sv = servidorDe(a.n);
    return sv ? a.n.slice(sv[0].length + 1) : a.n;
  }
  function logoEl(sv) {
    var src = sv && window.csLogos && window.csLogos[sv[1]];
    if (src) { var im = document.createElement('img'); im.src = src; im.alt = sv[2]; return im; }
    var i = document.createElement('i'); i.textContent = sv ? sv[2].charAt(0).toUpperCase() : 'Ω'; return i;
  }

  // ---------- painéis ----------
  function desenhaGrade() {
    var n = paineis.length, cols, rows;
    if (jeito === 'colunas') { cols = n; rows = 1; }
    else if (jeito === 'linhas') { cols = 1; rows = n; }
    else { cols = Math.ceil(Math.sqrt(n)); rows = Math.ceil(n / cols); }
    // Celular em pé: uma coluna só, senão cada painel fica com poucas colunas de texto.
    if (window.innerWidth <= 600) { cols = 1; rows = n; }
    grade.style.gridTemplateColumns = 'repeat(' + cols + ',minmax(0,1fr))';
    grade.style.gridTemplateRows = 'repeat(' + Math.max(rows, 1) + ',minmax(0,1fr))';
    titulo.textContent = '▦ Divisão · ' + n + (n === 1 ? ' painel' : ' painéis');
    botao.classList.toggle('on', vista.classList.contains('on'));
  }

  function criaPainel(aba, nome, sv) {
    var id = novoId();
    var el = document.createElement('div'); el.className = 'pn';
    var cab = document.createElement('div'); cab.className = 'cab';
    var nm = document.createElement('span'); nm.textContent = nome;
    var lg = logoEl(sv);
    var tr = document.createElement('button'); tr.type = 'button'; tr.textContent = '⇄'; tr.title = 'Trocar a aba deste painel';
    var x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.title = 'Tirar este painel';
    var fr = document.createElement('iframe');
    fr.title = 'Painel ' + nome;
    fr.setAttribute('allow', 'clipboard-read; clipboard-write');
    fr.src = '/?painel=' + id + '&aba=' + aba;
    cab.appendChild(lg); cab.appendChild(nm); cab.appendChild(tr); cab.appendChild(x); el.appendChild(cab); el.appendChild(fr);
    var p = { aba: aba, nome: nome, sv: sv, id: id, el: el, fr: fr };
    x.addEventListener('click', function () { tira(p); });
    tr.addEventListener('click', function () { modo = p; pede(); });
    cab.addEventListener('click', function () { try { fr.contentWindow.focus(); } catch (e) {} });
    return p;
  }

  function tira(p) {
    var i = paineis.indexOf(p);
    if (i < 0) return;
    paineis.splice(i, 1);
    p.el.remove();          // o iframe some: o ssh do painel cai e a sessão filha é removida no host
    if (paineis.length < 2) sai(); else desenhaGrade();
  }

  function foca(p) { setTimeout(function () { try { p.fr.contentWindow.focus(); } catch (e) {} }, 500); }

  function sai() {
    paineis.forEach(function (p) { p.el.remove(); });
    paineis = [];
    vista.classList.remove('on');
    botao.classList.remove('on');
    if (t && t.focus) t.focus();
  }

  // ---------- seletor: qual aba vai no painel ----------
  function nomeDe(v) {
    if (v === 'n') return 'nova aba · terminal';
    if (v === 's') return 'nova sessão';
    var a = abasDaVez.filter(function (x) { return x.id === v; })[0];
    return a ? rotuloDe(a) : 'aba ' + v;
  }
  function svDe(v) {
    var a = abasDaVez.filter(function (x) { return x.id === v; })[0];
    return a ? servidorDe(a.n) : null;
  }

  function atualizaOk() {
    var c = listaEl.querySelector('input:checked');
    okEl.disabled = !c;
    okEl.textContent = !c ? 'Escolha uma aba' : (modo ? 'Trocar por ' : 'Pôr em novo painel: ') + nomeDe(c.value);
  }
  function marcaJeito() {
    Array.prototype.forEach.call(jeitoEl.querySelectorAll('button'), function (b) {
      b.classList.toggle('sel', b.getAttribute('data-j') === jeito);
    });
  }
  function linha(valor, texto, nota, marcada, a) {
    var lb = document.createElement('label');
    var rd = document.createElement('input'); rd.type = 'radio'; rd.name = 'cs-dv-aba'; rd.value = valor; rd.checked = !!marcada;
    lb.appendChild(rd);
    if (a) {
      // Logos oficiais do Claude e do Gemini (os mesmos da tela de Sessões, expostos pelo botoes.js em window.csIcone):
      // SVG de texto fixo do próprio script, achado pela chave; o nome vindo do tmux nunca vira HTML.
      var ic = document.createElement('span'); ic.className = 'ia';
      var svg = window.csIcone && Object.prototype.hasOwnProperty.call(IA, a.ia) && window.csIcone[a.ia];
      if (svg) ic.innerHTML = svg; else ic.textContent = '▫️';
      var pt = document.createElement('span'); pt.className = 'pt'; if (a.cor) pt.style.background = a.cor;
      lb.appendChild(ic); lb.appendChild(pt);
    }
    var sp = document.createElement('span'); sp.textContent = texto;
    lb.appendChild(sp);
    if (nota) { var em = document.createElement('em'); em.textContent = nota; lb.appendChild(em); }
    rd.addEventListener('change', atualizaOk);
    lb.addEventListener('dblclick', function () { rd.checked = true; atualizaOk(); confirma(); });
    listaEl.appendChild(lb);
    return rd;
  }
  function sec(txt) { var d = document.createElement('div'); d.className = 'sep'; d.textContent = txt; listaEl.appendChild(d); }

  function abreSeletor(abas) {
    abasDaVez = abas;
    listaEl.textContent = '';
    var emUso = paineis.map(function (p) { return p.aba; });
    if (modo) emUso = emUso.filter(function (a) { return a !== modo.aba; });
    // Pré-marca a 1ª aba que ainda não está em painel (a aba de agora já vai ser o painel 1 na 1ª divisão).
    var atual = abas.filter(function (a) { return a.ativa; })[0];
    if (!vista.classList.contains('on') && atual) emUso.push(atual.id);
    var marcou = false;
    // Abas por servidor, cada grupo com o logo dele; as fixas (omega, sh, conselho) e as sem prefixo em "OmegaShell".
    var grupos = [];
    SERVIDORES.concat([[null, null, 'OmegaShell']]).forEach(function (sv) {
      var itens = abas.filter(function (a) {
        var s2 = servidorDe(a.n);
        return sv[0] ? (s2 && s2[0] === sv[0]) : !s2;
      });
      if (itens.length) grupos.push([sv, itens]);
    });
    grupos.forEach(function (g) {
      var h = document.createElement('div'); h.className = 'srv';
      h.appendChild(logoEl(g[0][0] ? g[0] : null)); h.appendChild(document.createTextNode(g[0][2]));
      listaEl.appendChild(h);
      g[1].forEach(function (a) {
        var uso = emUso.indexOf(a.id) >= 0;
        var m = !marcou && !uso && !(modo && modo.aba === a.id);
        if (m) marcou = true;
        linha(a.id, rotuloDe(a), a.ativa ? 'aberta agora' : (uso ? 'já num painel' : ''), m, a);
      });
    });
    sec('Abrir uma nova');
    linha('n', '➕ Nova aba — terminal', 'shell novo', !marcou);
    linha('s', '➕ Nova sessão — Claude, Gemini…', 'abre o omega nova', false);
    tituloSel.textContent = modo ? '⇄ Trocar a aba do painel' : (vista.classList.contains('on') ? '＋ Novo painel' : '▦ Dividir a tela');
    jeitoEl.style.display = vista.classList.contains('on') || modo ? 'none' : 'flex';
    marcaJeito(); atualizaOk();
    seletor.classList.add('on');
    var m1 = listaEl.querySelector('input:checked'); if (m1) m1.focus();
  }
  function fechaSeletor() {
    seletor.classList.remove('on'); modo = null;
    if (!vista.classList.contains('on') && t && t.focus) t.focus();
  }

  function confirma() {
    var c = listaEl.querySelector('input:checked');
    if (!c) return;
    var v = c.value, nome = nomeDe(v);
    if (modo) {
      var velho = modo, i = paineis.indexOf(velho);
      var novo = criaPainel(v, nome, svDe(v));
      paineis[i] = novo;
      grade.replaceChild(novo.el, velho.el);
      foca(novo);
    } else {
      if (!vista.classList.contains('on')) {
        // 1ª divisão: o painel 1 é a aba que estava na tela.
        var atual = abasDaVez.filter(function (a) { return a.ativa; })[0] || abasDaVez[0];
        if (atual) { var p1 = criaPainel(atual.id, rotuloDe(atual), servidorDe(atual.n)); paineis.push(p1); grade.appendChild(p1.el); }
        vista.classList.add('on');
      }
      var pn = criaPainel(v, nome, svDe(v));
      paineis.push(pn); grade.appendChild(pn.el);
      foca(pn);
    }
    fechaSeletor();
    desenhaGrade();
  }

  // Pede a lista ao tmux; sem resposta em 2 s (host sem a tecla nova), avisa em vez de ficar parado.
  function pede() {
    if (espera) return;
    espera = setTimeout(function () {
      espera = null; modo = null;
      botao.title = 'Sem resposta do servidor: o tmux ainda não tem a tecla da divisão (reinstalar o host do OmegaShell).';
      botao.textContent = '▦ ?';
      setTimeout(function () { botao.textContent = '▦'; }, 3000);
    }, 2000);
    digita('\x1b[85~');
  }

  function recebeLista(m) {
    if (!m || m.tipo !== 'divisao' || !Array.isArray(m.a)) return;
    clearTimeout(espera); espera = null;
    modo = modo && paineis.indexOf(modo) >= 0 ? modo : null;
    abreSeletor(m.a.map(function (a) { return { id: String(a.id), n: String(a.n), ativa: !!a.ativa, ia: String(a.ia || ''), cor: String(a.cor || ''), nome: String(a.nome || '') }; }));
  }
  window.addEventListener('cs-menu', function (ev) { recebeLista(ev.detail); });
  window.addEventListener('message', function (ev) {
    if (ev.origin !== location.origin || !ev.data || ev.data.cs !== 'divisao') return;
    // Vem de um painel: acrescenta um painel (a lista é a das abas, igual para todos).
    if (!vista.classList.contains('on') && !paineis.length) return;
    modo = null; recebeLista(ev.data.m);
  });

  function inicia() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

    botao = document.createElement('button'); botao.id = 'cs-div'; botao.type = 'button'; botao.tabIndex = -1;
    botao.textContent = '▦'; botao.title = 'Dividir a tela: acrescenta um painel e pergunta qual aba (ou uma nova) vai nele';
    botao.addEventListener('mousedown', function (e) { e.preventDefault(); });
    botao.addEventListener('click', function () { modo = null; pede(); });

    vista = document.createElement('div'); vista.id = 'cs-dv';
    var bar = document.createElement('div'); bar.className = 'bar';
    titulo = document.createElement('b');
    var mais = document.createElement('button'); mais.type = 'button'; mais.textContent = '＋ Novo painel';
    mais.addEventListener('click', function () { modo = null; pede(); });
    var fim = document.createElement('button'); fim.type = 'button'; fim.className = 'sai'; fim.textContent = '✕ Sair da divisão';
    fim.addEventListener('click', sai);
    bar.appendChild(titulo);
    [['grade', '▦ Grade'], ['colunas', '▥ Colunas'], ['linhas', '▤ Linhas']].forEach(function (j) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = j[1];
      b.addEventListener('click', function () { jeito = j[0]; desenhaGrade(); });
      bar.appendChild(b);
    });
    bar.appendChild(mais); bar.appendChild(fim);
    grade = document.createElement('div'); grade.className = 'grade';
    vista.appendChild(bar); vista.appendChild(grade);

    seletor = document.createElement('div'); seletor.id = 'cs-dp';
    var p = document.createElement('div'); p.className = 'p';
    tituloSel = document.createElement('h2');
    var s = document.createElement('p'); s.className = 's';
    s.textContent = 'Qual aba vai neste painel? Escolha uma aberta, ou abra uma nova.';
    listaEl = document.createElement('div'); listaEl.className = 'l';
    jeitoEl = document.createElement('div'); jeitoEl.className = 'jeito';
    jeitoEl.appendChild(document.createTextNode('Dividir:'));
    [['colunas', '▥ Lado a lado'], ['linhas', '▤ Um embaixo do outro']].forEach(function (j) {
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
    p.appendChild(tituloSel); p.appendChild(s); p.appendChild(listaEl); p.appendChild(jeitoEl); p.appendChild(rod);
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
