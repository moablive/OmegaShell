// CloudShell — entrada direta na tela de Sessões (12/11/2026, pedido do dono: "não ter mais o botão início e não ter os
// botões sh, mostrar apenas as sessões direto"). Até então este arquivo desenhava a página inicial ("Para onde vamos?",
// cartões Ω Sessões e 🧾 Scripts ~/sh, botão ⌂ no canto), criada em 27/10/2026; ela saiu inteira. Os ~/sh o Claude roda
// sozinho (Regra 17 do Ômega) e aparecem no cartão 🧾 Scripts ~/sh do Parlamento, no Escritórios 3D.
// Fonte da documentação: Google Doc "Projeto - Astral Wave ／ CloudShell", pasta 📦 Documentação do servidor do Drive.
//
// O que ficou aqui: carregar os outros scripts da página, levar para a aba omega (Sessões) ao abrir e conferir a
// versão da página. O login (LoginHUB + 2FA) e o ttyd não mudam.
(function () {
  'use strict';

  // Viewport (18/11/2026, pedido do dono: "ajustar todo o omega shell para mobile"; plano do 🎨 UI): a página do ttyd
  // não tem <meta name=viewport>, e o celular desenhava tudo a 980 px e encolhia (texto ilegível; os @media de
  // sessoes.js e botoes.js nunca disparavam). O sub_filter do nginx está no limite, então ela entra por aqui.
  // Sem maximum-scale/user-scalable: o pinça-zoom continua (HIG, ampliação até 200%). viewport-fit=cover libera o
  // env(safe-area-inset-*); interactive-widget=resizes-content faz o teclado virtual encolher o terminal, não cobri-lo.
  // No computador width=device-width é o comportamento que já havia.
  if (!document.querySelector('meta[name=viewport]')) {
    var vp = document.createElement('meta');
    vp.name = 'viewport';
    vp.content = 'width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content';
    (document.head || document.documentElement).appendChild(vp);
  }

  // Som de clique (30/12/2026, pedido do dono: "o mesmo que o LoginHUB usa"): o "tic" do toque.rs da tela do LoginHUB,
  // com as mesmas notas, volume e tempos. Sintetizado (Web Audio), sem arquivo; sem áudio, tudo segue igual.
  // Um ouvinte só, no documento e na CAPTURA: vários botões daqui param o evento (stopPropagation) no próprio clique.
  // As abas da barra são desenho do terminal, não botões: o botoes.js (barraClique) chama window.csTic.
  var SOM_ALVO = 'button,[role="button"],input[type="submit"],input[type="button"],summary,a[href],#cs-dp label,' +
    '#css .ord span,#css .fx,#css .ac span,#csb .mv,#csv .conf span';
  var SOM_MUDO = ':disabled,[aria-disabled="true"],.off,#csb .b.x';
  var somCtx = null, somUltimo = 0;
  function somNota(freq, ini) {
    var i = somCtx.currentTime + ini, o = somCtx.createOscillator(), g = somCtx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, i);
    g.gain.exponentialRampToValueAtTime(0.12, i + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, i + 0.07);
    o.connect(g); g.connect(somCtx.destination);
    o.start(i); o.stop(i + 0.08);
  }
  function tic() {
    var agora = Date.now();
    if (agora - somUltimo < 40) return;   // o clique num <label> se repete no campo dele: um som só
    somUltimo = agora;
    try {
      if (!somCtx) somCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (somCtx.state !== 'running') { var p = somCtx.resume(); if (p && p.catch) p.catch(function () {}); }
      somNota(880, 0); somNota(1320, 0.045);
    } catch (e) {}
  }
  window.csTic = tic;
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest && e.target.closest(SOM_ALVO);
    // só toque/clique de verdade (detail 0 = Enter/Espaço num botão focado ou click() de programa: sem som)
    if (el && e.detail > 0 && !el.matches(SOM_MUDO)) tic();
  }, true);

  // A tela de Sessões (sessoes.js) entra por aqui: o sub_filter do nginx.conf já está no limite de tamanho.
  // logos.js (os logos dos servidores embutidos, gerado por pwa/servidores/gerar-logos.sh) vem antes, em ordem.
  // rede.js (30/10/2026): conexão que não trava na troca de Wi-Fi.
  // botoes.js também entra por aqui desde 20/11/2026, e todos com a versão no endereço (__CS_V__ = resumo dos scripts,
  // posto no build pelo Dockerfile; o nginx põe a mesma no endereço deste arquivo): a Cloudflare e o navegador
  // guardavam os scripts por até 4 h e a página seguia com o código velho depois de um deploy.
  // Divisão da tela (10/12/2026): cada painel é um iframe desta página com ?painel=<id>; o painel abre direto na aba
  // pedida (sem capa nem tela de Sessões) e carrega o divisao.js só para repassar à página principal o ⌥ V / ⫼ Dividir (o botão ▦ é só da principal).
  var painel = false;
  try { painel = !!new URLSearchParams(location.search).get('painel'); } catch (e) {}
  // voz.js (28/12/2026): a tela da Sessão por voz, aberta pelo ＋ do cartão do servidor (sessoes.js).
  ['/botoes.js', '/logos.js', '/sessoes.js', '/rede.js', '/voz.js'].concat(['/divisao.js']).forEach(function (u) {
    var ss = document.createElement('script'); ss.src = u + '?v=__CS_V__'; ss.async = false;
    (document.head || document.documentElement).appendChild(ss);
  });

  var t;
  function digita(d) {
    if (!t) t = window.term;
    if (!t) return;
    if (t.input) t.input(d, true);
    else t._core.coreService.triggerDataEvent(d, true);
  }
  // \e[94~ = User5 do tmux.conf: select-window na omega, onde a tela de Sessões (sessoes.js) fica na frente.
  function sessoes() { digita('\x1b[94~'); }
  window.csSessoes = sessoes;   // o ☰ da barra (botoes.js, tipo "inicio") também traz para cá

  // O tmux diz a aba ativa no attach e a cada troca (evento "aba" do botoes.sh esconde). Página recém-aberta: vai
  // para as Sessões, esteja onde estiver. Recarga automática (versão nova, rede): fica na aba em que estava.
  // A janela conselho não tem tela: cair nela (fechar outra aba) também leva às Sessões.
  // A aba fixa sh também (12/11/2026, pedido do dono: "o painel bugou voltando ao sh e ele deveria sempre retornar ao
  // início"): ao fechar uma aba o tmux caía nela, vizinha da omega, e a tela Scripts ~/sh aparecia. Agora a sh nunca
  // fica na frente no OmegaShell; os ~/sh se veem no Parlamento do Escritórios 3D.
  var recarga = false, primeira = true;
  try { recarga = sessionStorage.getItem('cs-recarga') === '1'; sessionStorage.removeItem('cs-recarga'); } catch (e) {}

  // Capa de abertura (17/11/2026, pedido do dono: "exibe algumas telas de terminal ainda… ir direto"): entre a página
  // abrir e a tela de Sessões entrar, o terminal aparecia cru — o ssh conectando, o attach do tmux e a aba que
  // tinha ficado na frente da última vez. A capa cobre o terminal até o tmux dizer a aba ativa; indo para as
  // Sessões, fica até a troca de aba. Abaixo da tela de Sessões (#css, z-index 15). Teto de 8 s: erro do login
  // ("sem a chave do awlsrv", "sem conta do LoginHUB") sai no terminal e precisa ser visto.
  var CAPA_TETO_MS = 8000;
  var capa = document.createElement('div');
  capa.id = 'cs-capa';
  capa.style.cssText = 'position:fixed;inset:0;z-index:14;display:flex;align-items:center;justify-content:center;' +
    'color:rgba(242,242,247,.6);font:600 14px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;' +
    'letter-spacing:.04em;background:radial-gradient(1100px 520px at 50% 0%,rgba(124,77,255,.20),transparent 60%),#0b0b14';
  capa.textContent = 'Ω OmegaShell · abrindo…';
  function tiraCapa() { if (capa) { capa.remove(); capa = null; } }
  if (painel) capa = null;
  else {
    (document.body || document.documentElement).appendChild(capa);
    setTimeout(tiraCapa, CAPA_TETO_MS);
  }

  window.addEventListener('cs-menu', function (ev) {
    var m = ev.detail;
    if (!m || m.tipo !== 'aba') return;
    var abrir = primeira && !recarga;
    primeira = false;
    if (painel) return;   // painel da divisão fica na aba que pediu, mesmo a omega ou a sh
    // Indo para as Sessões: a capa espera o "aba" da omega (a tela de Sessões entra na mesma hora, por cima).
    if (m.w !== 'omega' && (abrir || m.w === 'conselho' || m.w === 'sh')) sessoes();
    else tiraCapa();
  });

  // Página nova no servidor (27/10/2026): reconstruir o container só reconecta o terminal, e a página continuava
  // com os scripts velhos até um Cmd+R. A cada 20 s confere a versão (ETag) dos scripts da página; mudou, ela
  // recarrega sozinha — sem tecla nos últimos 8 s, para não cortar o que se digita — e volta direto ao terminal
  // (as abas e sessões tmux continuam no servidor).
  var versao = null, tecla = 0;
  document.addEventListener('keydown', function () { tecla = Date.now(); }, true);
  function confere() {
    Promise.all(['/botoes.js', '/inicio.js', '/sessoes.js', '/logos.js', '/rede.js', '/divisao.js', '/voz.js'].map(function (u) {
      return fetch(u, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
        return r.ok ? (r.headers.get('etag') || r.headers.get('last-modified') || '') : '';
      });
    })).then(function (v) {
      v = v.join('|');
      if (v.indexOf('||') >= 0 || v.charAt(0) === '|') return;   // servidor voltando: confere na próxima
      if (versao === null) { versao = v; return; }
      if (v !== versao && Date.now() - tecla > 8000) {
        try { sessionStorage.setItem('cs-recarga', '1'); } catch (e) {}
        location.reload();
      }
    }).catch(function () {});
  }
  setTimeout(confere, 3000);
  setInterval(confere, 20000);
})();
