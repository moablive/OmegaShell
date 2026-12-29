# Sessão por voz no OmegaShell — plano

> Pedido do dono (voz, 28/12/2026): *"um botão de mais que inicia uma sessão por áudio, para eu bater
> papo com ele pelo microfone do telefone e ele me responder com base em todos os dados e toda a IA
> do servidor… algo mais dinâmico, sem ter que passar pelo Telegram usando o Agente Hermes"* e
> *"quero que seja possível selecionar a voz dele. Eu não gosto muito dessa voz aqui do Telegram"*
> (a voz atual é o Piper `pt_BR-cadu-medium`).

Documento de arquitetura e decisão. Fase **v1 (push-to-talk)** é a implementada; a **v2 (conversa
contínua)** fica aqui planejada e **não** implementada.

---

## 1. O que já existe (medido em 28/12/2026, não suposto)

| Peça | Onde | Medida |
|---|---|---|
| ASR | `moabinhoia_whisper_fast`, `onerahmet/...:latest-gpu`, `small` float16 | **0,77 s** para 5,1 s de fala; 474 MiB de VRAM |
| TTS Piper | `moabinhoia_piper` (`127.0.0.1:9020`), 4 vozes pt_BR | **0,63 s** para 5,1 s de áudio; **CPU**, 0 VRAM |
| TTS clonado | `moabinhoia_voz` (`127.0.0.1:9021`), F5-TTS pt-BR, voz `moab` | GPU, healthy |
| VoiceStudio | `server_voicestudio` (`127.0.0.1:3900`), CUDA, v0.5.6 | só 1 perfil, `demo0001`, **inglês** |
| Cérebro | `hermes chat … -c <sessão>` como `awlsrv` | turno com ferramenta **23 s**; turno de conversa **7 s** |
| GPU | RTX 3060 | 3.524 / 12.288 MiB em uso → ~8,3 GB livres |

**Não há modelo novo a baixar.** O pedido de "várias vozes pt-BR" já é atendido pelas 4 do Piper +
a voz clonada `moab`. Baixar modelos extras do `rhasspy/piper-voices` foi **descartado**: as 4
instaladas são as únicas pt_BR de qualidade publicadas lá, e o custo (disco, checksum, deploy) não
compra voz nova nenhuma.

### O "assistente pessoal" que o dono já vinha montando

Encontrado e **reaproveitado, não duplicado**: as stacks `projects/moabinhoia/stacks/{piper,voz,voicestudio,whisper,leitor}`.
A `voz` é explícita no cabeçalho: *"Voz do Moab (F5-TTS pt-BR) — a voz do Moabinho IA. Mesma API do
Piper"*, com fallback para o Piper. A `voicestudio` é o app de clonagem/design de voz do dono, já
na GPU e já publicado na Tailscale *"para o Hermes do srvbonatoeferraz usar a voz desta GPU"*.
Esta tela usa **exatamente** esses serviços; nada paralelo é criado.

---

## 2. Decisão de arquitetura

```
 iPhone (PWA omegashell.astralwavelabel.com, LoginHUB + 2FA)
    │  MediaRecorder → audio/webm (segurar para falar)
    ▼  POST /_cs/voz/turno          (cookie cs_sessao httpOnly)
 nginx :8080 do container astralwave_omegashell
    │  auth_request /_cs/verificar  ← gateway confere o JWT do hub (2FA, revogação)
    ▼  proxy_pass http://unix:/run/voz/voz.sock   (bind mount :ro, 0600)
 awl-voz-omega  (Python, systemd --user, usuário awlsrv) — SEM porta TCP
    ├─ ASR    POST http://<tailscale>:9011/asr?language=pt&output=txt
    ├─ Cérebro  hermes chat --in /home/awlsrv -c "Voz OmegaShell <sub>" -Q --format stream-json --query-file
    └─ TTS    POST 127.0.0.1:9020/tts (Piper) | 127.0.0.1:9021/tts (moab) | 3900 (VoiceStudio)
```

