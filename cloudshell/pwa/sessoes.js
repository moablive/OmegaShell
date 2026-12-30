// CloudShell — telas de Sessões e de Scripts (27/10/2026, pedidos do dono: "crie o novo layout para sessões também,
// de cada servidor, com suporte a logo; deixe o logo vazio por hora" e "o layout dos sh ainda mostra o velho").
// Fonte da documentação: Google Doc "Projeto - Astral Wave ／ CloudShell", pasta awldocs do Drive.
//
// Nas abas omega e sh, por cima da lista em texto: o menu que o omega manda (OSC 7717, recebido pelo botoes.js e
// repassado no evento "cs-menu"; id "menu" = sessões, "sh" = scripts) vira um bloco por servidor — logo, nome, no
// ar ou não — com um cartão por sessão (grade) ou uma linha por ~/sh (lista, nome inteiro; os ↻ reutilizáveis
// numa divisão à parte). Ao vivo: o omega reenvia a cada segundo e relê a cada 3 s. Como nos botões, o clique só
// DIGITA a tecla do item (nº⏎, n⏎, r⏎…); o omega continua lendo do teclado. A lista em texto nunca aparece
// (28/10/2026, pedido do dono): Esc abre a página inicial e o ⌥ Tab abre os botões por cima desta tela.
//
// Logo do servidor: /servidores/<nome>.svg ou .png (pwa/servidores/, nome em minúsculas: awlsrv,
// srv2, mac). Sem arquivo, fica o espaço tracejado com a inicial.
(function () {
  'use strict';

  var CSS = [
    '#css{position:fixed;inset:0;z-index:15;display:none;overflow:auto;color:#f2f2f7;',
    'font:500 14px -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;',
    'background:radial-gradient(1100px 520px at 50% 0%,rgba(124,77,255,.20),transparent 60%),',
    'radial-gradient(800px 500px at 90% 100%,rgba(59,201,219,.08),transparent 60%),#0b0b14}',
    '#css.on{display:block}',
    '#css.enviando .w{opacity:.45;pointer-events:none;transition:opacity .15s}',
    '#css.enviando::after{content:"abrindo…";position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);padding:12px 22px;',
    'border-radius:14px;background:rgba(36,36,46,.92);border:1px solid rgba(179,136,255,.5);font-weight:600}',
    '#css .w{max-width:1120px;margin:0 auto;padding:22px 16px 28px;box-sizing:border-box}',
    '#css .topo{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:18px}',
    '#css .marca{font-size:11px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:rgba(242,242,247,.5)}',
    '#css h1{margin:4px 0 0;font-size:26px;font-weight:700;letter-spacing:-.01em}',
    '#css h1 small{font-size:13px;font-weight:500;color:rgba(242,242,247,.5);margin-left:8px}',
    '#css .acoes{display:flex;flex-wrap:wrap;gap:8px}',
    '#css .a{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:7px;padding:8px 13px;',
    'border-radius:12px;background:rgba(36,36,46,.75);border:1px solid rgba(255,255,255,.10);font-size:13px;font-weight:600;',
    'transition:background .15s,border-color .15s}',
    '#css .a:hover{background:rgba(255,255,255,.12);border-color:rgba(179,136,255,.5)}',
    '#css .a kbd{font:600 10px ui-monospace,Menlo,monospace;color:#14141f;background:rgba(179,136,255,.9);border-radius:5px;padding:0 4px}',
    // Conta logada (19/11/2026, pedido do dono: "não mostra meu ícone de usuário logado"): círculo com as iniciais, nome
    // e papel de quem entrou pelo LoginHUB, antes das ações do topo. A foto de perfil vem do gateway (/_cs/foto, que
    // a busca no app de perfil); sem foto, ficam as iniciais.
    '#css .eu{display:inline-flex;align-items:center;gap:9px;padding:5px 13px 5px 5px;border-radius:999px;',
    'background:rgba(36,36,46,.75);border:1px solid rgba(179,136,255,.35);max-width:260px;box-sizing:border-box}',
    '#css .eu b{width:30px;height:30px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;',
    'font:700 12px system-ui,sans-serif;color:#14141f;background:linear-gradient(135deg,#b388ff,#3bc9db)}',
    '#css .eu b img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}',
    '#css .eu div{min-width:0;line-height:1.2}',
    '#css .eu span,#css .eu small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#css .eu span{font-size:13px;font-weight:600}',
    '#css .eu small{font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:rgba(179,136,255,.9)}',
    '#css .srv{margin-top:16px;border-radius:22px;padding:16px;background:rgba(28,26,40,.72);',
    'border:1px solid rgba(255,255,255,.08);box-shadow:0 14px 40px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.05)}',
    '#css .cab{display:flex;align-items:center;gap:14px;margin-bottom:12px}',
    '#css .logo{width:56px;height:56px;flex:none;border-radius:16px;display:flex;align-items:center;justify-content:center;',
    'overflow:hidden;background:rgba(255,255,255,.04);border:1.5px dashed rgba(179,136,255,.45);',
    'font:700 22px system-ui,sans-serif;color:rgba(179,136,255,.8)}',
    // Com logo (27/10/2026): fundo escuro (os logos da Astral Wave e da Sul são brancos) e largura livre até 132 px,
    // para logo comprido (cliente) não ficar minúsculo num quadrado.
    '#css .logo.tem{width:auto;min-width:56px;max-width:132px;padding:8px 10px;box-sizing:border-box;',
    'border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06)}',
    '#css .logo img{height:100%;width:auto;max-width:112px;object-fit:contain}',
    '#css .nm{font-size:18px;font-weight:700}',
    // ▲ ▼ ✏️ do servidor (07/11/2026): ordem de cima para baixo e nome na tela, gravados pelo omega.
    '#css .ord{margin-left:auto;display:flex;gap:6px}',
    '#css .ord span{all:unset;cursor:pointer;width:30px;height:30px;border-radius:10px;display:flex;align-items:center;',
    'justify-content:center;font-size:13px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);',
    'color:rgba(242,242,247,.75);transition:background .15s,border-color .15s}',
    '#css .ord span:hover{background:rgba(255,255,255,.14);border-color:rgba(179,136,255,.5)}',
    '#css .ord span.off{opacity:.25;pointer-events:none}',
    // + do servidor (09/11/2026, pedido do dono): sessão nova já naquele servidor, no lugar do botão Nova sessão do topo.
    '#css .ord span.mais{font-size:20px;font-weight:700;color:#b388ff;border-color:rgba(179,136,255,.5)}',
    // ✏️ Nome na tela (07/11/2026, pedido do dono: "faltou CSS nessa modal do nome"): no lugar do prompt() do
    // navegador, o mesmo vidro do painel de botões (#csb do botoes.js), com logo, campo e Cancelar/Original/Salvar.
    '#css .nmv{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:16px;',
    'background:rgba(8,8,14,.72);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}',
    '#css .nmv .p{width:min(100%,420px);box-sizing:border-box;padding:20px 20px 16px;border-radius:26px;text-align:center;',
    'background:rgba(36,36,46,.92);-webkit-backdrop-filter:blur(28px) saturate(170%);backdrop-filter:blur(28px) saturate(170%);',
    'border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 60px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.08);',
    'animation:css-in .16s cubic-bezier(.445,.05,.55,.95)}',
    '@keyframes css-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}',
    '#css .nmv .t{font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:rgba(242,242,247,.55)}',
    '#css .nmv .logo{margin:14px auto 6px}',
    '#css .nmv .h{font:600 12px ui-monospace,Menlo,monospace;color:rgba(242,242,247,.5)}',
    '#css .nmv input{all:unset;box-sizing:border-box;display:block;width:100%;margin:14px 0 6px;padding:11px 14px;border-radius:12px;',
    'background:rgba(0,0,0,.35);border:1px solid rgba(179,136,255,.55);color:#f2f2f7;font:600 15px -apple-system,system-ui,sans-serif;',
    'text-align:center}',
    '#css .nmv input:focus{border-color:#b388ff;box-shadow:0 0 0 3px rgba(179,136,255,.22)}',
    // ＋ Novo servidor (10/12/2026): cartão tracejado no fim da lista e formulário no mesmo vidro do ✏️.
    '#css .novo{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;',
    'width:100%;margin-top:14px;padding:16px;border-radius:20px;border:1.5px dashed rgba(179,136,255,.5);color:#b388ff;',
    'font:600 15px -apple-system,system-ui,sans-serif;transition:background .15s,border-color .15s}',
    '#css .novo:hover{background:rgba(179,136,255,.10);border-color:#b388ff}',
    '#css .nmv .p.form{text-align:left;max-height:calc(100vh - 32px);overflow:auto}',
    '#css .nmv .p.form .t{text-align:center}',
    '#css .nmv .p.form label{display:block;margin-top:12px;font-size:12px;font-weight:600;color:rgba(242,242,247,.6)}',
    '#css .nmv .p.form input{margin:6px 0 0;text-align:left;font-weight:500}',
    '#css .nmv .p.form input[type=file]{padding:8px 10px;font-size:13px}',
    '#css .nmv .p.form .dois{display:grid;grid-template-columns:1fr 90px;gap:10px}',
    '#css .nmv .p.form .ajuda{margin-top:12px;font-size:12px;line-height:1.45;color:rgba(242,242,247,.55)}',
    '#css .nmv .p.form .ajuda code{font:12px ui-monospace,Menlo,monospace;color:#d0bcff}',
    '#css .nmv .p.form .erro{margin-top:10px;font-size:12px;color:#ff8a80;min-height:1em}',
    '#css .nmv .p.form .pre{display:flex;align-items:center;gap:10px;margin-top:8px}',
    '#css .nmv .p.form .row b{font-size:13px;word-break:break-all}#css .nmv .p.form .rows{max-height:210px;overflow:auto;margin-top:6px}',
    '#css .nmv .p.form .logtxt{margin:10px 0 0;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.45);color:#d6d6e0;',
    'font:11.5px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto}',
    '#css .nmv .p.form .bts button{all:unset;cursor:pointer;padding:8px 14px;border-radius:12px;font-size:13px;font-weight:600;',
    'background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12)}',
    '#css .nmv .p.form .bts button.ok{background:rgba(179,136,255,.85);color:#1b1230;border-color:transparent}',
    '#css .nmv .p.form .lin{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding:12px 14px;',
    'border-radius:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);font-size:14px}',
    '#css .nmv .p.form .lin b{display:block;font-size:13px}',
    '#css .nmv .p.form .lin .ok{color:#69db7c;font-size:13px;word-break:break-all}#css .nmv .p.form .lin .sem{color:rgba(242,242,247,.55);font-size:13px}',
    '#css .nmv .p.form .lin button{all:unset;cursor:pointer;flex:none;padding:8px 12px;border-radius:12px;font-size:13px;font-weight:600;',
    'background:rgba(179,136,255,.16);border:1px solid rgba(179,136,255,.5)}',
    '#css .nmv .p.form .lin button:disabled{opacity:.35;cursor:default}',
    '#css .nmv .p.form .pre .logo{margin:0}',
    '#css .nmv .c{font-size:11px;color:rgba(242,242,247,.45)}',
    '#css .nmv .bts{display:flex;gap:8px;justify-content:center;margin-top:14px;flex-wrap:wrap}',
    '#css .nmv .bts button{all:unset;cursor:pointer;padding:8px 14px;border-radius:12px;font-size:13px;font-weight:600;',
    'background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);transition:background .15s,border-color .15s}',
    '#css .nmv .bts button:hover{background:rgba(255,255,255,.14);border-color:rgba(179,136,255,.5)}',
    '#css .nmv .bts .canc:hover{border-color:rgba(255,99,99,.6)}',
    '#css .nmv .bts .ok{background:rgba(179,136,255,.9);color:#14141f;border-color:transparent}',
    '#css .nmv .bts .ok:hover{background:#c4a3ff}',
    '#css .st{display:inline-flex;align-items:center;gap:6px;margin-top:3px;font-size:12px;color:rgba(242,242,247,.6)}',
    '#css .st i{width:8px;height:8px;border-radius:50%;background:#69db7c;box-shadow:0 0 8px #69db7c}',
    '#css .st.fora i{background:#ff5c7a;box-shadow:0 0 8px #ff5c7a}',
    '#css .gr{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}',
    '#css .s{all:unset;box-sizing:border-box;position:relative;cursor:pointer;display:flex;align-items:center;gap:12px;',
    'padding:12px 38px 12px 12px;border-radius:16px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);',
    'transition:background .15s,border-color .15s,transform .2s}',
    '#css .s.sel{background:rgba(255,255,255,.13);border-color:rgba(179,136,255,.6);transform:translateY(-1px)}',
    '#css .s .e{font-size:30px;width:34px;height:34px;flex:none;display:flex;align-items:center;justify-content:center}',
    '#css .s .e svg{width:30px;height:30px}',
    '#css .s .r{font:600 13.5px ui-monospace,Menlo,monospace;word-break:break-all}',
    '#css .s .d{font-size:11.5px;color:rgba(242,242,247,.6);margin-top:3px}',
    // ✅ Sim / ✖ Não no cartão (30/10/2026, ideia do agent-dashboard): só quando a sessão pede permissão.
    '#css .s .ac{display:flex;gap:6px;margin-top:6px}',
    '#css .s .ac span{padding:4px 10px;border-radius:9px;font-size:12px;font-weight:600;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.14)}',
    '#css .s .ac span.sim{background:rgba(105,219,124,.22);border-color:rgba(105,219,124,.5)}',
    '#css .s .ac span.nao{background:rgba(255,92,122,.18);border-color:rgba(255,92,122,.45)}',
    '#css .s .ac span:hover{background:rgba(255,255,255,.22)}',
    '#css .s .k{position:absolute;top:50%;right:10px;transform:translateY(-50%);min-width:16px;padding:0 4px;border-radius:6px;',
    'font:600 10px ui-monospace,Menlo,monospace;line-height:16px;color:#14141f;background:rgba(179,136,255,.9)}',
    // ✕ no cartão (09/11/2026, pedido do dono, com print): fecha a sessão aberta e o tmux dela; o nº vai para o lado dele.
    '#css .s.fc{padding-right:72px}',
    '#css .s.fc .k{right:42px}',
    '#css .s .fx{position:absolute;top:50%;right:10px;transform:translateY(-50%);width:26px;height:26px;border-radius:9px;display:flex;',
    'align-items:center;justify-content:center;font-size:12px;color:rgba(242,242,247,.7);background:rgba(255,255,255,.05);',
    'border:1px solid rgba(255,255,255,.10);transition:background .15s,border-color .15s,color .15s}',
    '#css .s .fx:hover{color:#fff;background:rgba(255,92,122,.3);border-color:rgba(255,92,122,.6)}',
    '#css .gr.lista{grid-template-columns:1fr;gap:6px}',
    '#css .sub{margin:12px 2px 6px;font-size:11.5px;font-weight:600;color:#b388ff;letter-spacing:.03em}',
    // Aviso do omega (05/11/2026): o resultado da última ação, que antes saía em texto no terminal.
    '#css .aviso{margin:0 0 6px;padding:10px 14px;border-radius:12px;background:rgba(255,212,59,.10);border:1px solid rgba(255,212,59,.35);color:#ffe28a;font-size:13px}',
    '#css .vazio{font-size:13px;color:rgba(242,242,247,.45);padding:6px 2px}',
    '#css .rod{margin-top:16px;text-align:center;font-size:11px;color:rgba(242,242,247,.4)}',
    '#css .ver{display:block;margin:10px auto 0;padding:6px 12px;border:1px solid rgba(255,255,255,.12);border-radius:8px;background:rgba(255,255,255,.05);',
    'color:rgba(242,242,247,.6);font:600 11px ui-monospace,Menlo,monospace;cursor:pointer}',
    '#css .ver:hover{color:#fff;background:rgba(255,255,255,.1)}',
    '#css .num{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:8px 16px;border-radius:12px;',
    'background:rgba(179,136,255,.95);color:#14141f;font:700 15px ui-monospace,Menlo,monospace;display:none}',
    // Celular (18/11/2026, pedido do dono; plano do 🎨 UI, Apple HIG + Astryx). Só valia depois da meta viewport do
    // inicio.js. Alvo de toque de 44 px (HIG) crescendo o botão, não o desenho (Astryx iconography DR7/DR9); texto de
    // 13 px para cima; o atalho de teclado (kbd) some, que celular não tem teclado (Astryx iconography DR2).
    '@media (max-width:600px){',
    '#css h1{font-size:22px}#css .gr{grid-template-columns:1fr}#css .rod{display:none}',
    '#css .w{padding:18px 16px calc(84px + env(safe-area-inset-bottom))}',
    '#css .marca{font-size:12px}#css h1 small{font-size:14px}',
    // Topo: Renomear e Fechar perguntam "qual sessão?" no painel (funcionam no toque); grade de 2, Atualizar embaixo.
    '#css .topo{flex-direction:column;align-items:stretch;gap:14px}',
    '#css .acoes{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
    '#css .a{justify-content:center;min-height:44px;padding:10px 16px;font-size:15px;border-radius:14px}',
    '#css .a.k-a{grid-column:1/-1}#css .a kbd{display:none}',
    '#css .eu{grid-column:1/-1;max-width:none;justify-self:start}',
    '#css .aviso{font-size:14px;padding:12px 14px}',
    // Cabeçalho do servidor: o nome quebrava em 3 linhas ("Bonato / & / Ferraz") dividindo a linha com o logo e os
    // 4 botões; os botões descem para uma linha própria, na mesma ordem de leitura (Astryx template-composition DR6).
    '#css .cab{flex-wrap:wrap;gap:12px}#css .cab>div:not(.logo):not(.ord){min-width:0;flex:1}',
    '#css .logo.tem{max-width:96px}#css .logo img{max-width:84px}',
    '#css .nm{font-size:17px;overflow-wrap:anywhere}#css .st{font-size:13px}',
    '#css .ord{flex-basis:100%;margin-left:0;justify-content:flex-end;gap:8px}',
    '#css .ord span{width:44px;height:44px;border-radius:14px;font-size:17px}#css .ord span.mais{font-size:24px}',
    // Cartão: ✕ com 44 px, o nº ao lado dele, Sim/Não com 44 de altura.
    '#css .s{padding:14px 44px 14px 14px}#css .s.fc{padding-right:88px}',
    '#css .s .r{font-size:15px;word-break:normal;overflow-wrap:anywhere}#css .s .d{font-size:13px}',
    '#css .s .k{font-size:12px;line-height:20px;min-width:20px;border-radius:7px}#css .s.fc .k{right:56px}',
    '#css .s .fx{width:44px;height:44px;right:6px;border-radius:14px;font-size:15px}',
    '#css .s .ac{gap:10px;margin-top:10px}#css .s .ac span{min-height:44px;box-sizing:border-box;display:inline-flex;',
    'align-items:center;padding:0 16px;border-radius:12px;font-size:15px;white-space:nowrap}',
    '#css .sub{font-size:13px}#css .vazio{font-size:14px}',
    // Modal ✏️ Nome na tela: campo de 16 px (abaixo disso o iPhone dá zoom ao focar; Astryx mobile-typography DR1).
    '#css .nmv input{font-size:16px;padding:13px 14px}#css .nmv .bts button{min-height:44px;padding:0 16px;font-size:15px}',
    '#css .nmv .c{font-size:12px}#css .nmv .h{font-size:13px}',
    '}',
    // Toque: estado de apertado (o :hover não existe no dedo; Astryx user-states).
    '@media (pointer:coarse){#css .s:active,#css .a:active,#css .ord span:active,#css .s .fx:active,#css .s .ac span:active',
    '{background:rgba(255,255,255,.20);border-color:rgba(179,136,255,.6)}}',
    // Reduzir movimento: o painel ✏️ entra só com opacidade (Astryx reduced-motion).
    '@media (prefers-reduced-motion:reduce){#css .nmv .p{animation:none}#css .s.sel{transform:none}}'
  ].join('');

  // Uma configuração por menu do omega: título, contagem, atalhos de letra e o rodapé.
  var MODO = {
    menu: { titulo: 'Sessões', conta: function (n) { return n + (n === 1 ? ' aberta' : ' abertas'); }, lista: false,
            un: ['sessão', 'sessões'], vazio: 'nenhuma sessão aberta', letras: /^[nrda]$/i,
            rod: 'nº ou ← → e ⏎ abre · + no servidor abre nova · r renomeia · ✕ no cartão ou d fecha · ✅/✖ no cartão responde · ⌥ Tab menus' },
    sh:   { titulo: 'Scripts ~/sh', conta: function (n) { return n + (n === 1 ? ' script' : ' scripts'); }, lista: true,
            un: ['script', 'scripts'], vazio: 'nada para rodar', letras: /^[takx]$/i,
            rod: 'nº ou ↑ ↓ e ⏎ roda · t automático · a atualiza · k senha do sudo · x exclui · ⌥ Tab menus' }
  };
  var REUSO = / · ↻ reutilizáveis$/;

  var t, raiz, w, menu = null, sel = -1, buf = '', logos = {}, vis = [], desenhado = '', apertado = false, pendente = null;

  function digita(d) {
    if (!t) t = window.term;
    if (!t) return;
    if (t.input) t.input(d, true);
    else t._core.coreService.triggerDataEvent(d, true);
  }
  function teclas(k) {   // as mesmas regras do botoes.js: até 4 letras/números com ⏎ opcional
    var m = /^([A-Za-z0-9]{1,4})?(⏎)?$/.exec(k || '');
    return m && (m[1] || m[2]) ? (m[1] || '') + (m[2] ? '\r' : '') : null;
  }
  // A marca é trocada pela versão do arquivo VERSION no build da imagem (Dockerfile, ARG APP_VERSION).
  var VERSAO = '__APP_VERSION__'.indexOf('__') === 0 ? '0.0.0' : '__APP_VERSION__';
  // Recarga forçada: atualiza o service worker, esvazia os caches e recarrega; as sessões tmux continuam no servidor.
  function recarrega() {
    var fim = function () { location.reload(); };
    var limpa = function () {
      try { caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }).then(fim, fim); }
      catch (e) { fim(); }
    };
    try { navigator.serviceWorker.getRegistration().then(function (r) { return r && r.update(); }).then(limpa, limpa); }
    catch (e) { limpa(); }
  }

  function tag(nome, cls, txt, pai) {
    var e = document.createElement(nome);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    if (pai) pai.appendChild(e);
    return e;
  }

  // Logo: cada desenho cria a própria imagem e só a põe na caixa DESTE desenho quando ela carrega (27/10/2026: a
  // versão anterior carregava uma vez e punha na caixa do 1º desenho, que o redesenho ao vivo já tinha trocado — o
  // logo nunca aparecia). O endereço que deu certo fica guardado; sem arquivo, tenta de novo depois de 1 min.
  var falhou = {};
  // Ícone próprio do servidor (botão ＋ Novo servidor): data URI de imagem reduzida, mandada pelo omega no 6º campo do
  // cabeçalho. Só entra o que bate com este padrão; o resto cai no logo de sempre.
  var IMG_OK = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+\/]+=*$/;
  function logo(nome, pai, img) {
    var cx = tag('div', 'logo', (nome[0] || '?').toUpperCase(), pai), slug = nome.toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (img && img.length <= 6000 && IMG_OK.test(img)) {
      cx.textContent = ''; cx.classList.add('tem');
      var pi = tag('img', null, null, cx); pi.alt = nome; pi.src = img;
      return;
    }
    if (!slug || Date.now() - (falhou[slug] || 0) < 60000) return;
    var emb = window.csLogos && window.csLogos[slug];   // logos.js (gerar-logos.sh): sem buscar nada pela rede
    if (emb) logos[slug] = emb;
    if (logos[slug]) {   // já achado: entra direto, sem piscar a inicial a cada redesenho
      cx.textContent = ''; cx.classList.add('tem');
      var ja = tag('img', null, null, cx); ja.alt = nome; ja.src = logos[slug];
      return;
    }
    var cand = ['/servidores/' + slug + '.svg', '/servidores/' + slug + '.png'];
    var im = document.createElement('img'), src;
    im.alt = nome;
    im.onload = function () { logos[slug] = src; cx.textContent = ''; cx.classList.add('tem'); cx.appendChild(im); };
    im.onerror = function () {
      src = cand.shift();
      if (src) im.src = src; else { delete logos[slug]; falhou[slug] = Date.now(); }
    };
    im.onerror();
  }

  // Quem está logado: o kit do LoginHUB guarda o perfil (nome, e-mail, papel) no localStorage desta origem ao entrar
  // (awl_user). Sem ele (sessão antiga), o e-mail e o papel saem do próprio token. Só para mostrar: quem confere a
  // sessão é o gateway, pelo cookie.
  function conta() {
    var u = null;
    try { u = JSON.parse(localStorage.getItem('awl_user') || 'null'); } catch (e) {}
    if (!u || typeof u !== 'object') u = {};
    if (!u.email || !u.role) {
      try {
        var corpo = (localStorage.getItem('cloudshell_token') || '').split('.')[1] || '';
        var j = JSON.parse(atob(corpo.replace(/-/g, '+').replace(/_/g, '/')));
        u = { nome: u.nome, email: u.email || j.email, role: u.role || j.role };
      } catch (e) {}
    }
    var nome = String(u.nome || '').trim() || String(u.email || '').split('@')[0];
    if (!nome) return null;
    var p = nome.split(/[\s._-]+/).filter(Boolean);
    var ini = ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
    return { nome: nome, ini: ini || '?', papel: String(u.role || ''), email: String(u.email || '') };
  }

  // Foto de perfil da conta logada: pedida uma vez ao gateway (cookie da sessão) e reaproveitada a cada redesenho.
  var fotoConta = null, fotoPedida = false;
  function pedeFoto() {
    if (fotoPedida) return;
    fotoPedida = true;
    fetch('/_cs/foto', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || typeof d.foto !== 'string' || d.foto.indexOf('data:image/') !== 0) return;
        fotoConta = d.foto;
        var b = w.querySelector('.eu b');
        if (b) poeFoto(b);
      })
      .catch(function () {});
  }
  function poeFoto(b) {
    var im = document.createElement('img'); im.alt = ''; im.src = fotoConta;
    b.textContent = ''; b.appendChild(im);
  }

  function sessoes() { return menu ? menu.i.filter(function (it) { return it.e !== 'servidor' && it.g !== 'ações' && teclas(it.k); }) : []; }
  function modo() { return MODO[menu && menu.id] || MODO.menu; }

  function desenha() {
    var lista = sessoes(), acoes = menu.i.filter(function (it) { return it.g === 'ações'; });
    w.textContent = '';
    var topo = tag('div', 'topo', null, w), tt = tag('div', null, null, topo);
    tag('div', 'marca', 'Astral Wave · OmegaShell', tt);
    var M = modo(), h = tag('h1', null, M.titulo, tt); tag('small', null, M.conta(lista.length) + ' · ao vivo', h);
    var ac = tag('div', 'acoes', null, topo);
    var eu = conta();
    if (eu) {
      var sel = tag('div', 'eu', null, ac); sel.title = eu.email || eu.nome;
      var rosto = tag('b', null, eu.ini, sel);
      if (fotoConta) poeFoto(rosto); else pedeFoto();
      var et = tag('div', null, null, sel); tag('span', null, eu.nome, et);
      if (eu.papel) tag('small', null, eu.papel, et);
    }
    function acao(rot, k, fn) {
      var b = tag('button', 'a', null, ac); b.type = 'button'; b.tabIndex = -1;
      if (k) b.classList.add('k-' + k.replace(/[^a-z0-9]/gi, ''));   // k-r, k-d, k-a: a grade do celular (CSS)
      tag('span', null, rot, b); if (k) tag('kbd', null, k, b);
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', fn);
    }
    acoes.forEach(function (it) {
      acao((it.e || '') + ' ' + it.r, it.k.replace('⏎', ''), function () { manda(it.k); });
    });

    // Aviso do omega (MENU_MSG / SH_MSG, item "aviso"): o resultado da última ação (sessão aberta, fechada, erro).
    menu.i.forEach(function (it) { if (it.e === 'aviso' && it.r) tag('div', 'aviso', it.r, w); });

    // Blocos: os servidores na ordem do omega (cabeçalhos "servidor"), e os grupos sem cabeçalho (outra conta) depois.
    var blocos = [], por = {};
    menu.i.forEach(function (it) {
      if (it.e === 'aviso') return;
      // g = o servidor (logo), r = o nome na tela (o omega troca pelo APELIDO); n = nº do bloco nas teclas ou/ob/on.
      if (it.e === 'servidor' && !por[it.g]) { por[it.g] = { g: it.g, nome: it.r, st: it.d, img: it.m, s: [], r: [], n: blocos.length + 1 }; blocos.push(por[it.g]); }
    });
    lista.forEach(function (it) {
      var g = it.g.replace(REUSO, '');
      if (!por[g]) { por[g] = { g: g, nome: g, st: '', s: [], r: [] }; blocos.push(por[g]); }
      (REUSO.test(it.g) ? por[g].r : por[g].s).push(it);
    });
    // vis = os itens na ordem da tela: é ela que as setas e o Enter seguem.
    vis = [];
    var nsrv = blocos.filter(function (b) { return b.n; }).length;
    blocos.forEach(function (b) {
      var c = tag('section', 'srv', null, w), cab = tag('div', 'cab', null, c);
      logo(b.g.replace(/ \(.*\)$/, ''), cab, b.img);
      var tx = tag('div', null, null, cab);
      tag('div', 'nm', b.nome, tx);
      if (M === MODO.menu && b.n) ordem(cab, b, nsrv);
      var fora = /sem resposta/.test(b.st), st = tag('div', 'st' + (fora ? ' fora' : ''), null, tx);
      tag('i', null, null, st);
      var tot = b.s.length + b.r.length;
      tag('span', null, (b.st || 'no ar') + ' · ' + tot + ' ' + M.un[tot === 1 ? 0 : 1], st);
      if (fora && !tot) { tag('div', 'vazio', 'servidor fora do ar', c); return; }
      if (!b.s.length) tag('div', 'vazio', M.vazio, c);
      cartoes(c, b.s);
      if (b.r.length) { tag('div', 'sub', '↻ reutilizáveis · ficam na lista', c); cartoes(c, b.r); }
    });
    if (M === MODO.menu) {
      var nv = tag('button', 'novo', '＋ Novo servidor', w); nv.type = 'button';
      nv.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
      nv.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); pedeServidor(); });
      var au = tag('button', 'novo', '🧾 Auditoria dos scripts', w); au.type = 'button';
      au.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
      au.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); pedeAuditoria(false); });
    }
    function cartoes(c, itens) {
      if (!itens.length) return;
      var gr = tag('div', 'gr' + (M.lista ? ' lista' : ''), null, c);
      itens.forEach(function (it) {
        var n = vis.length, bt = tag('button', 's' + (n === sel ? ' sel' : ''), null, gr);
        vis.push(it);
        bt.type = 'button'; bt.tabIndex = -1; bt.dataset.n = n;
        var e = tag('span', 'e', null, bt), ic = window.csIcone || {};
        if (ic.hasOwnProperty(it.e)) e.innerHTML = ic[it.e]; else e.textContent = it.e || '⌨️';
        var tx2 = tag('div', null, null, bt);
        tag('div', 'r', it.r, tx2);
        if (it.d) tag('div', 'd', it.d, tx2);
        // Sessão pedindo permissão (estado dos hooks, omega-estado): Sim e Não aqui mesmo, sem abrir o terminal.
        // O clique digita y<nº>⏎ / x<nº>⏎ no omega (responder), que manda a tecla por send-keys para a sessão.
        if (M === MODO.menu && /permiss/i.test(it.d || '')) {
          var ac = tag('div', 'ac', null, tx2), num = (it.k || '').replace('⏎', '');
          [['sim', '✅ Sim', 'y'], ['nao', '✖ Não', 'x']].forEach(function (b) {
            var sp = tag('span', b[0], b[1], ac);
            sp.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
            sp.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); manda(b[2] + num + '⏎'); });
          });
        }
        tag('span', 'k', it.k.replace('⏎', ''), bt);
        // ✕ digita d<nº>⏎ no omega (encerrar): confirma no painel, o Claude sai por /quit (Regra 7) e o tmux da sessão fecha.
        if (M === MODO.menu && /^\d+⏎$/.test(it.k)) {
          bt.classList.add('fc');
          var fx = tag('span', 'fx', '✕', bt);
          fx.title = 'Fechar a sessão ' + it.r;
          fx.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
          fx.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); manda('d' + it.k); });
        }
        bt.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        bt.addEventListener('mouseover', function () { if (sel !== n) { sel = n; marca(); } });
        bt.addEventListener('click', function () { manda(it.k); });
      });
    }
    tag('div', 'rod', M.rod, w);
    // Versão e recarga forçada (20/11/2026, pedido do dono: todo PWA com o botão de recarregar e a versão à vista).
    // O app instalado não tem o botão de recarregar do navegador. A versão entra no build (Dockerfile troca a marca).
    var ver = tag('button', 'ver', '↻ Reload · v' + VERSAO, w); ver.type = 'button'; ver.tabIndex = -1;
    ver.title = 'OmegaShell v' + VERSAO + ' — clique para recarregar à força';
    ver.addEventListener('click', recarrega);
    tag('div', 'num', null, w).id = 'css-num';
    mostraBuf();
  }

  // ▲ sobe, ▼ desce e ✏️ renomeia o servidor: digita ou<n>⏎, ob<n>⏎ ou on<n> <nome>⏎ no omega, que grava a ordem e
  // o nome em ~/.config/omega/servidores e manda a tela de novo (pedido do dono, 07/11/2026).
  function ordem(cab, b, total) {
    var o = tag('div', 'ord', null, cab);
    [['+', 'Nova sessão em ' + b.nome, 'n', /sem resposta/.test(b.st)], ['🔑', 'Contas de IA (Claude e Gemini)', 'oc', /sem resposta/.test(b.st)], ['▲', 'Subir', 'ou', b.n === 1],
     ['▼', 'Descer', 'ob', b.n === total], ['✏️', 'Nome na tela', 'on', false]].forEach(function (x) {
      var sp = tag('span', (x[2] === 'n' ? 'mais' : '') + (x[3] ? ' off' : ''), x[0], o);
      sp.title = x[1];
      sp.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
      sp.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        if (x[2] === 'on') { pedeNome(b); return; }
        if (x[2] === 'oc') { pedeContas(b); return; }
        if (x[2] === 'n') { pedeNova(b); return; }
        envia(x[2] + b.n);
      });
    });
  }

  // ＋ Nova sessão (28/12/2026, pedido do dono, por voz: "um botão de mais que inicia uma sessão por áudio, para eu
  // bater papo com ele pelo microfone do telefone"): o ＋ passa a perguntar ⌨️ Terminal ou 🎙️ Sessão por voz.
  // A voz só existe no servidor onde o backend mora (awlsrv, que tem a GPU e o hermes do dono); nos outros o ＋
  // segue direto para o terminal, como sempre — não há painel a abrir à toa.
  // Arquitetura: OmegaShell/docs/estudos/sessao-por-voz.md.
  function temVoz(b) { return /^awlsrv/i.test(b.g) && typeof window.csVoz === 'function'; }
  // 30/12/2026 (pedido do dono: "ficar todos juntos ao clicar no +, e falta um botão de fechar"): um diálogo só com
  // Claude, Gemini, Só o terminal e (no awlsrv) Sessão por voz. A escolha de IA vai pelo omega como se digitada: "n<n>"
  // e, já na fila do terminal, o número do "abrir com" (1 Claude, 2 Gemini, 3 terminal); o nome da sessão segue no painel dele.
  function pedeNova(b) {
    fechaNome();
    modal = tag('div', 'nmv', null, raiz);
    var p = tag('div', 'p', null, modal);
    tag('div', 't', 'Nova sessão', p);
    logo(b.g, p, b.img);
    tag('div', 'h', b.nome, p);
    var bts = tag('div', 'bts', null, p);
    function abre(k) { fechaNome(); envia('n' + b.n); setTimeout(function () { digita(k + '\r'); }, 200); }
    var ops = [[null, '✳️ Claude', function () { abre(1); }],
               [null, '✦ Gemini', function () { abre(2); }],
               [null, '⌨️ Só o terminal', function () { abre(3); }]];
    if (temVoz(b)) ops.push(['ok', '🎙️ Sessão por voz', function () { fechaNome(); window.csVoz(); }]);
    ops.push(['canc', '✕ Fechar', fechaNome]);
    ops.forEach(function (x) {
      var bt = tag('button', x[0], x[1], bts); bt.type = 'button';
      bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[2](); });
    });
    if (temVoz(b)) tag('div', 'c', 'a sessão por voz conversa com o Hermes deste servidor pelo microfone, com as mesmas skills e o mesmo Conselho do Telegram', p);
    modal.addEventListener('mousedown', function (ev) { if (ev.target === modal) { ev.preventDefault(); fechaNome(); } });
    p.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Escape') { ev.preventDefault(); fechaNome(); } });
  }
  function envia(cmd) {
    raiz.classList.add('enviando');
    clearTimeout(espera);
    espera = setTimeout(function () { raiz.classList.remove('enviando'); }, 2500);
    digita(cmd + '\r');
    if (t) t.focus();
  }
  // Modal do ✏️: Enter salva, Esc ou clique fora cancela; "Original" volta ao nome do servidor (on<n> sem nome).
  var modal = null;
  function fechaNome() { if (modal) { modal.remove(); modal = null; } if (t) t.focus(); }
  function pedeNome(b) {
    fechaNome();
    modal = tag('div', 'nmv', null, raiz);
    var p = tag('div', 'p', null, modal);
    tag('div', 't', 'Nome na tela', p);
    logo(b.g, p, b.img);
    tag('div', 'h', b.g, p);
    var inp = tag('input', null, null, p);
    inp.type = 'text'; inp.maxLength = 40; inp.spellcheck = false; inp.autocomplete = 'off';
    inp.value = b.nome; inp.placeholder = b.g;
    tag('div', 'c', 'só muda o que aparece no OmegaShell · vazio = ' + b.g, p);
    var bts = tag('div', 'bts', null, p);
    function salva(v) {
      var nome = String(v).replace(/[\x00-\x1f\x7f|]/g, '').trim().slice(0, 40);
      fechaNome(); envia('on' + b.n + (nome ? ' ' + nome : ''));
    }
    [['canc', '✕ Cancelar', fechaNome], [null, '↺ Original', function () { salva(''); }], ['ok', '✓ Salvar', function () { salva(inp.value); }]]
      .forEach(function (x) {
        var bt = tag('button', x[0], x[1], bts); bt.type = 'button';
        bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[2](); });
      });
    modal.addEventListener('mousedown', function (ev) { if (ev.target === modal) { ev.preventDefault(); fechaNome(); } });
    inp.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); salva(inp.value); }
      else if (ev.key === 'Escape') { ev.preventDefault(); fechaNome(); }
    });
    setTimeout(function () { inp.focus(); inp.select(); }, 0);
  }

  // 🔑 Contas de IA do servidor (10/12/2026): mostra o Claude (e-mail e plano) e o Gemini (logado ou não) daquele servidor e
  // abre o login numa sessão nova lá (ol<n> claude|gemini). Quem entra na conta é a pessoa; a página só pede ao omega.
  var contas = null;
  function fechaContas() { if (contas) { contas.el.remove(); contas = null; digita('oc0\r'); } if (t) t.focus(); }
  function pintaContas() {
    if (!contas) return;
    var it = menu && menu.i && menu.i.filter(function (x) { return x.e === 'conta' && x.g === contas.b.g; })[0], p = contas.p;
    p.querySelectorAll('.lin').forEach(function (n) { n.remove(); });
    var claude = it ? it.r : null, gem = it ? it.d : null;
    function linha(rotulo, estado, ok, qual) {
      var l = tag('div', 'lin', null, p), tx = tag('div', null, null, l);
      tag('b', null, rotulo, tx); tag('span', ok ? 'ok' : 'sem', estado, tx);
      var bt = tag('button', null, ok ? '↻ Trocar conta' : 'Entrar', l); bt.type = 'button';
      if (estado === 'não instalado' || !it) bt.disabled = true;
      bt.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        var n = contas.b.n; contas.el.remove(); contas = null;
        envia('ol' + n + ' ' + qual);
      });
      p.insertBefore(l, contas.rod);
    }
    if (!it) { var c = tag('div', 'lin', 'consultando o servidor…', p); p.insertBefore(c, contas.rod); return; }
    linha('Claude', claude === '?' ? 'não instalado' : claude === '-' ? 'sem login' : claude, claude !== '?' && claude !== '-', 'claude');
    linha('Gemini (agy)', gem === '?' ? 'não instalado' : gem === 'sim' ? 'logado' : 'sem login', gem === 'sim', 'gemini');
  }
  function pedeContas(b) {
    fechaNome(); fechaContas();
    modal = tag('div', 'nmv', null, raiz);
    var p = tag('div', 'p form contas', null, modal);
    contas = { b: b, el: modal, p: p };
    tag('div', 't', 'Contas de IA · ' + b.nome, p);
    var rod = tag('div', 'ajuda', 'O login abre uma sessão nova neste servidor: copie o link, entre no navegador e, se pedir, cole o código de volta. A senha e o 2FA são seus; o OmegaShell só mostra qual conta está logada.', p);
    contas.rod = rod;
    var bts = tag('div', 'bts', null, p);
    [['canc', '✕ Fechar', function () { var m = modal; fechaContas(); if (m) m.remove(); modal = null; }],
     [null, '↻ Atualizar', function () { digita('oc' + b.n + '\r'); }]].forEach(function (x) {
      var bt = tag('button', x[0], x[1], bts); bt.type = 'button';
      bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[2](); });
    });
    modal.addEventListener('mousedown', function (ev) { if (ev.target === modal) { ev.preventDefault(); var m = modal; fechaContas(); if (m) m.remove(); modal = null; } });
    p.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); var m = modal; fechaContas(); if (m) m.remove(); modal = null; } });
    pintaContas();
    digita('oc' + b.n + '\r');
  }

  // 🧾 Auditoria dos scripts (10/12/2026): cada ~/sh que roda vira uma linha no Postgres que a PESSOA configura aqui (nada de
  // auditoria no git). Janela: banco (host, porta, banco, usuário, senha), retenção em dias e apagar log. A senha vai em
  // base64 na linha "uc" e só o omega-auditoria a grava (arquivo 600). Na 1ª abertura sem banco a janela abre sozinha.
  var aud = null, audVisto = false;
  try { audVisto = localStorage.getItem('omega-aud-visto') === '1'; } catch (e) { audVisto = false; }
  function fechaAud(manda) { if (aud) { aud.el.remove(); aud = null; if (modal) modal = null; if (manda) digita('uz\r'); } if (t) t.focus(); }
  function audItem() { return menu && menu.i && menu.i.filter(function (x) { return x.e === 'audit'; })[0]; }
  function b64txt(b) { try { return decodeURIComponent(escape(atob(b))); } catch (e) { return ''; } }
  function copia(txt, bt, rot) {
    function ok() { bt.textContent = '✓ Copiado'; setTimeout(function () { bt.textContent = rot; }, 1800); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, function () { fallback(); }); else fallback();
    function fallback() { var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); ok(); } catch (e) { } ta.remove(); }
  }
  function capturaAud() {
    var its = (menu && menu.i) || [];
    its.forEach(function (x) {
      if (x.e === 'audlog' && x.d) { var tx = b64txt(x.d); if (tx !== aud.logTxt) { aud.logTxt = tx; aud.logId = x.r; aud.logNovo = true; } }
      if (x.e === 'audzip' && x.r) { aud.zip = { nome: x.r, b64: x.d || '' }; if (aud.gz) aud.gz.textContent = '📦 Gerar ZIP'; }
    });
  }
  function pintaLista() {
    var it = menu && menu.i && menu.i.filter(function (x) { return x.e === 'audlista'; })[0];
    var sig = it ? it.d : '';
    if (aud.listaSig === sig && aud.rows.firstChild) return;   // sem mudança: não redesenha (preserva a rolagem)
    aud.listaSig = sig;
    aud.rows.textContent = '';
    var linhas = it && it.d ? b64txt(it.d).split('\n').filter(Boolean) : [];
    if (!linhas.length) { tag('div', 'c', 'nenhuma execução encontrada', aud.rows); return; }
    linhas.forEach(function (l) {
      var c = l.split('|'), ok = c[2] === 'OK', d = new Date(+c[3] * 1000);
      var r = tag('div', 'lin row', null, aud.rows), tx = tag('div', null, null, r);
      tag('b', null, c[1], tx);
      tag('span', ok ? 'ok' : 'sem', (ok ? '✓ ' : '✗ ') + c[2] + ' · ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · ' + c[4] + 's' + (c[5] ? ' · ' + c[5] : ''), tx);
      var bt = tag('button', null, '👁 Ver log', r); bt.type = 'button';
      bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); aud.logTxt = null; aud.verId = c[0]; aud.view.style.display = 'block'; aud.view.textContent = 'carregando…'; digita('uv' + c[0] + '\r'); });
    });
  }
  function pintaVisor() {
    if (!aud.verId) { aud.view.style.display = 'none'; return; }
    if (aud.logTxt == null) return;
    var vsig = aud.verId + ':' + aud.logTxt.length;
    if (aud.visorSig === vsig && aud.view.firstChild) return;
    aud.visorSig = vsig;
    aud.view.textContent = '';
    aud.view.style.display = 'block';
    var cab = tag('div', 'bts', null, aud.view);
    [['📋 Copiar log', function (b) { copia(aud.logTxt, b, '📋 Copiar log'); }], ['← Voltar à lista', function () { aud.verId = null; aud.logTxt = null; aud.view.style.display = 'none'; }]].forEach(function (x) {
      var bt = tag('button', null, x[0], cab); bt.type = 'button';
      bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[1](bt); });
    });
    var pre = tag('pre', 'logtxt', aud.logTxt || '(vazio)', aud.view);
  }
  function pintaZip() {
    aud.zbox.textContent = '';
    if (!aud.zip) return;
    tag('div', 'c', aud.zip.nome, aud.zbox);
    var z = aud.zip;
    if (z.b64) {
      var d = tag('button', 'ok', '⬇ Baixar ZIP (' + Math.round(z.b64.length * 0.75 / 1024) + ' KB)', aud.zbox); d.type = 'button';
      d.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        try {
          var bin = atob(z.b64), arr = new Uint8Array(bin.length), i;
          for (i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([arr], { type: 'application/zip' }));
          a.download = z.nome.split('/').pop(); document.body.appendChild(a); a.click(); a.remove();
        } catch (e) { d.textContent = 'não deu para baixar: copie o caminho'; }
      });
    } else tag('div', 'c', 'ZIP grande demais para baixar aqui: pegue no servidor.', aud.zbox);
    var cp = tag('button', null, '📋 Copiar caminho no servidor', aud.zbox); cp.type = 'button';
    cp.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); copia(z.nome, cp, '📋 Copiar caminho no servidor'); });
  }
  function pintaAuditoria() {
    if (!aud) return;
    var it = audItem(), p = aud.p, det = it && it.d ? it.d.split(';') : [], conf = it && it.r === 'sim';
    p.querySelectorAll('.dyn').forEach(function (n) { n.remove(); });
    var av = menu && menu.i && menu.i.filter(function (x) { return x.e === 'aviso'; })[0];
    if (av && av.r && aud.pediu) { var m = tag('div', 'erro dyn', av.r, p); p.insertBefore(m, aud.fim); }
    var box = tag('div', 'lin dyn', null, p), tx = tag('div', null, null, box);
    tag('b', null, conf ? 'Banco configurado' : 'Banco ainda não configurado', tx);
    tag('span', conf ? 'ok' : 'sem', conf ? (det[0] || '…') + ' · ' + (det[1] || '?') + ' execuções · última ' + (det[2] || '-') + (det[4] && det[4] !== '0' ? ' · ' + det[4] + ' na fila' : '') : 'sem banco, os scripts só ficam no histórico local', tx);
    p.insertBefore(box, aud.fim);
    if (conf && aud.rows) { pintaLista(); pintaVisor(); pintaZip(); }
    if (conf && !aud.trocar) {
      if (document.activeElement !== aud.ret) aud.ret.value = det[3] || '90';
      aud.cfg.style.display = 'none'; aud.ajuste.style.display = 'block'; aud.salva.style.display = 'none'; aud.troca.style.display = '';
    } else { aud.cfg.style.display = 'block'; aud.ajuste.style.display = conf ? 'block' : 'none'; aud.salva.style.display = ''; aud.troca.style.display = 'none'; }
  }
  function pedeAuditoria(auto) {
    fechaNome(); fechaContas(); fechaAud(false);
    modal = tag('div', 'nmv', null, raiz);
    var p = tag('div', 'p form', null, modal), campos = {};
    aud = { el: modal, p: p };
    tag('div', 't', 'Auditoria dos scripts', p);
    if (auto) tag('div', 'ajuda', 'Os scripts ~/sh deste servidor ainda não têm onde guardar a auditoria. Informe o seu Postgres: cada execução (script, estado, duração e saída, sem segredos) vira uma linha lá. Nada vai para o git.', p);
    aud.fim = tag('div', 'bts', null, p);
    // formulário do banco
    var cfg = tag('div', null, null, p); aud.cfg = cfg;
    function campo(k, rot, val, tipo, pai) { var l = tag('label', null, rot, pai || cfg), i = tag('input', null, null, l); i.type = tipo || 'text'; i.value = val || ''; i.spellcheck = false; i.autocomplete = 'off'; campos[k] = i; return i; }
    var par = tag('div', 'dois', null, cfg);
    campo('host', 'Host do Postgres', '', 'text', par); campo('porta', 'Porta', '5432', 'text', par);
    campo('banco', 'Banco', 'omega_auditoria'); campo('usuario', 'Usuário', ''); campo('senha', 'Senha', '', 'password');
    tag('div', 'ajuda', 'Crie o banco e o usuário antes (ex.: CREATE ROLE ... ; CREATE DATABASE ...). O OmegaShell cria só as tabelas e guarda a senha em arquivo 600 no servidor.', cfg);
    var e = tag('div', 'erro', '', cfg);
    // retenção e apagar
    var aj = tag('div', null, null, p); aj.style.display = 'none'; aud.ajuste = aj;
    var lr = tag('label', null, 'Guardar o histórico por quantos dias? (0 = para sempre)', aj), ri = tag('input', null, null, lr); ri.type = 'text'; ri.inputMode = 'numeric'; aud.ret = ri;
    var br = tag('div', 'bts', null, aj);
    var sv = tag('button', 'ok', '✓ Salvar retenção', br); sv.type = 'button';
    sv.addEventListener('click', function (ev) { ev.preventDefault(); var d = ri.value.trim(); if (!/^\d{1,5}$/.test(d)) return; aud.pediu = 1; digita('ur' + d + '\r'); });
    var la = tag('label', null, 'Apagar o histórico com mais de quantos dias?', aj), ai = tag('input', null, null, la); ai.type = 'text'; ai.inputMode = 'numeric'; ai.value = '30';
    var ba = tag('div', 'bts', null, aj);
    var pend = null;
    function confirma(rot, btn, txt, acao) {
      if (pend && pend.rot === rot) { clearTimeout(pend.t); btn.textContent = rot; pend = null; aud.pediu = 1; acao(); return; }
      if (pend) { clearTimeout(pend.t); pend.btn.textContent = pend.rot; }
      btn.textContent = '⚠ Clique de novo: ' + txt;
      pend = { rot: rot, btn: btn, t: setTimeout(function () { btn.textContent = rot; pend = null; }, 6000) };
    }
    [['🗑 Apagar mais antigos', function (b2) { var d = ai.value.trim(); if (!/^\d{1,5}$/.test(d)) return;
        confirma('🗑 Apagar mais antigos', b2, 'apaga com mais de ' + d + ' dias (não volta)', function () { digita('ux' + d + '\r'); }); }],
     ['🗑 Apagar tudo', function (b2) { confirma('🗑 Apagar tudo', b2, 'apaga TODO o histórico (não volta)', function () { digita('uxtudo\r'); }); }]].forEach(function (x) {
      var b2 = tag('button', null, x[0], ba); b2.type = 'button';
      b2.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[1](b2); });
    });
    // Execuções: lista das últimas (com filtro), 👁 Ver log de cada uma e ZIP (gerar, baixar, copiar o caminho).
    var lt = tag('label', null, 'Execuções registradas', aj), fi2 = tag('input', null, null, lt);
    fi2.type = 'text'; fi2.placeholder = 'filtrar por nome do script (Enter)'; fi2.spellcheck = false; fi2.autocomplete = 'off'; aud.filtro = fi2;
    fi2.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); digita('ul ' + fi2.value.trim().replace(/[^A-Za-z0-9._-]/g, '') + '\r'); } });
    aud.rows = tag('div', 'rows', null, aj);
    aud.view = tag('div', 'viewlog', null, aj); aud.view.style.display = 'none';
    var lz = tag('label', null, 'ZIP do histórico: de quantos dias? (0 = tudo)', aj), zi = tag('input', null, null, lz); zi.type = 'text'; zi.inputMode = 'numeric'; zi.value = '7';
    var bz = tag('div', 'bts', null, aj);
    var gz = tag('button', 'ok', '📦 Gerar ZIP', bz); gz.type = 'button';
    gz.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); var d = zi.value.trim(); if (!/^\d{1,5}$/.test(d)) return; aud.pediu = 1; aud.zip = null; digita('up' + d + '\r'); gz.textContent = '⏳ Gerando…'; });
    aud.gz = gz; aud.zbox = tag('div', 'bts', null, aj);
    var bts = aud.fim;
    var b3 = [['canc', auto ? 'Agora não' : '✕ Fechar', function () {
        if (auto) { try { localStorage.setItem('omega-aud-visto', '1'); } catch (er) { } audVisto = true; }
        fechaAud(true); }],
      ['ok salvar', '✓ Salvar e testar', function () {
        var host = campos.host.value.trim(), porta = campos.porta.value.trim() || '5432', banco = campos.banco.value.trim(), us = campos.usuario.value.trim(), sn = campos.senha.value;
        if (!/^[A-Za-z0-9][A-Za-z0-9.:-]{0,251}$/.test(host)) { e.textContent = 'host inválido'; return; }
        if (!/^\d{1,5}$/.test(porta)) { e.textContent = 'porta inválida'; return; }
        if (!/^[A-Za-z0-9_.-]{1,63}$/.test(banco) || !/^[A-Za-z0-9_.-]{1,63}$/.test(us)) { e.textContent = 'banco ou usuário inválido'; return; }
        if (!sn) { e.textContent = 'informe a senha'; return; }
        var b64 = btoa(unescape(encodeURIComponent(sn)));
        campos.senha.value = ''; e.textContent = 'testando a conexão…'; aud.pediu = 1; aud.trocar = false;
        digita('uc ' + [host, porta, banco, us, b64].join('|') + '\r');
      }]];
    b3.forEach(function (x) { var bt = tag('button', x[0], x[1], bts); bt.type = 'button'; if (x[0] === 'ok salvar') aud.salva = bt; bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[2](); }); });
    modal.addEventListener('mousedown', function (ev) { if (ev.target === modal) { ev.preventDefault(); fechaAud(true); } });
    p.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Escape') { ev.preventDefault(); fechaAud(true); } });
    var tb = tag('button', null, '✎ Trocar de banco', bts); tb.type = 'button'; aud.troca = tb; tb.style.display = 'none';
    tb.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); aud.trocar = true; pintaAuditoria(); });
    pintaAuditoria();
    digita('ua\r');
  }
  // 1ª abertura sem banco: oferece a configuração uma vez (o "Agora não" guarda a escolha neste navegador).
  function ofereceAuditoria() {
    if (aud || audVisto || modal) return;
    var it = audItem();
    if (it && it.r === 'nao') pedeAuditoria(true);
  }

  // ＋ Novo servidor: nome, usuário, endereço, porta, caminho da chave privada que a pessoa JÁ gerou (o OmegaShell não gera
  // chave, e a chave nunca passa pela página: só o caminho dela neste servidor) e ícone opcional. Digita "os <campos>"
  // no omega, que testa o ssh e grava; o ícone vai depois, quando o servidor aparece na tela (oi <id> <data URI>).
  function reduzIcone(arq, fim) {
    var rd = new FileReader();
    rd.onerror = function () { fim(null); };
    rd.onload = function () {
      var im = new Image();
      im.onerror = function () { fim(null); };
      im.onload = function () {
        var tipos = ['image/webp', 'image/png'], tams = [96, 64, 48, 32], i, j;
        for (i = 0; i < tams.length; i++) {
          var c = document.createElement('canvas'), q = Math.min(1, tams[i] / Math.max(im.width, im.height));
          c.width = Math.max(1, Math.round(im.width * q)); c.height = Math.max(1, Math.round(im.height * q));
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          for (j = 0; j < tipos.length; j++) {
            var u = c.toDataURL(tipos[j], 0.8);
            if (u.indexOf('data:' + tipos[j]) === 0 && u.length <= 4800 && IMG_OK.test(u)) return fim(u);
          }
        }
        fim(null);
      };
      im.src = rd.result;
    };
    rd.readAsDataURL(arq);
  }
  function pedeServidor() {
    fechaNome();
    modal = tag('div', 'nmv', null, raiz);
    var p = tag('div', 'p form', null, modal), icone = null, campos = {};
    tag('div', 't', 'Novo servidor', p);
    function campo(chave, rotulo, val, ph, pai) {
      var l = tag('label', null, rotulo, pai || p), i = tag('input', null, null, l);
      i.type = 'text'; i.spellcheck = false; i.autocomplete = 'off'; i.value = val || ''; i.placeholder = ph || '';
      campos[chave] = i; return i;
    }
    var inome = campo('nome', 'Nome na tela', '', 'Meu servidor');
    var par = tag('div', 'dois', null, p);
    campo('host', 'Endereço (IP ou nome)', '', '203.0.113.10', par);
    campo('porta', 'Porta', '22', '22', par);
    campo('usuario', 'Usuário', '', 'ubuntu');
    campo('chave', 'Caminho da chave privada (neste servidor do OmegaShell)', '~/.ssh/id_ed25519', '~/.ssh/id_ed25519');
    var lf = tag('label', null, 'Ícone (opcional)', p), fi = tag('input', null, null, lf), pre = tag('div', 'pre', null, p);
    fi.type = 'file'; fi.accept = 'image/png,image/jpeg,image/webp,image/svg+xml';
    fi.addEventListener('change', function () {
      pre.textContent = icone = null;
      if (!fi.files[0]) return;
      reduzIcone(fi.files[0], function (u) {
        if (!u) { err.textContent = 'não consegui reduzir essa imagem; tente PNG ou JPG menor'; return; }
        err.textContent = ''; icone = u; logo('?', pre, u); tag('span', 'c', 'ícone pronto (' + Math.round(u.length / 100) / 10 + ' KB)', pre);
      });
    });
    var aj = tag('div', 'ajuda', null, p);
    aj.innerHTML = 'A chave é a que <b>você</b> gerou (<code>ssh-keygen -t ed25519</code>), com a pública já no servidor novo ' +
      '(<code>ssh-copy-id</code>). O OmegaShell não cria chave e só guarda o caminho dela. O servidor precisa ter o <code>tmux</code>.';
    var err = tag('div', 'erro', '', p);
    var bts = tag('div', 'bts', null, p);
    function slug(v) { return String(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24); }
    function salva() {
      var nome = campos.nome.value.replace(/[\x00-\x1f\x7f|]/g, '').trim().slice(0, 40), id = slug(nome);
      var host = campos.host.value.trim(), porta = campos.porta.value.trim() || '22', usuario = campos.usuario.value.trim(),
          chave = campos.chave.value.trim();
      if (!id) { err.textContent = 'dê um nome ao servidor'; return; }
      if (!/^[A-Za-z0-9][A-Za-z0-9.:-]{0,251}$/.test(host)) { err.textContent = 'endereço inválido'; return; }
      if (!/^\d{1,5}$/.test(porta) || +porta < 1 || +porta > 65535) { err.textContent = 'porta inválida'; return; }
      if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(usuario)) { err.textContent = 'usuário inválido (minúsculas, números, - e _)'; return; }
      if (!/^[A-Za-z0-9._\/@+~-]+$/.test(chave) || chave.indexOf('..') >= 0) { err.textContent = 'caminho da chave inválido'; return; }
      var img = icone;
      fechaNome();
      envia('os ' + [id, usuario, host, porta, chave, nome].join('|'));
      if (!img) return;
      // O ícone só vai quando o servidor aparece na tela (o omega testa o ssh antes de gravar; até 25 s).
      var tent = 0, iv = setInterval(function () {
        if (++tent > 25) { clearInterval(iv); return; }
        if (menu && menu.i && menu.i.some(function (it) { return it.e === 'servidor' && it.g === id; })) {
          clearInterval(iv); envia('oi ' + id + ' ' + img);
        }
      }, 1000);
    }
    [['canc', '✕ Cancelar', fechaNome], ['ok', '✓ Conectar', salva]].forEach(function (x) {
      var bt = tag('button', x[0], x[1], bts); bt.type = 'button';
      bt.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); x[2](); });
    });
    modal.addEventListener('mousedown', function (ev) { if (ev.target === modal) { ev.preventDefault(); fechaNome(); } });
    p.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Enter' && ev.target.type !== 'file') { ev.preventDefault(); salva(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); fechaNome(); }
    });
    setTimeout(function () { inome.focus(); }, 0);
  }

  function marca() { raiz.querySelectorAll('.s').forEach(function (b) { b.classList.toggle('sel', +b.dataset.n === sel); }); }
  function mostraBuf() { var n = document.getElementById('css-num'); if (n) { n.textContent = 'nº ' + buf + ' ⏎'; n.style.display = buf ? 'block' : 'none'; } }

  function some() { raiz.classList.remove('on', 'enviando'); buf = ''; }
  // Escolha feita (27/10/2026, pedido do dono: a lista em texto não pode mais aparecer): a tela fica na frente,
  // "abrindo…", até a aba nova abrir ou o omega mandar o próximo menu; a pergunta que vier depois (qual sessão,
  // confirmar) abre no painel de botões (csPede). Só o k (senha do sudo, digitada no terminal) mostra o terminal.
  var espera = 0;
  function manda(k) {
    var d = teclas(k);
    if (!d) return;
    buf = ''; mostraBuf();
    if (/^k/i.test(k) && modo() === MODO.sh) some();
    else {
      raiz.classList.add('enviando');
      clearTimeout(espera);
      espera = setTimeout(function () { raiz.classList.remove('enviando'); }, 2500);
      if (window.csPede) window.csPede();
    }
    digita(d);
    if (t) t.focus();
  }

  // Última tela de cada aba fixa: voltar para a omega ou a sh mostra ela na hora (o omega reenvia em até 1 s).
  // A aba sh saiu daqui em 12/11/2026 (pedido do dono): o inicio.js leva dela para a omega, e a tela Scripts ~/sh não
  // é mais desenhada (o menu "sh" do omega é ignorado no recebe), para não piscar antes da troca.
  var ultimo = {}, ABA = { omega: 'menu' };
  function recebe(m) {
    if (!m) { menu = null; sel = 0; some(); return; }   // saiu da aba (ou escolheu): começa de novo
    if (m.tipo === 'aba') {                                        // troca de aba (botoes.sh esconde)
      var u = ultimo[ABA[m.w]];
      if (!ABA[m.w]) { some(); return; }
      // Sem tela guardada (página recém-aberta): "abrindo…" na frente até o omega mandar a dele (até 1 s).
      if (!u) { clearTimeout(espera); raiz.classList.add('on', 'enviando'); return; }
      m = u;
    }
    if (m.tipo === 'omega' && m.id === 'sh') return;             // tela Scripts ~/sh: não aparece mais (12/11/2026)
    if (m.tipo !== 'omega' || !MODO[m.id]) { some(); return; }   // outra pergunta do omega: fica com os botões
    raiz.classList.remove('enviando');
    // Menu igual ao que já está na tela: nada a refazer (30/10/2026, lentidão: o omega reenvia a cada segundo e
    // a página apagava e recriava todos os cartões — travava a rolagem e o hover, sobretudo no celular).
    var chave = JSON.stringify(m);
    if (menu && menu.id === m.id && chave === desenhado && raiz.classList.contains('on')) { ultimo[m.id] = m; return; }
    // Clique em andamento (botão apertado e ainda não solto): redesenhar agora apagaria o botão e o clique se perderia
    // ("o Início às vezes não abre", 30/10/2026). Guarda o menu e redesenha logo depois de soltar.
    if (apertado && menu && menu.id === m.id && raiz.classList.contains('on')) { ultimo[m.id] = m; pendente = m; return; }
    desenhado = chave;
    ultimo[m.id] = m;
    if (!menu || menu.id !== m.id) sel = 0;                        // outra tela: começa no primeiro
    menu = m;
    if (contas) pintaContas();
    if (aud) { capturaAud(); pintaAuditoria(); } else ofereceAuditoria();
    var n = sessoes().length;
    if (sel >= n) sel = n - 1;
    if (sel < 0 && n) sel = 0;
    var y = raiz.scrollTop;
    desenha();
    raiz.classList.add('on');
    raiz.scrollTop = y;
  }

  function teclado(e) {
    if (!raiz.classList.contains('on')) return;
    if (modal) return;   // ✏️ Nome na tela aberto: as teclas são do campo
    // Botões do ⌥ Tab ou a tela de voz por cima: as teclas são deles.
    if (document.querySelector('#csb.on') || document.querySelector('#csv.on')) return;
    if (e.code === 'Tab' && e.altKey) return;   // ⌥ Tab: os botões do botoes.js abrem por cima desta tela
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key, n = vis.length;
    if (k === 'Escape') { buf = ''; mostraBuf(); }   // sem página inicial desde 12/11/2026: o Esc só limpa o nº
    else if (/^[0-9]$/.test(k)) { if (buf.length < 3) buf += k; mostraBuf(); }
    else if (k === 'Backspace') { buf = buf.slice(0, -1); mostraBuf(); }
    else if (k === 'Enter') { if (buf) manda(buf + '⏎'); else if (vis[sel]) manda(vis[sel].k); }
    else if ((k === 'ArrowRight' || k === 'ArrowDown' || k === 'Tab') && n) { sel = (sel + (e.shiftKey ? n - 1 : 1)) % n; marca(); }
    else if ((k === 'ArrowLeft' || k === 'ArrowUp') && n) { sel = (sel + n - 1) % n; marca(); }
    else if (modo().letras.test(k)) manda(k.toLowerCase() + '⏎');
    else return;
    e.preventDefault(); e.stopPropagation();
  }

  function monta() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    raiz = tag('div', null, null, document.body); raiz.id = 'css';
    w = tag('div', 'w', null, raiz);
    window.addEventListener('cs-menu', function (ev) { recebe(ev.detail); });
    // Segura o redesenho do apertar ao soltar (mouse ou dedo); o click dispara antes do setTimeout.
    raiz.addEventListener('pointerdown', function () { apertado = true; }, true);
    window.addEventListener('pointerup', solta, true);
    window.addEventListener('pointercancel', solta, true);
    function solta() {
      if (!apertado) return;
      setTimeout(function () { apertado = false; if (pendente) { var m = pendente; pendente = null; recebe(m); } }, 0);
    }
    // Esc cancela a janela aberta (nome, nova sessão, servidor, contas, auditoria) esteja o foco onde estiver (30/12/2026,
    // pedido do dono: "ao clicar Esc a operação deve ser cancelada, pois isso é um app"). Antes só valia com o foco dentro
    // dela: no app do Mac (WebKit) clicar num botão não dá foco a ele, e o Esc ia para o terminal.
    window.addEventListener('keydown', function cancelaModal(e) {
      if (e.key !== 'Escape' || !modal || e.isComposing) return;
      if (document.querySelector('#csb.on') || document.querySelector('#csv.on')) return;   // painel ou voz por cima: o Esc é deles
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (aud) fechaAud(true);
      else if (contas) { fechaContas(); modal = null; }
      else fechaNome();
    }, true);
    document.addEventListener('keydown', teclado, true);
  }
  if (document.body) monta(); else document.addEventListener('DOMContentLoaded', monta);
})();
