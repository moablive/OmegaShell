// OmegaShell — tela "🎙️ Sessão por voz" (28/12/2026, pedido do dono, por voz: "um botão de mais que inicia uma sessão
// por áudio, para eu bater papo com ele pelo microfone do telefone e ele me responder com base em todos os dados e toda
// a IA do servidor… algo mais dinâmico, sem ter que passar pelo Telegram" + "quero que seja possível selecionar a voz
// dele. Eu não gosto muito dessa voz aqui do Telegram").
//
// Aberta pelo ＋ do cartão do servidor awlsrv (sessoes.js), que passou a oferecer ⌨️ Terminal ou 🎙️ Sessão por voz.
// Arquitetura e decisões: OmegaShell/docs/estudos/sessao-por-voz.md.
//
//   v1  segurar para falar → MediaRecorder → POST /_cs/voz/turno       → espera tudo → toca
//   v2  idem, mas POST /_cs/voz/turno-stream devolve NDJSON e a resposta é FALADA FRASE A FRASE,
//       e existe o modo CONVERSA CONTÍNUA (VAD no navegador) com INTERRUPÇÃO.
//
// Três coisas mudaram de verdade na v2:
//  1. A fala sai antes de o Hermes terminar de escrever. Medido pelo socket, mesma pergunta:
//     20,8 s até o primeiro som na v1 contra 10,6 s na v2.
//  2. Modo mãos-livres: um AudioWorklet não era preciso — AnalyserNode com limiar adaptativo ao
//     ruído do ambiente resolve, e não acrescenta UMA dependência no servidor (era o veredito do
//     plano contra o Pipecat: 0 dependência nova, 0 mudança de perímetro).
//  3. Interrupção (barge-in): falar por cima — ou tocar na tela — para o áudio, CANCELA o turno no
//     servidor (o fetch é abortado, o backend mata o `hermes` e devolve a vaga) e volta a ouvir.
//
// O histórico da conversa fica NO SERVIDOR (a sessão do `hermes chat -c`); esta tela guarda só as bolhas desenhadas e,
// no localStorage, a voz escolhida, o modo e o id da conversa. "↺ Nova conversa" sorteia um id novo = contexto zerado.
//
// ⚠️ Safari/iOS: o som só sai se o AudioContext nascer/retomar dentro de um gesto do dedo. Por isso `destrava()` é
// chamado no primeiro pointerdown (botão de falar, troca de modo, amostra) e nunca depois.
(function () {
  'use strict';

  var CSS = [
    '#csv{position:fixed;inset:0;z-index:25;display:none;flex-direction:column;color:#f2f2f7;',
    'font:500 15px -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;',
    'background:radial-gradient(1100px 520px at 50% 0%,rgba(124,77,255,.20),transparent 60%),',
    'radial-gradient(800px 500px at 90% 100%,rgba(59,201,219,.10),transparent 60%),#0b0b14}',
    '#csv.on{display:flex}',
    '#csv .topo{display:flex;align-items:center;gap:12px;padding:14px 16px calc(10px);flex:none;',
    'padding-top:calc(14px + env(safe-area-inset-top))}',
    '#csv .topo .tt{min-width:0;flex:1}',
    '#csv .marca{font-size:11px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:rgba(242,242,247,.5)}',
    '#csv h1{margin:2px 0 0;font-size:20px;font-weight:700;letter-spacing:-.01em}',
    '#csv .x{all:unset;cursor:pointer;flex:none;width:44px;height:44px;border-radius:14px;display:flex;align-items:center;',
    'justify-content:center;font-size:17px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10)}',
    '#csv .x:hover{background:rgba(255,92,122,.25);border-color:rgba(255,92,122,.6)}',
    // Seletor de voz
    '#csv .vz{flex:none;display:flex;align-items:center;gap:8px;padding:0 16px 10px}',
    '#csv select{all:unset;box-sizing:border-box;flex:1;min-width:0;height:46px;line-height:46px;padding:0 34px 0 14px;border-radius:14px;',
    'background:rgba(36,36,46,.85);border:1px solid rgba(179,136,255,.4);color:#f2f2f7;font:600 15px -apple-system,system-ui,sans-serif;',
    'cursor:pointer;-webkit-appearance:none;appearance:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    // A setinha: o appearance:none tira a do navegador, e sem ela o campo não parece clicável.
    '#csv .vz{position:relative}',
    '#csv .seta{position:absolute;right:72px;top:50%;transform:translateY(-50%);pointer-events:none;font-size:11px;color:rgba(179,136,255,.9)}',
    '#csv select:focus{border-color:#b388ff;box-shadow:0 0 0 3px rgba(179,136,255,.22)}',
    '#csv .amo{all:unset;cursor:pointer;flex:none;width:44px;height:44px;border-radius:14px;display:flex;align-items:center;',
    'justify-content:center;font-size:16px;background:rgba(179,136,255,.16);border:1px solid rgba(179,136,255,.5)}',
    '#csv .amo:disabled{opacity:.4;cursor:default}',
    '#csv .descr{flex:none;padding:0 18px 8px;font-size:12px;color:rgba(242,242,247,.5)}',
    // v2: escolha do modo (segurar x contínuo) e o indicador de estado
    '#csv .mod{flex:none;display:flex;gap:6px;padding:0 16px 8px}',
    '#csv .mod button{all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-height:44px;display:flex;align-items:center;',
    'justify-content:center;gap:7px;border-radius:13px;font-size:13.5px;font-weight:600;text-align:center;padding:0 8px;',
    'background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);color:rgba(242,242,247,.72)}',
    '#csv .mod button.sel{background:rgba(179,136,255,.20);border-color:rgba(179,136,255,.65);color:#f2f2f7}',
    '#csv .est{flex:none;display:flex;align-items:center;justify-content:center;gap:8px;margin:0 16px 8px;min-height:34px;',
    'border-radius:12px;font-size:13px;font-weight:600;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);',
    'color:rgba(242,242,247,.6)}',
    '#csv .est .pt{width:9px;height:9px;border-radius:50%;background:rgba(242,242,247,.4);flex:none}',
    '#csv .est.ouvindo{background:rgba(105,219,124,.14);border-color:rgba(105,219,124,.45);color:#9fe8ab}',
    '#csv .est.ouvindo .pt{background:#69db7c;animation:csv-bate 1.1s ease-in-out infinite}',
    '#csv .est.gravando{background:rgba(255,92,122,.16);border-color:rgba(255,92,122,.5);color:#ffb3c0}',
    '#csv .est.gravando .pt{background:#ff5c7a;animation:csv-bate .6s ease-in-out infinite}',
    '#csv .est.pensando{background:rgba(179,136,255,.14);border-color:rgba(179,136,255,.45);color:#d4bcff}',
    '#csv .est.pensando .pt{background:#b388ff;animation:csv-bate .9s ease-in-out infinite}',
    '#csv .est.falando{background:rgba(59,201,219,.14);border-color:rgba(59,201,219,.45);color:#9fe3ec}',
    '#csv .est.falando .pt{background:#3bc9db;animation:csv-bate .7s ease-in-out infinite}',
    '@keyframes csv-bate{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.6);opacity:.55}}',
    // Conversa
    '#csv .conv{flex:1;min-height:0;overflow:auto;padding:4px 16px 12px;display:flex;flex-direction:column;gap:10px;',
    '-webkit-overflow-scrolling:touch}',
    '#csv .b{max-width:min(88%,620px);padding:11px 15px;border-radius:18px;line-height:1.45;word-break:break-word;',
    'box-shadow:0 8px 24px rgba(0,0,0,.25)}',
    '#csv .b.eu{align-self:flex-end;background:rgba(179,136,255,.88);color:#160f28;border-bottom-right-radius:6px;font-weight:600}',
    '#csv .b.ele{align-self:flex-start;background:rgba(36,36,46,.92);border:1px solid rgba(255,255,255,.10);',
    'border-bottom-left-radius:6px;white-space:pre-wrap}',
    '#csv .b.err{align-self:center;background:rgba(255,92,122,.16);border:1px solid rgba(255,92,122,.45);color:#ffb3c0;',
    'font-size:13.5px;text-align:center}',
    '#csv .b .ms{display:block;margin-top:6px;font:600 11px ui-monospace,Menlo,monospace;color:rgba(242,242,247,.4)}',
    '#csv .b .re{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:6px 12px;',
    'border-radius:10px;font-size:13px;font-weight:600;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14)}',
    // Confirmação de ação de risco: SEMPRE por toque, nunca por voz (a transcrição erra e "sim" por engano
    // em comando destrutivo é inaceitável — mesma regra do modo `dirigindo`).
    '#csv .conf{display:flex;gap:10px;margin-top:10px;flex-wrap:wrap}',
    '#csv .confdica{flex:1 0 100%;font-size:12px;color:rgba(242,242,247,.5);margin-bottom:2px}',
    '#csv .conf span{cursor:pointer;min-height:44px;box-sizing:border-box;display:inline-flex;align-items:center;padding:0 16px;',
    'border-radius:12px;font-size:15px;font-weight:600;background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.14)}',
    '#csv .conf span.sim{background:rgba(105,219,124,.22);border-color:rgba(105,219,124,.5)}',
    '#csv .conf span.nao{background:rgba(255,92,122,.18);border-color:rgba(255,92,122,.45)}',
    '#csv .vazio{margin:auto;text-align:center;color:rgba(242,242,247,.45);font-size:14px;line-height:1.6;padding:0 24px}',
    // Rodapé: o botão grande de falar
    '#csv .pe{flex:none;padding:10px 16px calc(16px + env(safe-area-inset-bottom));display:flex;flex-direction:column;',
    'align-items:center;gap:10px}',
    '#csv .fala{all:unset;box-sizing:border-box;cursor:pointer;width:min(100%,420px);min-height:76px;border-radius:24px;',
    'display:flex;align-items:center;justify-content:center;gap:12px;font-size:18px;font-weight:700;text-align:center;',
    'background:rgba(179,136,255,.90);color:#160f28;border:1px solid transparent;transition:background .15s,transform .1s;',
    '-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}',
    '#csv .fala.grav{background:#ff5c7a;color:#2a0a12;animation:csv-pulsa 1s ease-in-out infinite}',
    '#csv .fala.ocupado{background:rgba(255,255,255,.10);color:rgba(242,242,247,.6);cursor:default}',
    '#csv .fala.parar{background:rgba(255,92,122,.22);color:#ffb3c0;border-color:rgba(255,92,122,.55)}',
    '#csv .fala.escuta{background:rgba(105,219,124,.20);color:#9fe8ab;border-color:rgba(105,219,124,.5)}',
    '@keyframes csv-pulsa{0%,100%{transform:scale(1)}50%{transform:scale(.985)}}',
    '#csv .dica{font-size:12px;color:rgba(242,242,247,.45);text-align:center}',
    "#csv .novo{all:unset;cursor:pointer;box-sizing:border-box;min-height:44px;display:inline-flex;align-items:center;",
    "padding:0 16px;border-radius:12px;font-size:13px;font-weight:600;",
    "color:rgba(242,242,247,.6);background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10)}",
    '@media (prefers-reduced-motion:reduce){#csv .fala.grav{animation:none}#csv .est .pt{animation:none!important}}',
    '@media (min-width:601px){#csv .conv{padding:4px 24px 12px}#csv h1{font-size:24px}}'
  ].join('');

  var CH_VOZ = 'omega-voz-voz', CH_CONV = 'omega-voz-conversa', CH_VISTO = 'omega-voz-visto';
  var CH_MODO = 'omega-voz-modo';
  // Conversa parada há mais de 30 min começa de novo sozinha (achado do 🧭 Tech Lead): o contexto
  // do `hermes chat -c` só cresce, e já eram 86 k tokens de entrada no 2º turno. Sem isto o custo
  // e a latência sobem sem ninguém notar, porque o "↺ Nova conversa" depende de o dono lembrar.
  var OCIOSO_MS = 30 * 60 * 1000;

  // --- VAD: números escolhidos ouvindo, não chutados -------------------------------------------
  var VAD_MS = 50;             // um quadro a cada 50 ms (20 Hz) — rAF seria travado em segundo plano
  var VAD_INICIO_QUADROS = 3;  // 150 ms acima do limiar para contar como "começou a falar"
  var VAD_FATOR = 3.0;         // limiar de início = 3x o ruído de fundo medido
  var VAD_FATOR_FIM = 1.8;     // histerese: sair exige menos energia que entrar
  var VAD_PISO = 0.012;        // chão absoluto: sala silenciosa não deixa o limiar cair a zero
  var VAD_PISO_FIM = 0.008;
  var VAD_SILENCIO_MS = 1000;  // silêncio que fecha o turno (a faixa pedida era 0,8–1,2 s)
  var VAD_MIN_FALA_MS = 400;   // menos que isso é tosse/porta batendo
  var VAD_MAX_FALA_MS = 60000;
  // Interromper exige MUITO mais energia: o cancelamento de eco não é perfeito e a própria voz do
  // alto-falante não pode cancelar o turno sozinha.
  var VAD_FATOR_CORTE = 6.0, VAD_PISO_CORTE = 0.06, VAD_CORTE_QUADROS = 5;
  var CORTE_CARENCIA_MS = 700; // carência depois do início de cada frase (eco do viva-voz)
  var inicioFraseEm = 0;
  // Gravador reciclado quando ninguém fala: evita mandar 30 s de silêncio ao whisper.
  var REC_MAX_OCIOSO_MS = 2500;

  var raiz, conv, pe, botao, sel, descr, amostra, vazio, est, estTxt, modoBtns, dica;
  var modo = 'segurar';                       // 'segurar' | 'continuo'
  // `estado` é o que a tela mostra; `aberto` é coisa diferente (tela no ar ou não). Misturar os
  // dois num valor só já custou um bug: com 'parado' valendo as duas coisas, a fila de áudio
  // recusava tocar no modo segurar-para-falar, porque ali o repouso TAMBÉM era 'parado'.
  var estado = 'ocioso';                      // ocioso | ouvindo | gravando | pensando | falando
  var aberto = false;
  var montado = false, vozes = [];
  var rec = null, pedacos = [], recDesde = 0, fluxoMic = null;
  var gravando = false, t0Grav = 0;
  var aborto = null;                          // AbortController do turno em voo

  function guarda(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lembra(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }

  // Id da conversa: só [a-z0-9], curto, porque vira parte do nome da sessão do `hermes chat -c` no servidor.
  function conversa(nova) {
    var c = nova ? '' : lembra(CH_CONV), visto = parseInt(lembra(CH_VISTO), 10) || 0;
    if (!nova && visto && Date.now() - visto > OCIOSO_MS) c = '';
    if (!/^[a-z0-9]{1,16}$/.test(c)) { c = Math.random().toString(36).slice(2, 10); guarda(CH_CONV, c); }
    guarda(CH_VISTO, String(Date.now()));
    return c;
  }

  function tag(nome, cls, txt, pai) {
    var e = document.createElement(nome);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    if (pai) pai.appendChild(e);
    return e;
  }

  function rola() { conv.scrollTop = conv.scrollHeight; }

  function bolha(cls, txt) {
    if (vazio) { vazio.remove(); vazio = null; }
    var b = tag('div', 'b ' + cls, txt, conv);
    rola();
    return b;
  }

  // Pergunta de confirmação: o Hermes pede permissão em texto; a resposta vai por TOQUE, como turno de texto.
  var PEDE_PERMISSAO = /(posso (seguir|aplicar|rodar|executar|continuar)|confirma[r]?\?|autoriza[r]?\?|deseja que eu|quer que eu)/i;
  // 🔴 Enquanto houver ✅/✖ na tela, o microfone fica DESARMADO. Sem isto o modo mãos
  // livres religava o VAD com a pergunta de permissão na tela, e um "pode sim" falado — ou
  // alucinado pelo whisper, que de propósito não filtra "sim"/"pode"/"para" — entrava como
  // turno normal na mesma sessão e valia como consentimento (achado do 🛡️ SEC). A regra da
  // casa é que confirmação de risco NUNCA depende de transcrição.
  var aguardandoConfirma = false;
  function talvezConfirma(b, texto) {
    if (!PEDE_PERMISSAO.test(texto)) return;
    aguardandoConfirma = true;
    if (modo === 'continuo') { trocaModo('segurar'); }
    var c = tag('div', 'conf', null, b);
    tag('div', 'confdica', 'Responda tocando — por voz não vale.', c);
    [['sim', '✅ Pode', 'Sim, pode seguir.'], ['nao', '✖ Não', 'Não, não faça isso.']].forEach(function (x) {
      var sp = tag('span', x[0], x[1], c);
      sp.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        aguardandoConfirma = false;
        c.remove();
        bolha('eu', x[2]);
        turnoTexto(x[2]);
      });
    });
    rola();
  }

  // ------------------------------------------------------------------ saída de áudio (Web Audio)
  //
  // Por que Web Audio e não vários <audio>: as frases chegam uma a uma e precisam tocar COLADAS.
  // Com elemento <audio> por frase há um buraco audível na troca (carregar + play assíncrono) e não
  // dá para parar no mesmo instante — e parar no mesmo instante é o que a interrupção exige.
  // Aqui cada frase é agendada em `proximoInicio`, que é o fim exato da anterior.

  var ctx = null, ganho = null, fontes = [], proximoInicio = 0;
  var pendentes = 0, fluxoAcabou = true, correnteDecode = null;
  // Decodificar é assíncrono: uma frase já em decodificação quando a interrupção chega tocaria
  // DEPOIS de tudo parar. A geração invalida o que estava no ar.
  var geracao = 0;

  function ctxAudio() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      ganho = ctx.createGain();
      ganho.connect(ctx.destination);
      correnteDecode = Promise.resolve();
    }
    if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) {} }
    return ctx;
  }

  // Safari/iOS: tem de acontecer DENTRO do gesto do dedo, uma vez. Um buffer de 1 amostra basta.
  function destrava() {
    var c = ctxAudio();
    if (!c) return;
    try {
      var b = c.createBuffer(1, 1, 22050), f = c.createBufferSource();
      f.buffer = b; f.connect(ganho); f.start(0);
    } catch (e) {}
  }

  function b64Buffer(dataUrl) {
    var bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }

  function decodePromessa(c, ab) {
    return new Promise(function (ok, falhou) {
      var p;
      try { p = c.decodeAudioData(ab, ok, falhou); } catch (e) { falhou(e); return; }
      if (p && p.then) p.then(ok, falhou);       // Safari antigo só tem a forma com callback
    });
  }

  // Enfileira UMA frase. A corrente de promessas garante a ORDEM: decodeAudioData devolve quando
  // quer, e sem a corrente a frase 3 (curta) tocaria antes da 2 (longa).
  function enfileiraFala(dataUrl) {
    var c = ctxAudio();
    if (!c) return;
    pendentes++;
    var minha = geracao;
    correnteDecode = correnteDecode.then(function () {
      if (!aberto || minha !== geracao) return;
      return decodePromessa(c, b64Buffer(dataUrl)).then(function (buf) {
        if (!aberto || minha !== geracao) { pendentes--; return; }
        var f = c.createBufferSource();
        f.buffer = buf;
        f.connect(ganho);
        var quando = Math.max(c.currentTime + 0.04, proximoInicio);
        f.start(quando);
        proximoInicio = quando + buf.duration;
        fontes.push(f);
        // Marca o início REAL desta frase: a carência do barge-in conta de quando ela
        // começa a soar, não de quando foi agendada. (Usar o instante do agendamento
        // desarmava o corte por voz enquanto houvesse fila — a última frase da fila fica
        // a segundos no futuro e a carência nunca vencia.)
        var atraso = Math.max(0, (quando - c.currentTime) * 1000);
        setTimeout(function () { if (minha === geracao) inicioFraseEm = Date.now(); }, atraso);
        poeEstado('falando');
        f.onended = function () {
          var i = fontes.indexOf(f);
          if (i >= 0) fontes.splice(i, 1);
          if (minha !== geracao) return;
          pendentes--;
          if (!pendentes && fluxoAcabou) acabouDeFalar();
        };
      });
    }).catch(function () {
      if (minha !== geracao) return;
      pendentes--;
      if (!pendentes && fluxoAcabou) acabouDeFalar();
    });
  }

  function paraFala() {
    geracao++;
    fontes.forEach(function (f) { try { f.onended = null; f.stop(0); } catch (e) {} });
    fontes = [];
    pendentes = 0;
    proximoInicio = 0;
    if (ctx) correnteDecode = Promise.resolve();
  }

  function acabouDeFalar() {
    proximoInicio = 0;
    if (!aberto) return;
    if (modo === 'continuo') voltaAOuvir();
    else poeEstado('ocioso');
  }

  // ------------------------------------------------------------------ estado visível

  var ROTULO = {
    ocioso: ['', 'pronto — segure o botão e fale'],
    ouvindo: ['ouvindo', 'ouvindo… pode falar'],
    gravando: ['gravando', 'ouvindo você'],
    pensando: ['pensando', 'pensando…'],
    falando: ['falando', 'falando — fale por cima para interromper']
  };

  function poeEstado(e) {
    if (e === 'ocioso' && modo === 'continuo') e = 'ouvindo';
    estado = e;
    var r = ROTULO[e] || ROTULO.ocioso;
    est.className = 'est' + (r[0] ? ' ' + r[0] : '');
    estTxt.textContent = r[1];
    pintaBotao();
  }

  function pintaBotao() {
    botao.classList.remove('grav', 'ocupado', 'parar', 'escuta');
    if (estado === 'pensando' || estado === 'falando') {
      botao.classList.add('parar');
      botao.textContent = '✋ Interromper';
      dica.textContent = 'fale por cima ou toque para interromper';
    } else if (modo === 'continuo') {
      botao.classList.add('escuta');
      botao.textContent = estado === 'gravando' ? '● ouvindo você…' : '👂 Conversa contínua ligada';
      dica.textContent = 'fale quando quiser · ele envia sozinho depois de 1 s de silêncio';
    } else if (gravando) {
      botao.classList.add('grav');
      botao.textContent = '● gravando… solte para enviar';
      dica.textContent = 'segure para falar · solte para enviar · até 2 min por fala';
    } else {
      botao.textContent = '🎙️ Segurar para falar';
      dica.textContent = 'segure para falar · solte para enviar · até 2 min por fala';
    }
  }

  // ------------------------------------------------------------------ microfone e VAD

  function abreMic() {
    if (fluxoMic && fluxoMic.active) return Promise.resolve(fluxoMic);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      return Promise.reject(new Error('este navegador não grava áudio; abra no Safari ou no Chrome'));
    }
    // echoCancellation: primeira linha de defesa para o microfone não ouvir o alto-falante.
    // A segunda (e a que de fato vale) é não gravar enquanto ele fala.
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    }).then(function (f) { fluxoMic = f; return f; });
  }

  function fechaMic() {
    paraVad();
    if (rec) { try { rec.stop(); } catch (e) {} rec = null; }
    pedacos = [];
    if (fluxoMic) { fluxoMic.getTracks().forEach(function (t) { t.stop(); }); fluxoMic = null; }
  }

  var vadTimer = 0, vadAnalisador = null, vadFonte = null, vadDados = null;
  var piso = 0.02, acima = 0, corteAcima = 0, falandoAgora = false, inicioFala = 0, ultimoAlto = 0;

  function ligaVad(fluxo) {
    var c = ctxAudio();
    if (!c || vadTimer) return;
    try {
      vadFonte = c.createMediaStreamSource(fluxo);
      vadAnalisador = c.createAnalyser();
      vadAnalisador.fftSize = 1024;
      vadAnalisador.smoothingTimeConstant = 0.1;
      vadFonte.connect(vadAnalisador);        // NÃO vai ao destino: ouvir-se dá realimentação
    } catch (e) { return; }
    vadDados = new Uint8Array(vadAnalisador.fftSize);
    piso = 0.02; acima = 0; corteAcima = 0; falandoAgora = false;
    vadTimer = setInterval(passoVad, VAD_MS);
  }

  function paraVad() {
    if (vadTimer) { clearInterval(vadTimer); vadTimer = 0; }
    try { vadFonte && vadFonte.disconnect(); } catch (e) {}
    vadFonte = null; vadAnalisador = null; falandoAgora = false; acima = 0; corteAcima = 0;
  }

  function energia() {
    // getByteTimeDomainData existe em todo navegador que tem Web Audio (o Float só a partir do
    // Safari 14.1). 128 é o zero; a conta é o RMS normalizado.
    vadAnalisador.getByteTimeDomainData(vadDados);
    var soma = 0;
    for (var i = 0; i < vadDados.length; i++) {
      var v = (vadDados[i] - 128) / 128;
      soma += v * v;
    }
    return Math.sqrt(soma / vadDados.length);
  }

  function passoVad() {
    if (!vadAnalisador) return;
    var rms = energia(), agora = Date.now();

    // Durante a resposta o microfone só serve para INTERROMPER, com limiar bem mais alto.
    if (estado === 'falando' || estado === 'pensando') {
      // O `echoCancellation` do iOS não cancela áudio tocado pela Web Audio (só <audio> e
      // WebRTC): no viva-voz, o ataque de cada frase passa dos 6x e ele se interromperia
      // sozinho (achado do 🧭 Tech Lead). Os primeiros 700 ms de cada frase não armam o
      // corte — o toque na tela continua funcionando o tempo todo.
      if (agora - inicioFraseEm < CORTE_CARENCIA_MS) { corteAcima = 0; return; }
      if (rms > Math.max(piso * VAD_FATOR_CORTE, VAD_PISO_CORTE)) {
        if (++corteAcima >= VAD_CORTE_QUADROS) { corteAcima = 0; interrompe(true); }
      } else if (corteAcima) { corteAcima--; }
      return;
    }
    if (modo !== 'continuo' || (estado !== 'ouvindo' && estado !== 'gravando')) return;

    var limiar = Math.max(piso * VAD_FATOR, VAD_PISO);
    var limiarFim = Math.max(piso * VAD_FATOR_FIM, VAD_PISO_FIM);

    if (!falandoAgora) {
      // O piso só aprende o RUÍDO: enquanto a energia está perto do limiar, ele congela, senão a
      // própria fala subiria o chão e o VAD ficaria surdo depois de duas frases.
      if (rms < limiar) piso = piso * 0.92 + rms * 0.08;
      if (rms > limiar) {
        if (++acima >= VAD_INICIO_QUADROS) { acima = 0; comecaFalaVad(); }
      } else if (acima) { acima--; }
      if (recDesde && agora - recDesde > REC_MAX_OCIOSO_MS) reciclaGravador();
      return;
    }

    if (rms > limiarFim) ultimoAlto = agora;
    var dur = agora - inicioFala;
    if (dur > VAD_MAX_FALA_MS) { terminaFalaVad(); return; }
    if (agora - ultimoAlto >= VAD_SILENCIO_MS) {
      if (dur - VAD_SILENCIO_MS >= VAD_MIN_FALA_MS) terminaFalaVad();
      else descartaFalaVad();                 // tosse, porta: não vira turno
    }
  }

  function comecaFalaVad() {
    falandoAgora = true;
    inicioFala = ultimoAlto = Date.now();
    poeEstado('gravando');
  }

  function descartaFalaVad() {
    falandoAgora = false;
    reciclaGravador();
    poeEstado('ouvindo');
  }

  function terminaFalaVad() {
    falandoAgora = false;
    if (!rec) { poeEstado('ouvindo'); return; }
    poeEstado('pensando');
    try { rec.stop(); } catch (e) { poeEstado('ouvindo'); }
  }

  // ------------------------------------------------------------------ gravador

  function novoTipo() {
    // Safari não tem webm; Chrome/Firefox não têm mp4. O backend aceita os dois (o whisper lê ambos).
    var ops = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    for (var i = 0; i < ops.length; i++) {
      try { if (window.MediaRecorder && MediaRecorder.isTypeSupported(ops[i])) return ops[i]; } catch (e) {}
    }
    return '';
  }

  function iniciaGravador(fluxo, aoParar) {
    var mt = novoTipo();
    rec = new MediaRecorder(fluxo, mt ? { mimeType: mt } : undefined);
    pedacos = [];
    recDesde = Date.now();
    rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) pedacos.push(ev.data); };
    rec.onstop = function () {
      var blob = new Blob(pedacos, { type: (rec && rec.mimeType) || mt || 'audio/webm' });
      pedacos = []; rec = null; recDesde = 0;
      aoParar(blob);
    };
    // Fatias de 250 ms: sem elas o blob só existe no stop e não dá para reciclar o silêncio.
    rec.start(250);
  }

  // Modo contínuo: o gravador roda o tempo todo (para não perder o começo da palavra), mas é trocado
  // por um novo a cada 2,5 s de silêncio — senão o turno levaria minutos de nada ao whisper.
  function reciclaGravador() {
    if (!fluxoMic || !fluxoMic.active || modo !== 'continuo') return;
    if (rec) { try { rec.ondataavailable = null; rec.onstop = null; rec.stop(); } catch (e) {} rec = null; }
    pedacos = [];
    try { iniciaGravador(fluxoMic, mandaTurno); } catch (e) { rec = null; }
  }

  function voltaAOuvir() {
    if (aguardandoConfirma) { poeEstado('ocioso'); return; }
    if (modo !== 'continuo' || !aberto) { poeEstado('ocioso'); return; }
    poeEstado('ouvindo');
    abreMic().then(function (f) {
      ligaVad(f);
      reciclaGravador();
    }).catch(function (e) {
      modo = 'segurar'; pintaModo(); poeEstado('ocioso');
      bolha('err', String(e.message || e));
    });
  }

  function mandaTurno(blob) {
    // Com ✅/✖ na tela nenhum áudio vira turno: a resposta tem de ser um toque.
    if (aguardandoConfirma) { poeEstado('ocioso'); return; }
    if (blob.size < 2000) { if (modo === 'continuo') voltaAOuvir(); else poeEstado('ocioso'); return; }
    envia(blob);
  }

  // ------------------------------------------------------------------ segurar para falar

  function comecaGravar() {
    if (gravando || modo === 'continuo') return;
    if (estado === 'pensando' || estado === 'falando') { interrompe(false); return; }
    destrava();
    gravando = true;
    pintaBotao();
    poeEstado('gravando');
    abreMic().then(function (fluxo) {
      if (!gravando) return;
      iniciaGravador(fluxo, mandaTurno);
      t0Grav = Date.now();
      setTimeout(function () { if (gravando) paraGravar(); }, 120000);   // teto de 2 min
    }).catch(function (e) {
      gravando = false;
      poeEstado('ocioso');
      bolha('err', String(e.message || e) + ' — libere o microfone nos ajustes do site');
    });
  }

  function paraGravar() {
    if (!gravando) return;
    gravando = false;
    if (Date.now() - t0Grav < 350) {           // toque sem querer
      if (rec) { try { rec.onstop = null; rec.stop(); } catch (e) {} rec = null; }
      pedacos = [];
      poeEstado('ocioso');
      return;
    }
    poeEstado('pensando');
    if (rec) { try { rec.stop(); } catch (e) { poeEstado('ocioso'); } }
    else poeEstado('ocioso');
  }

  // ------------------------------------------------------------------ interrupção (barge-in)

  function interrompe(porVoz) {
    if (estado !== 'pensando' && estado !== 'falando') return;
    paraFala();
    if (aborto) { try { aborto.abort(); } catch (e) {} aborto = null; }   // mata o `hermes` no servidor
    fluxoAcabou = true;
    if (modo !== 'continuo') { poeEstado('ocioso'); return; }
    // Quem interrompeu FALANDO já está no meio da frase: grava daqui, e o silêncio fecha o turno
    // (perde-se o quarto de segundo que o detector levou para ter certeza — é o preço de não
    // gravar enquanto o alto-falante toca). Quem interrompeu por TOQUE volta a só escutar.
    poeEstado(porVoz ? 'gravando' : 'ouvindo');
    abreMic().then(function (f) {
      ligaVad(f);
      reciclaGravador();
      falandoAgora = !!porVoz;
      if (porVoz) inicioFala = ultimoAlto = Date.now();
    }).catch(function () { poeEstado('ocioso'); });
  }

  // ------------------------------------------------------------------ turnos

  function erroDe(r) {
    return r.json().then(function (j) { return j.erro || ('erro ' + r.status); },
                         function () { return r.status === 401 ? 'sessão expirada: recarregue e entre de novo' : 'erro ' + r.status; });
  }

  // Lê o NDJSON conforme chega. Se o navegador for antigo demais para `response.body`, cai no
  // texto inteiro de uma vez — a tela funciona igual, só sem o ganho de latência.
  function leFluxo(r, aoEvento) {
    function linha(l) {
      l = l.trim();
      if (!l) return;
      try { aoEvento(JSON.parse(l)); } catch (e) {}
    }
    if (!r.body || !r.body.getReader || !window.TextDecoder) {
      return r.text().then(function (t) { t.split('\n').forEach(linha); });
    }
    var leitor = r.body.getReader(), dec = new TextDecoder(), resto = '';
    function passo() {
      return leitor.read().then(function (p) {
        if (p.done) { linha(resto); return; }
        resto += dec.decode(p.value, { stream: true });
        var ls = resto.split('\n');
        resto = ls.pop();
        ls.forEach(linha);
        return passo();
      });
    }
    return passo();
  }

  // Freio de turno fantasma: TV ligada ou gente conversando perto fazem o VAD mandar turno
  // atrás de turno que o whisper devolve como ruído — cada um custa GPU. Três seguidos e a
  // tela volta sozinha para "segurar para falar", em vez de ficar moendo o ambiente.
  var ruidoSeguido = 0;
  function contaRuido() {
    ruidoSeguido += 1;
    if (modo !== 'continuo' || ruidoSeguido < 3) return;
    ruidoSeguido = 0;
    trocaModo('segurar');
    bolha('err', 'Muito barulho aqui — voltei para "segurar para falar". Toque no botão quando quiser falar.');
  }

  // Um turno em streaming: desenha o texto frase a frase e toca cada frase assim que o WAV dela chega.
  function corrente(url, opcoes) {
    var bolhaEle = null, falas = [], houveErro = false;
    fluxoAcabou = false;
    poeEstado('pensando');
    aborto = window.AbortController ? new AbortController() : null;
    if (aborto) opcoes.signal = aborto.signal;
    var t0 = Date.now(), t1aFala = 0;

    return fetch(url, opcoes).then(function (r) {
      // 429 logo depois de um barge-in é CORRIDA, não fila cheia: o servidor leva até ~1 s
      // para notar a conexão fechada, matar o `hermes` e soltar a trava da conversa. Sem
      // esta repescagem, interromper falando devolvia "ainda estou respondendo a fala
      // anterior" e a fala do dono ia para o lixo (visto no teste de barge-in).
      if (r.status === 429 && !opcoes.__repescou) {
        opcoes.__repescou = true;
        return new Promise(function (ok) { setTimeout(ok, 1200); })
          .then(function () { return corrente(url, opcoes); })
          .then(function () { return '__repescado'; });
      }
      if (!r.ok) return erroDe(r).then(function (m) { throw new Error(m); });
      return leFluxo(r, function (ev) {
        if (ev.t === 'dito') { bolha('eu', ev.texto); ruidoSeguido = 0; return; }
        if (ev.t === 'ruido') { bolha('err', ev.aviso || 'não entendi'); contaRuido(); return; }
        if (ev.t === 'texto') {
          if (!bolhaEle) bolhaEle = bolha('ele', ev.texto);
          else { bolhaEle.firstChild.nodeValue = bolhaEle.firstChild.nodeValue + ' ' + ev.texto; }
          rola();
          return;
        }
        if (ev.t === 'fala') {
          if (!t1aFala) t1aFala = Date.now() - t0;
          falas.push(ev.audio);
          enfileiraFala(ev.audio);
          return;
        }
        if (ev.t === 'erro') { houveErro = true; bolha('err', ev.erro || 'erro no turno'); return; }
        if (ev.t === 'fim') {
          if (bolhaEle && ev.texto) bolhaEle.firstChild.nodeValue = ev.texto;   // versão consolidada
          if (bolhaEle) {
            // Os dois tempos são medidos AQUI, no relógio de quem está ouvindo: o `ms` do
            // servidor começa depois do ASR e dava "1ª fala 7,3 s · total 6,5 s", que é mentira.
            tag('span', 'ms', (t1aFala ? ('1ª fala ' + (t1aFala / 1000).toFixed(1) + ' s · ') : '') +
              'total ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s', bolhaEle);
            if (falas.length) {
              var re = tag('button', 're', '🔊 Ouvir de novo', bolhaEle);
              re.type = 'button';
              re.addEventListener('click', function (e2) {
                e2.preventDefault(); e2.stopPropagation();
                paraFala(); fluxoAcabou = true;
                falas.forEach(enfileiraFala);
              });
            }
            talvezConfirma(bolhaEle, ev.texto || bolhaEle.textContent || '');
          }
          rola();
        }
      });
    }).then(function (marca) {
      // A repescagem do 429 já rodou um turno inteiro por dentro: fechar de novo aqui
      // chamaria `acabouDeFalar()` duas vezes e religaria o VAD no meio da resposta.
      if (marca === '__repescado') return;
      aborto = null;
      fluxoAcabou = true;
      if (!pendentes) acabouDeFalar();
      else if (houveErro) { /* o que já foi sintetizado ainda toca */ }
    }).catch(function (e) {
      aborto = null;
      fluxoAcabou = true;
      if (e && e.name === 'AbortError') return;            // interrupção: já tratada
      paraFala();
      bolha('err', String(e.message || e));
      if (modo === 'continuo') voltaAOuvir(); else poeEstado('ocioso');
    });
  }

  function envia(blob) {
    corrente('/_cs/voz/turno-stream', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', body: blob,
      headers: { 'Content-Type': (blob.type || 'audio/webm').split(';')[0],
                 'X-Voz-Voz': sel.value, 'X-Voz-Conversa': conversa(false) }
    });
  }

  // Resposta por toque (✅/✖): mesmo turno, sem passar pelo microfone. Confirmação de ação de risco
  // NUNCA depende de transcrição: o whisper erra, e "sim" por engano em comando destrutivo é
  // inaceitável (mesma regra do modo `dirigindo` da casa).
  function turnoTexto(texto) {
    corrente('/_cs/voz/texto-stream', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voz: sel.value, conversa: conversa(false), texto: texto })
    });
  }

  // ------------------------------------------------------------------ vozes

  function pintaDescr() {
    var v = vozes.filter(function (x) { return x.id === sel.value; })[0];
    descr.textContent = v ? v.motor + ' · ' + v.descr : '';
  }

  function carregaVozes() {
    return fetch('/_cs/voz/vozes', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { vozes: [] }; })
      .then(function (d) {
        vozes = (d.vozes || []);
        sel.textContent = '';
        if (!vozes.length) {
          var o = tag('option', null, 'nenhuma voz disponível', sel);
          o.value = 'pt_BR-cadu-medium';
          descr.textContent = 'o servidor de voz não respondeu';
          return;
        }
        var salva = lembra(CH_VOZ);
        vozes.forEach(function (v) {
          var o = tag('option', null, v.nome + ' — ' + v.motor, sel);
          o.value = v.id;
        });
        sel.value = vozes.some(function (v) { return v.id === salva; }) ? salva : vozes[0].id;
        pintaDescr();
      })
      .catch(function () { descr.textContent = 'o servidor de voz não respondeu'; });
  }

  function ouveAmostra() {
    destrava();
    amostra.disabled = true;
    fetch('/_cs/voz/amostra', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voz: sel.value })
    }).then(function (r) {
      if (!r.ok) return erroDe(r).then(function (m) { throw new Error(m); });
      return r.arrayBuffer();
    }).then(function (ab) {
      var c = ctxAudio();
      if (!c) return;
      return decodePromessa(c, ab).then(function (buf) {
        var f = c.createBufferSource(); f.buffer = buf; f.connect(ganho); f.start(0);
      });
    }).catch(function (e) { bolha('err', 'amostra: ' + (e.message || e)); })
      .then(function () { amostra.disabled = false; });
  }

  // ------------------------------------------------------------------ modo

  function pintaModo() {
    modoBtns.forEach(function (b) { b.classList.toggle('sel', b.dataset.modo === modo); });
    pintaBotao();
  }

  function trocaModo(novo) {
    if (modo === novo) return;
    destrava();                                   // o toque que troca o modo é o gesto do iOS
    modo = novo;
    guarda(CH_MODO, novo);
    pintaModo();
    if (novo === 'continuo') {
      if (estado === 'falando' || estado === 'pensando') { pintaBotao(); return; }
      voltaAOuvir();
    } else {
      fechaMic();
      poeEstado('ocioso');
    }
  }

  // ------------------------------------------------------------------ tela

  function monta() {
    if (montado) return;
    montado = true;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    raiz = tag('div', null, null, document.body); raiz.id = 'csv';

    var topo = tag('div', 'topo', null, raiz), tt = tag('div', 'tt', null, topo);
    tag('div', 'marca', 'Astral Wave · OmegaShell', tt);
    tag('h1', null, '🎙️ Sessão por voz', tt);
    var x = tag('button', 'x', '✕', topo); x.type = 'button'; x.title = 'Fechar';
    x.addEventListener('click', function (ev) { ev.preventDefault(); fecha(); });

    var vz = tag('div', 'vz', null, raiz);
    sel = tag('select', null, null, vz); sel.title = 'Voz do assistente';
    sel.addEventListener('change', function () { guarda(CH_VOZ, sel.value); pintaDescr(); });
    tag('span', 'seta', '▼', vz);
    amostra = tag('button', 'amo', '▶', vz); amostra.type = 'button'; amostra.title = 'Ouvir uma amostra desta voz';
    amostra.addEventListener('click', function (ev) { ev.preventDefault(); ouveAmostra(); });
    descr = tag('div', 'descr', '', raiz);

    var md = tag('div', 'mod', null, raiz);
    modoBtns = [['segurar', '🎙️ Segurar para falar'], ['continuo', '👂 Conversa contínua']].map(function (m) {
      var b = tag('button', null, m[1], md);
      b.type = 'button'; b.dataset.modo = m[0];
      b.addEventListener('click', function (ev) { ev.preventDefault(); trocaModo(m[0]); });
      return b;
    });

    est = tag('div', 'est', null, raiz);
    tag('span', 'pt', '', est);
    estTxt = tag('span', null, '', est);

    conv = tag('div', 'conv', null, raiz);
    vazio = tag('div', 'vazio', 'Segure o botão e fale — ou ligue a conversa contínua e fale à vontade. O Hermes ' +
      'responde com os dados e as ferramentas do servidor (as mesmas do Telegram) e começa a falar antes de ' +
      'terminar de escrever.', conv);
    // Tocar na conversa enquanto ele fala interrompe: é o jeito que não depende do microfone.
    conv.addEventListener('pointerdown', function () {
      if (estado === 'falando' || estado === 'pensando') interrompe(false);
    });

    pe = tag('div', 'pe', null, raiz);
    botao = tag('button', 'fala', '🎙️ Segurar para falar', pe); botao.type = 'button';
    botao.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      destrava();
      // Prende o ponteiro no botão: sem isso, no iPhone, arrastar o polegar 2 mm para fora
      // dispara `pointerleave` e corta a gravação no meio da frase (achado do 🧭 Tech Lead).
      try { botao.setPointerCapture(ev.pointerId); } catch (e) { /* navegador sem captura */ }
      if (estado === 'pensando' || estado === 'falando') { interrompe(false); return; }
      if (modo === 'continuo') return;
      comecaGravar();
    });
    // `pointerleave` ficou de fora de propósito: com a captura acima, o `pointerup` chega
    // aqui mesmo com o dedo fora do botão, e sair do botão não deve mais encerrar a fala.
    ['pointerup', 'pointercancel'].forEach(function (e) {
      botao.addEventListener(e, function (ev) { ev.preventDefault(); if (modo === 'segurar') paraGravar(); });
    });
    // Sem menu de contexto no toque longo (iOS mostraria "copiar"/"compartilhar" por cima do botão).
    botao.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    dica = tag('div', 'dica', '', pe);
    var nv = tag('button', 'novo', '↺ Nova conversa (zera o contexto)', pe); nv.type = 'button';
    nv.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (estado === 'falando' || estado === 'pensando') interrompe(false);
      conversa(true);
      conv.textContent = '';
      vazio = tag('div', 'vazio', 'Conversa nova. O que ele sabia da anterior ficou para trás.', conv);
    });

    // As teclas da tela de Sessões (nº, setas, letras) não valem aqui; espaço fala no computador.
    document.addEventListener('keydown', function (ev) {
      if (!raiz.classList.contains('on')) return;
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fecha(); return; }
      if (ev.target === sel) return;
      if (ev.code === 'Space' && !ev.repeat) {
        ev.preventDefault(); ev.stopPropagation();
        if (estado === 'pensando' || estado === 'falando') interrompe(false);
        else if (modo === 'segurar' && !gravando) comecaGravar();
      } else if (ev.key.length === 1 || ev.key === 'Enter' || ev.key.indexOf('Arrow') === 0) { ev.stopPropagation(); }
    }, true);
    document.addEventListener('keyup', function (ev) {
      if (!raiz.classList.contains('on')) return;
      if (ev.code === 'Space' && gravando) { ev.preventDefault(); ev.stopPropagation(); paraGravar(); }
    }, true);

    modo = lembra(CH_MODO) === 'continuo' ? 'continuo' : 'segurar';
    pintaModo();
    poeEstado('ocioso');
  }

  function abre() {
    monta();
    aberto = true;
    raiz.classList.add('on');
    conversa(false);
    carregaVozes();
    // O modo contínuo exige microfone, que exige gesto: ao abrir, começa parado mesmo que o dono
    // tenha deixado o contínuo ligado — um toque no botão 👂 religa.
    if (modo === 'continuo') { modo = 'segurar'; pintaModo(); }
    poeEstado('ocioso');
  }

  // 🔴 iOS suspende o AudioContext, congela o setInterval do VAD e derruba o getUserMedia
  // quando a tela bloqueia ou o app vai para o fundo: o modo contínuo ficava MUDO SEM ERRO
  // — o pior tipo de falha (achado do 🧭 Tech Lead). Ao perder a visibilidade, aborta o
  // turno, volta para "segurar para falar" e DIZ isso na tela.
  document.addEventListener('visibilitychange', function () {
    if (!aberto || document.visibilityState !== 'hidden') return;
    if (aborto) { try { aborto.abort(); } catch (e) {} aborto = null; }
    paraFala();
    if (modo === 'continuo') {
      trocaModo('segurar');
      bolha('err', 'A tela saiu de foco e o iPhone desliga o microfone — voltei para "segurar para falar".');
    } else {
      if (gravando) paraGravar();
      poeEstado('ocioso');
    }
  });

  function fecha() {
    if (gravando) paraGravar();
    if (aborto) { try { aborto.abort(); } catch (e) {} aborto = null; }
    paraFala();
    fechaMic();
    aberto = false;
    estado = 'ocioso';
    aguardandoConfirma = false;
    // Fechar a tela apaga o que está escrito: telefone destravado na mão de outra pessoa
    // não precisa ver a conversa anterior (achado do 🛡️ SEC). O contexto do Hermes segue
    // vivo na sessão — quem quiser zerar de verdade usa "↺ Nova conversa".
    if (conv) {
      conv.textContent = '';
      vazio = tag('div', 'vazio', 'Toque e segure o botão para falar com o Hermes.', conv);
    }
    if (raiz) raiz.classList.remove('on');
    var t = window.term;
    if (t && t.focus) t.focus();
  }

  window.csVoz = abre;          // o sessoes.js chama daqui
  window.csVozFecha = fecha;
  if (document.body) monta(); else document.addEventListener('DOMContentLoaded', monta);
})();