### Por que `hermes chat -c` e **não** um `api_server` em gateway dedicado

O pedido é "o mesmo poder do Telegram". O gateway dedicado por perfil (padrão da casa, usado no
`naoteesquece`) existe para **reduzir** superfície de um perfil exposto a terceiros — ele nasce com
skills arquivadas e toolsets cortados. Aqui o cliente é **o próprio dono, atrás do LoginHUB com
2FA**, e o requisito é o oposto: poder total (skills, Conselho, servidores).

Então:

- **`hermes chat -c` no perfil `default`, como `awlsrv`** = literalmente o mesmo binário, o mesmo
  perfil, as mesmas ~210 skills e o mesmo Conselho que o Telegram usa. Zero divergência de poder,
  zero perfil novo para manter em sincronia. É também o caminho já provado da casa
  (`awl-moabinho-hermes`, `awlfala`).
- Um `api_server` dedicado exigiria perfil novo, unit nova, chave nova e — para ter o mesmo poder —
  liberar **todos** os toolsets nessa superfície HTTP. Mais peças, mais chave para vazar, nenhum
  ganho. **Descartado.**
- Custo do `chat -c`: ~1,5 s de arranque de processo por turno (já dentro dos 7 s medidos) e
  reinjeção do contexto a cada turno (86 k tokens de entrada no 2º turno, com 57 k de *cache read*).
  Aceitável; é o mesmo custo que o bot do Telegram já paga hoje.

**Prova de memória entre falas** (o requisito "histórico da sessão mantido"): turno 1 respondeu
"8.384 MiB livres"; turno 2, *"qual foi o número que você acabou de me dizer?"*, respondeu
**"8384 MiB"** sem ferramenta, em 7 s. O `-c "Voz OmegaShell <sub>"` resolve o contexto.

### Por que socket unix e **nem mesmo** porta em loopback

Container na bridge não alcança `127.0.0.1` do host; abrir porta na bridge ou na Tailscale exporia o
backend a **todos** os ~75 containers (o `DOCKER-USER` só filtra FORWARD).

🔴 **A primeira versão deste backend escutava em `127.0.0.1:7694` com um `socat` fazendo a ponte
para o socket — e isso era um bypass de autenticação completo**, pego pelo 🛡️ SEC na revisão:

```
curl -XPOST 127.0.0.1:7694/amostra -d '{"voz":"pt_BR-cadu-medium"}'    → 401
curl -XPOST 127.0.0.1:7694/amostra -H 'X-Voz-Sub: 1' -d '{...}'       → 200
```

O header que o nginx põe depois do `auth_request` é trivial de forjar por **qualquer processo do
host**, e em `/texto` isso daria um `hermes chat` com perfil `default`, ~210 skills e shell — sem
cookie, sem 2FA, sem nginx. "Loopback é interno" é falso: loopback é o host inteiro.

**Conserto aplicado (tira peça, não soma):** o Python escuta o **socket unix direto**
(`ThreadingHTTPServer` com `address_family = AF_UNIX`, `chmod 0600`, unlink do socket órfão no
start). O serviço `awl-voz-omega-sock` (socat) foi **apagado**. Prova: `ss -ltnp | grep 7694` volta
vazio e o mesmo `curl` acima dá `HTTP=000`.

A pasta é montada, nunca o arquivo (o inode é recriado a cada restart). O nginx do container roda
como **uid 1000** (usuário `shell` do Dockerfile), o mesmo uid do `awlsrv` no host — por isso
`0600` basta, e não o `0666` que o caso `naoteesquece` exigiu (lá o nginx é uid 101). Controle de
acesso triplo: bind mount, permissão do socket e o `auth_request`.

---

## 3. Perímetro de segurança

1. **Nada novo na internet.** A superfície pública continua sendo só a PWA atrás da Cloudflare +
   LoginHUB + 2FA. As rotas de voz vivem debaixo do mesmo `auth_request /_cs/verificar` do terminal:
   sessão ausente, expirada ou revogada → **401** (o `error_page 401 403 = @entrar` do terminal
   **não** é replicado nas rotas de voz: API devolve 401 em JSON, não redirect, para o `fetch` não
   receber HTML de login achando que deu certo).
2. **O backend de voz não escuta em porta nenhuma — nem em loopback.** Só o socket unix `0600`,
   montado `:ro` em um único container. Prova: `ss -ltnp | grep 7694` volta vazio.
3. **Sem chave de aplicação nova.** O passe é o cookie do hub, conferido pelo gateway que já existe.
   Nada de token próprio para vazar ou rotacionar.
4. **Segredo só em `.env`.** A chave do VoiceStudio entra na unit por
   `EnvironmentFile=…/stacks/voicestudio/.env` — nunca é lida, impressa ou copiada.
5. **Ações de risco: quem segura é o Hermes, não a tela.** O 🛡️ SEC derrubou a versão anterior
   deste parágrafo, que descrevia um controle inexistente. A verdade medida:
   - o turno roda com **`-Q`** e `approvals.single_query_mode` **não está definido** no
     `~/.hermes/config.yaml` — nesse modo o Hermes **NEGA** a ferramenta que precisaria de
     aprovação, não a confirma. É esse o gate real;
   - os botões ✅/✖ da tela são **atalho de digitação**, não aprovação: uma regex no texto da
     resposta desenha dois botões que mandam "Sim, pode seguir." como **turno novo**;
   - 🔴 **ligar `single_query_mode: approve` para "destravar a voz" auto-aprovaria tudo também no
     bot do Telegram** — é o mesmo perfil e o mesmo arquivo de config. Não faça.
6. **Teto global de turnos.** A trava por conversa não basta: o id da conversa é escolhido pelo
   cliente, e trocá-lo a cada POST daria N processos `hermes` na 3060. Há um
   `threading.Semaphore(2)` global antes dela, devolvendo 429.
7. **A chave do VoiceStudio não entra no agente.** O `EnvironmentFile` põe `OMNIVOICE_API_KEY` no
   ambiente do serviço; o filho `hermes` recebe um env **montado à mão** (`HOME`, `PATH`, `LANG`,
   `TZ`, `TERM`). Repassar `os.environ` entregaria a chave ao processo mais curioso da casa.
8. **Limites duros no backend**: áudio ≤ 8 MB e ≤ 120 s; texto ≤ 4.000 caracteres; tipos aceitos só
   `audio/webm|ogg|wav|mp4|mpeg|aac`; `hermes` com timeout de 180 s.
9. **Trilha de auditoria.** O `location /_cs/voz/` faz `auth_request_set $cs_conta`, então o
   `log_format cloudshell` grava a conta do hub, e o nginx repassa `X-Voz-Ip` para o log do backend
   (conta, IP, voz, tamanho e tempos). **Nunca o que foi dito** — é conteúdo, não trilha.
10. **Sem Telegram.** A tela não notifica nada; `awlnotify` fica fora do caminho do turno.

---

## 4. Fase v1 — push-to-talk (implementada)

**UI.** No cartão do servidor da tela Sessões, o botão **＋** passa a abrir um painel curto com duas
opções: **⌨️ Terminal** (o `n<n>⏎` de sempre, comportamento atual preservado) e **🎙️ Sessão por
voz**. A voz só é oferecida no servidor onde o backend vive (`awlsrv`); nos outros o ＋ segue direto
para o terminal, sem painel — não existe backend de voz no `srvbonatoeferraz` (sem GPU, decisão de
centralizar no awlsrv).

**Tela de voz** (`pwa/voz.js`, mesmo vidro do `botoes.js`):
- botão grande **segurar para falar** (`pointerdown`/`pointerup`, `MediaRecorder`), com contador;
- bolhas de conversa: a transcrição do que foi dito e o texto da resposta;
- a resposta **toca sozinha** (o `<audio>` nasce dentro do gesto do dedo, senão o Safari bloqueia);
- **seletor de voz** com amostra (▶) e persistência em `localStorage` (`omega-voz-voz`);
- ✅/✖ para confirmar ação de risco; ✕ fecha e volta às Sessões.

**Vozes oferecidas na v1** (todas já no servidor, 0 download):

| Voz | Motor | Observação |
|---|---|---|
| `pt_BR-cadu-medium` | Piper (CPU) | 135 Hz, a mais grave — padrão da casa |
| `pt_BR-jeff-medium` | Piper (CPU) | 148 Hz |
| `pt_BR-edresson-low` | Piper (CPU) | 149 Hz |
| `pt_BR-faber-medium` | Piper (CPU) | padrão antigo |
| `moab` | F5-TTS (GPU) | **voz clonada** do dono, stack `voz` — mas custa **~12 s** por resposta curta |
| perfis pt do VoiceStudio | VoiceStudio (GPU) | descobertos em tempo de execução; hoje **nenhum** |

O VoiceStudio é consultado a cada abertura da tela: no dia em que o dono clonar/desenhar uma voz
pt-BR por lá, ela **aparece sozinha** no seletor, sem deploy. É o gancho pedido para "selecionar a
voz dele" sem criar nada paralelo.

**Latência esperada por turno** (soma das medidas reais):

| Etapa | Tempo |
|---|---|
| upload do áudio (4G) | 0,2–0,6 s |
| ASR (whisper small, GPU) | ~0,8 s para 5 s de fala |
| Hermes — conversa simples | ~7 s |
| Hermes — com ferramenta (ler GPU, docker, git) | ~23 s |
| TTS Piper | ~0,6 s |
| TTS F5-TTS (voz clonada `moab`) | ~12 s para 3,5 s de áudio |
| **total com voz Piper** | **~9 s** conversa · **~21-25 s** quando ele vai ao servidor |
| **total com a voz clonada** | some ~12 s a tudo acima |

Medições de ponta a ponta reais, pelo socket (áudio sintético gerado pelo próprio Piper):
**12,7 s** no 1º turno com ferramenta, **6,5 s** no 2º turno de conversa, **21,0 s** pelo caminho
completo do nginx com sessão nova. A voz clonada `moab` é bonita e **lenta**: deixe-a para quando
a resposta importar mais que o tempo.

Honestidade: **não é conversa de telefone**. É walkie-talkie com um agente que vai ao servidor
buscar a resposta. O que encurta de verdade não é o ASR nem o TTS — é o Hermes, e isso é o modelo,
não a tubulação.

**Uso de GPU/RAM.** Pior caso v1 = whisper (474 MiB) + F5-TTS da voz `moab`. Com as vozes Piper
(padrão) o incremento de VRAM é **zero** — Piper é CPU. O backend Python fica em ~40 MB de RSS. Nada
de modelo novo residente.

---

## 5. Fase v2 — conversa contínua (planejada, NÃO implementada)

Objetivo: falar sem segurar botão, com o agente detectando fim de fala (VAD) e podendo ser
interrompido no meio da resposta (*barge-in*).

**Pipecat (`pipecat-ai/pipecat`) — avaliado pela skill `avaliacao-de-ferramenta-externa`:**

- *Serve para quê:* orquestra exatamente este pipeline (VAD Silero → STT → LLM → TTS → player) com
  barge-in pronto e transporte WebRTC. É a ferramenta certa para o problema certo.
- *Custo real:* Python 3.10+ com `torch` para o Silero VAD, um transporte WebRTC
  (Daly/LiveKit/`SmallWebRTCTransport`) e um **processo residente** — quebra o modelo "um turno, um
  `hermes chat`". O Hermes entraria como *custom LLM service*, o que obriga a manter um adaptador
  entre o Pipecat e o `stream-json` do Hermes.
- *Risco:* dependência pesada e em evolução rápida no caminho de uma superfície autenticada; WebRTC
  abre negociação de mídia (STUN/TURN) que hoje não existe no perímetro.
- **Veredito:** não entra na v1. Para a v2 o caminho barato é **WebSocket + VAD no navegador**
  (`AudioWorklet` com energia + zero-crossing, ou o Silero em WASM): 0 dependência nova no servidor,
  0 mudança de perímetro (o WebSocket passa pelo mesmo `auth_request`), e resolve 80% do pedido
  (não precisar segurar o botão). Pipecat só se o dono quiser barge-in com voz realmente natural e
  aceitar o processo residente.
- Pré-requisito real da v2, independente de ferramenta: **resposta em streaming**. Falar só depois
  de 7–23 s de silêncio continua ruim com ou sem VAD. Isso quer dizer consumir os eventos `text` do
  `--format stream-json` por frase e mandar cada frase ao `/stream` do Piper (que já existe e
  entrega o 1º chunk em ~200 ms). **Esse** é o próximo passo de maior retorno — maior que o VAD.

---

## 6. Custo

- **Assinatura Max (Claude Code)**: o turno de voz consome a mesma cota do turno de Telegram. O 2º
  turno medido custou 86 k tokens de entrada (57 k lidos do cache). Conversa por voz é mais barata
  em palavras e mais cara em turnos — convém falar frases inteiras, não monossílabos. Não há gasto
  novo de API: é a conta do dono, pelo caminho que já estava sendo usado.
- **Infra**: R$ 0. Nenhum serviço novo, nenhum modelo baixado, nenhuma porta publicada.

## 7. Riscos

| Risco | Mitigação |
|---|---|
| Safari/iOS não tocar o áudio | o `<audio>` é criado e `play()` chamado dentro do gesto do dedo |
| `MediaRecorder` sem `audio/webm` no Safari | o backend aceita `mp4`/`ogg`/`wav`; o whisper lê todos via ffmpeg |
| ASR transcrever errado e o agente agir | confirmação de risco só por toque ✅/✖, nunca por voz |
| Turnos empilhando e derrubando a GPU | lock de um turno por sessão + teto de 120 s de áudio |
| `hermes` travar e segurar a conexão | timeout de **90 s** no turno (abaixo dos ~100 s em que a Cloudflare corta com 524), com erro em português na tela |
| Sessão de voz crescer sem fim no contexto | botão "↺ Nova conversa" troca o nome da sessão do `-c` |
| Turnos paralelos derrubando a GPU | `Semaphore(2)` global no backend → 429 |
| OOM matando o `hermes` no meio do turno | `MemoryMax=8G` na unit (2 G matava turno legítimo que compila) |
| ASR/TTS abertos na tailnet (9011/9020/9021/3900, sem senha) | **pendência herdada**: qualquer nó da tailnet manda áudio para a GPU. Conserto = publicar em `127.0.0.1` e apontar `AWL_WHISPER_URL` para loopback |
| Script velho em cache na Cloudflare | `voz.js` entra no mesmo `location` `no-store` + `?v=` do build |
| Deploy derrubar a PWA | tag de rollback da imagem **antes**, `redeploy.sh` do painel |

## 9. Revisão do Conselho (28/12/2026)

### 🛡️ SEC — veredito **ATENÇÃO**, liberado após o item 1

`awlsec-guardrail` sobre os 5 arquivos: **APROVADO** (SAST, segredos, supply chain, Docker). Os
furos foram de arquitetura, que o scanner não pega:

| # | Achado | Estado |
|---|---|---|
| 1 | **CRÍTICO** — `127.0.0.1:7694` aceitava `X-Voz-Sub` forjado: LoginHUB e 2FA viravam enfeite | ✅ **corrigido** — socket unix direto, socat apagado, porta inexistente |
| 2 | ALTO — o doc descrevia um gate de confirmação que o código não tinha | ✅ **texto corrigido** (§3.5) |
| 3 | ALTO — a trava por conversa não segura nada: o id é escolhido pelo cliente | ✅ `Semaphore(2)` global |
| 4 | MÉDIO — `os.environ` repassava a chave do VoiceStudio ao agente | ✅ env montado à mão |
| 5 | MÉDIO — `MemoryMax=2G` mataria o `hermes`, não o abuso | ✅ 8 G |
| 6 | MÉDIO — trilha de voz sem conta e sem IP | ✅ `auth_request_set $cs_conta` + `X-Voz-Ip` |
| 7 | BAIXO — ASR/TTS abertos na tailnet sem senha; `tailscale ip` a cada turno | ⚠️ IP cacheado; **publicar 9011 em loopback é pendência do dono** (mexe na stack do whisper) |

Elogiado e preservado: argv em lista com `--query-file` (sem shell), `PrivateTmp`, socket 0600 com
uid batendo dos dois lados, `@voz_sem_sessao` em JSON, `Cookie ""` no proxy e o cookie do hub em
`SameSite=Strict` (CSRF já coberto, não precisa de token).

### 🧭 Tech Lead — decisão **aprovada**, 3 riscos

- **(a)** `hermes chat -c` está certo: *"o gateway dedicado existe para CORTAR poder de um perfil
  exposto a terceiro; aqui o cliente é o dono atrás de LoginHUB+2FA e o requisito é poder total"*.
  Com a ressalva de que é decisão de v1 — cai sozinha quando a v2 exigir processo residente.
- **(b1)** doc divergindo do código → corrigido nesta revisão (§3.2 e rollback).
- **(b2)** timeout em três camadas sem acordo: a Cloudflare corta em ~100 s e o backend cortava em
  180 → **`TIMEOUT_HERMES` baixado para 90 s**; o `proxy_read_timeout` já estava em 240 s e a vaga
  já era liberada em `finally`.
- **(b3)** contexto crescendo sem teto (86 k de entrada no 2º turno) → **conversa parada por 30 min
  começa sozinha**, sem depender de o dono apertar "↺".
- **(c)** o que **não** fazer na v2: não trocar `chat -c` por processo residente antes de ter
  streaming por frase; não entrar com Pipecat/WebRTC (STUN/TURN é perímetro novo); não abrir porta
  "só em loopback" de novo; não aceitar confirmação de ação de risco por voz.

## 10. Provas (medidas, não prometidas)

| O que | Resultado |
|---|---|
| Turno completo pelo socket, áudio sintético do Piper | `HTTP 200`, 12,7 s, transcrição + resposta + WAV de 12,1 s |
| Memória entre falas | 2ª fala *"repita só o número"* → **"8384 MiB"**, 6,5 s, sem ferramenta |
| Turno completo **pelo nginx** → socket → host | `HTTP 200`, 21,0 s |
| `/vozes`, `/turno`, `/texto` **sem sessão**, em produção | **401** com `content-type: application/json` |
| Terminal (`/`) sem sessão | **302 → /entrar** (inalterado) |
| O bypass do SEC, depois do conserto | `HTTP=000` (não há porta) |
| Largura em 390 px (Sessões e Voz) | `scrollWidth 390 = innerWidth`, 0 elementos cortados |
| Desktop 1440 px | idem, sem regressão |
| Alvos de toque no celular | botão de falar 76 px, seletor 46 px, ▶ 46 px, ⌨️/🎙️ 44 px (HIG) |
| Vozes no seletor | 5 (4 Piper pt_BR + a clonada `moab`) |
| `nginx -t` na imagem publicada | ok |
| Fronts públicos após o deploy | `/entrar`, `/voz.js`, `astralwavelabel.com/api/artists` → 200 |

## 8. Rollback

1. Antes do deploy: `docker tag astralwavelabel-astralwave_omegashell astralwavelabel-astralwave_omegashell:rollback-<data>`.
2. Reverter a imagem: `docker tag …:rollback-<data> astralwavelabel-astralwave_omegashell` + `redeploy.sh --no-build Astral_Wave/astralwavelabel`.
3. Desligar só a voz sem tocar na PWA: `systemctl --user stop awl-voz-omega` →
   as rotas `/_cs/voz/*` passam a devolver 502 e o botão ＋ continua abrindo o terminal.
4. O código da PWA é só aditivo (um arquivo novo + um painel no ＋): reverter o `sessoes.js` devolve
   o comportamento anterior do botão.
