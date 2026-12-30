# Sessão por voz no OmegaShell — plano

> Pedido do dono (voz, 28/12/2026): *"um botão de mais que inicia uma sessão por áudio, para eu bater
> papo com ele pelo microfone do telefone e ele me responder com base em todos os dados e toda a IA
> do servidor… algo mais dinâmico, sem ter que passar pelo Telegram usando o Agente Hermes"* e
> *"quero que seja possível selecionar a voz dele. Eu não gosto muito dessa voz aqui do Telegram"*
> (a voz atual é o Piper `pt_BR-cadu-medium`).

Documento de arquitetura e decisão. **v1 (segurar para falar)** no ar desde 28/12/2026; **v2
(resposta falada em streaming por frase + conversa contínua com VAD e interrupção)** implementada e
publicada no mesmo dia — §5.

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

## 5. Fase v2 — streaming por frase + mãos livres (IMPLEMENTADA em 28/12/2026)

Objetivo: falar sem segurar botão, ouvir a resposta começar antes de ela terminar de ser escrita, e
poder interromper no meio (*barge-in*). A ordem seguiu a recomendação escrita na própria v1 —
**streaming primeiro, VAD depois**: falar só depois de 7–23 s de silêncio continua ruim com ou sem VAD.

**Pipecat continua de fora** (avaliado na v1 pela skill `avaliacao-de-ferramenta-externa`): traria
`torch` para o Silero VAD, um transporte WebRTC com STUN/TURN — perímetro novo — e um processo
residente, que quebra o modelo "um turno, um `hermes chat`". O caminho barato previsto lá era
**VAD no navegador**, e foi o que se fez: **zero dependência nova no servidor, zero mudança de
perímetro**.

### 5.1 Resposta em streaming por frase

```
POST /_cs/voz/turno-stream        (mesmo location, mesmo auth_request, mesmo socket unix)
 ← HTTP/1.1 200, Transfer-Encoding: chunked, Content-Type: application/x-ndjson
   {"t":"inicio"}                      ← sai em ~2 ms, ANTES do ASR
   {"t":"dito","texto":"..."}          ← o que o whisper entendeu
   {"t":"texto","i":1,"texto":"..."}   ← uma frase, assim que o Hermes a termina
   {"t":"fala","i":1,"audio":"data:audio/wav;base64,..."}   ← a MESMA frase, já falada
   {"t":"ping"}                        ← a cada 5 s quando não há nada a dizer
   {"t":"fim","texto":"<resposta consolidada>","ms":…}
```

O backend lê o `--format stream-json` do `hermes chat -c` com `Popen` **conforme chega** (medido: os
eventos `text` saem a cada 50–100 ms, não em bloco no fim), corta por frase, sintetiza frase a frase no
Piper e empurra. São três atores por turno: **leitor** (stream-json → frases), **falador** (frase → WAV,
um de cada vez, para chegarem na ordem) e o **gerador**, que escreve na conexão.

**Por que NDJSON sobre HTTP chunked, e não WebSocket nem SSE.** O WebSocket obrigaria a falar o
protocolo de quadros na mão (o backend é `http.server` da biblioteca padrão) e a abrir um `location`
novo com `Upgrade` — superfície nova numa rota autenticada, exatamente o que a v1 evitou. O SSE
acrescenta um formato de texto só para reempacotar JSON que já é JSON. O NDJSON reaproveita o
`location /_cs/voz/` que já existe, com o mesmo `auth_request`. **Atrás da Cloudflare funciona** porque
(a) o primeiro byte sai em milissegundos — o corte de ~100 s dela conta o PRIMEIRO byte, não o último —
e (b) `application/x-ndjson` não está na lista de tipos que ela comprime, e compressão é o que costuma
bufferizar. Do lado do nginx foram duas linhas no mesmo `location`: `proxy_buffering off` e `gzip off`.
Sem elas o NDJSON chega inteiro de uma vez e o ganho some **sem nenhum erro aparecer**.

**Timeouts, agora em acordo:**

| Camada | v1 | v2 | Porquê |
|---|---|---|---|
| Cloudflare | cortava em ~100 s esperando o 1º byte | deixou de pesar | o 1º byte sai antes do ASR |
| `proxy_read_timeout` | 240 s | 240 s | é a janela ENTRE eventos, e há `ping` de 5 s |
| 1º texto do Hermes | — | **`TIMEOUT_PRIMEIRO` 90 s** | se ele não escreveu nada em 90 s, algo quebrou |
| turno inteiro | `TIMEOUT_HERMES` 90 s | **`TIMEOUT_TURNO` 240 s** | com streaming, resposta longa deixou de ser sintoma |

A rota antiga `/turno` continua existindo, com os 90 s de sempre: é o caminho de recuo para navegador
sem `response.body` (Safari antigo) e não foi tocada.

**Cancelamento.** Fechar a conexão (interromper, sair da tela, perder a rede) tem de matar o `hermes` e
devolver a vaga — senão a GPU segue trabalhando para ninguém. Duas sondas: o `ping` de 5 s (escrever em
socket fechado estoura) e uma **sonda `MSG_PEEK` em thread paralela**, que derruba a detecção para menos
de 1 s. O filho nasce com `start_new_session=True` e morre por **`killpg`** — `proc.kill()` sozinho
deixaria neto (ferramenta, shell) rodando na placa.

### 5.2 Mãos livres (VAD no navegador) e interrupção

**`AnalyserNode`** com `getByteTimeDomainData` (existe em todo navegador com Web Audio; o `Float` só a
partir do Safari 14.1).

| Parâmetro | Valor | Porquê |
|---|---|---|
| quadro | 50 ms (`setInterval`) | `requestAnimationFrame` é congelado em segundo plano |
| início de fala | RMS > máx(ruído×3; 0,012) por 3 quadros | 150 ms evita porta batendo |
| fim de fala | RMS < máx(ruído×1,8; 0,008) por **1,0 s** | histerese: sair exige menos energia que entrar |
| fala mínima | 400 ms | tosse não vira turno |
| **interromper** | RMS > máx(ruído×6; **0,06**) por 5 quadros | o eco do alto-falante não pode cancelar sozinho |
| piso de ruído | média móvel 0,92/0,08, **congelada enquanto fala** | sem isso a própria fala sobe o chão e o VAD fica surdo |

**Não ouvir a si mesmo** tem duas camadas: `echoCancellation: true` no `getUserMedia` e — a que de fato
vale — **o gravador é parado enquanto ele fala**; durante a resposta o microfone só serve para
interromper, com o limiar 6×. O gravador contínuo é **reciclado a cada 2,5 s de silêncio**: sem isso o
turno levaria minutos de nada ao whisper (e não dá para guardar só o último pedaço — num `webm` do
`MediaRecorder` os blocos posteriores não são decodificáveis sem o primeiro).

**Interrupção** vale por voz ou por toque (no botão ✋ ou em qualquer ponto da conversa). Ela para o
áudio na hora, **aborta o `fetch`** (o que mata o `hermes` no servidor) e volta a ouvir. Quem
interrompeu falando já está no meio da frase: a gravação começa dali, perdendo o quarto de segundo que o
detector levou para ter certeza — é o preço de não gravar enquanto o alto-falante toca.

**Saída de áudio em Web Audio, não `<audio>`.** As frases chegam uma a uma e precisam tocar coladas: com
um elemento por frase há buraco audível na troca e não dá para parar no mesmo instante — e parar no
mesmo instante é o que a interrupção exige. Cada frase é agendada em `proximoInicio`, que é o fim exato
da anterior. A decodificação é assíncrona, então há uma **corrente de promessas** (ordem: sem ela a
frase 3, curta, tocaria antes da 2, longa) e um **contador de geração** (frase em decodificação quando a
interrupção chega não pode tocar depois de tudo parar).

**iOS.** O `AudioContext` nasce/retoma dentro do gesto do dedo (`destrava()` no primeiro `pointerdown`,
na troca de modo e na amostra). Ao abrir a tela o modo volta a "segurar para falar" mesmo que o contínuo
estivesse ligado: contínuo precisa de microfone, que precisa de gesto.

### 5.3 Turno fantasma: o filtro que o modo contínuo exigiu

O whisper **não devolve string vazia em silêncio** — ele alucina a legenda com que foi treinado. Na v1
isso quase não aparecia porque o dono segurava o botão; no modo mãos-livres um ruído de 0,9 s vira turno
fantasma: o agente responde ao nada, fala sozinho, e o VAD ouve a própria resposta. `e_ruido()` corta
"Legendas pela comunidade Amara.org", "Obrigado.", "Tchau.", reticências, enchimento ("hum", "ahn") e
repetição da mesma palavra — nos **dois** caminhos (`/turno` e `/turno-stream`). O que **não** entra na
lista: "sim", "não", "pode", "para". São respostas legítimas a uma pergunta do agente, e engoli-las
seria pior que um turno fantasma.

### 5.4 Latência medida (não prometida)

Mesma pergunta, mesma voz Piper, sessão nova nos dois casos:

| Caminho | 1º som | Total |
|---|---|---|
| **v1** `/turno`, pelo socket | **20,8 s** | 20,8 s |
| **v2** `/turno-stream`, pelo socket | **10,6 s** | 16,4 s |
| **v2** pelo caminho completo nginx → socket (imagem real) | **10,3 s** | 14,3 s |

**Metade do tempo até a primeira palavra.** O ganho cresce com o tamanho da resposta, e cresce mais
ainda quando o Hermes vai ao servidor: ele costuma anunciar o que vai fazer antes de ir. O que o
streaming **não** conserta é o arranque de ~2 s do `hermes chat` nem os ~5 s do modelo até o primeiro
token — isso é o cérebro, não a tubulação, e continua sendo o próximo alvo.

### 5.5 O que continua valendo da v1

Perímetro inteiro: socket unix 0600 sem porta TCP, `auth_request` do LoginHUB com 2FA, 401 em JSON,
`X-Voz-Sub` posto pelo nginx, env do filho montado à mão (sem a chave do VoiceStudio), `-Q` (ação de
risco é **negada**, não confirmada), confirmação só por toque, `Semaphore(2)`, tetos de 8 MB e 120 s,
conversa ociosa de 30 min, seletor de voz com amostra, e trilha com conta e IP **sem o que foi dito**.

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
| `hermes` travar e segurar a conexão | v1: 90 s no turno. v2: 90 s até o **1º texto** e 240 s no turno inteiro — o 1º byte sai antes do ASR, então a Cloudflare não corta mais, e o `ping` de 5 s segura a conexão |
| Navegador sumir no meio e deixar o `hermes` na GPU | sonda `MSG_PEEK` (<1 s) + `ping`; o filho nasce em sessão própria e morre por `killpg`; a vaga volta no `finally` |
| Modo contínuo responder ao próprio alto-falante | não se grava enquanto ele fala; `echoCancellation`; interromper exige 6× o ruído de fundo |
| Ruído de 1 s virar turno fantasma | `e_ruido()` corta as alucinações típicas do whisper em silêncio, nos dois caminhos |
| nginx ou CDN bufferizarem o NDJSON e matarem o ganho **sem erro** | `proxy_buffering off` + `gzip off` no location, `X-Accel-Buffering: no` do backend, tipo `application/x-ndjson` (a Cloudflare não comprime) — e a prova é medir o instante de cada evento, não só o total |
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

### Revisão da v2 (28/12/2026, duas rodadas)

A primeira rodada estourou o tempo dos dois conselheiros, mas rendeu quatro achados **provados em
execução**; a segunda conferiu os consertos e achou mais. Tudo abaixo foi corrigido **antes** do deploy.

| # | Quem | O quê | Conserto |
|---|---|---|---|
| 1 | 🛡️ SEC (ALTA) | Com o ✅/✖ na tela o modo mãos-livres **religava o VAD**, e um "pode sim" falado (ou alucinado pelo whisper, que de propósito não filtra "sim"/"pode") entrava como turno e valia como consentimento | `aguardandoConfirma` desarma o microfone e volta para "segurar para falar" até alguém **tocar**; a tela passou a dizer "responda tocando — por voz não vale" |
| 2 | 🧭 TL (ALTO) | `TIMEOUT_TURNO`/`TIMEOUT_PRIMEIRO` só eram conferidos dentro do `except queue.Empty`: **agente que escreve a cada <5 s nunca era cortado** (provado: 12 s de turno com teto de 3 s) | teto conferido em toda volta do laço — reprovado: 3,1 s com teto de 3 s |
| 3 | 🧭 TL (ALTO) | `_transcreve_com_ping` tinha `while True` **sem prazo**: whisper que responde em gotas pingaria para sempre, com a vaga e a trava presas | prazo total `TIMEOUT_ASR + 10` |
| 4 | 🧭 TL (ALTO) | O corte por frase **retalhava bloco de código**: `(?<=\S)[:;]` casa cada dois-pontos, e `image: python:3.12-alpine` virava três falas — o agente lia caminho de arquivo em voz alta | `dentro_de_bloco()` não corta dentro de ``` aberta e `limpa_fala` troca o bloco por "um bloco de código"; teste de unidade cobre bloco, tabela, lista e versão |
| 5 | 🧭 TL (ALTO) | iOS suspende `AudioContext` e congela o VAD ao bloquear a tela: o contínuo ficava **mudo sem erro** | `visibilitychange` aborta o turno, volta para "segurar para falar" e **diz isso na tela** |
| 6 | 🛡️ SEC (ALTA) | Um **container de teste** estava de pé com o socket montado e porta publicada, usando uma conf que autorizava tudo — o bypass do LoginHUB da v1 renascido como artefato de teste | containers parados **e removidos**, `nginx-teste.conf` apagado do disco, `127.0.0.1:18080` responde `000` |
| 7 | 🛡️ SEC + 🧭 TL (MÉDIA) | Os tetos **somavam**: 120 s de ASR + 240 s de turno = ~6 min com a vaga presa, e só há 2 vagas | o prazo do turno nasce no início do **pedido** (`nascido_em`), não no fim do ASR |
| 8 | 🛡️ SEC + 🧭 TL (MÉDIA) | 30 s de prazo de escrita derrubaria turno legítimo em 4G ruim (um evento de fala passa de 0,5 MB) | `VOZ_TIMEOUT_ESCRITA` 30 → **60 s** |
| 9 | 🧭 TL (MÉDIO) | `visto["texto"]` só virava `True` no corte da 1ª frase: quem escreve devagar e sem pontuação levava "demorou demais para responder" com texto já na tela | marca `escreveu` no primeiro pedaço de texto |
| 10 | 🛡️ SEC (MÉDIA) | O log imprimia 300 chars do stderr do `hermes`, que num traceback carrega trecho do prompt — **conteúdo de conversa no journal** | só o código de saída e a primeira linha (160 chars) |
| 11 | 🧭 TL (MÉDIO) | `echoCancellation` do iOS **não** cancela áudio tocado por Web Audio: no viva-voz ele se interromperia sozinho | carência de 700 ms depois do início **real** de cada frase (o toque na tela nunca tem carência) |
| 12 | 🧭 TL (MÉDIO) | Separador de tabela e marcador de lista viravam fala | `-{2,}` removido e `re.M` no marcador |
| 13 | 🛡️ SEC (BAIXA) | A sonda de desconexão dava `break` sem avisar quando sobrava byte, deixando o cancelamento só com o ping de 5 s | sai da sonda sem desligar o cancelamento |
| 14 | 🛡️ SEC (BAIXA) | `_travas` nunca era limpo e o id da conversa é escolhido pelo cliente: um `Lock` por id, para sempre | `solta_trava()` apaga a chave quando ninguém a usa |
| 15 | 🛡️ SEC (BAIXA) | A pergunta transcrita ia para `/tmp`, que o host inteiro lê, e sobreviveria a um SIGKILL | vai para `…/awl-voz-omega/perguntas`, 0700 |
| 16 | 🛡️ SEC (BAIXA) | Fechar a tela deixava a conversa escrita no DOM (telefone destravado na mão de outro) | `fecha()` limpa a tela; o contexto no servidor continua |
| 17 | 🧭 TL (BAIXO) | Corpo de requisição arrastado prenderia a thread | `Handler.timeout = 60` |
| — | achado no próprio teste | Interromper falando às vezes voltava **429 "ainda estou respondendo"**: o servidor leva ~1 s para soltar a trava, e a fala do dono ia para o lixo | uma repescagem automática 1,2 s depois |

**Fora do escopo desta rodada, anotado para a v3** (nenhum é bloqueio): Screen Wake Lock enquanto o
contínuo estiver ligado; testar a PWA **instalada** no iPhone (permissão de microfone por sessão é
diferente da aba); enchimento de ~2 KB no evento `inicio` se o Safari atrasar a liberação do stream;
e áudio comprimido no lugar de WAV em base64, que hoje é o que mais pesa no 4G.

## 10. Provas (medidas, não prometidas)

| O que | Resultado |
|---|---|
| Turno completo pelo socket, áudio sintético do Piper | `HTTP 200`, 12,7 s, transcrição + resposta + WAV de 12,1 s |
| Memória entre falas | 2ª fala *"repita só o número"* → **"8384 MiB"**, 6,5 s, sem ferramenta |
| Turno completo **pelo nginx** → socket → host | `HTTP 200`, 21,0 s |
| `/vozes`, `/turno`, `/texto` **sem sessão**, em produção | **401** com `content-type: application/json` |
| Terminal (`/`) sem sessão | **302 → /entrar** (inalterado) |
| O bypass do SEC, depois do conserto | `HTTP=000` (não há porta) |
| **v2** · 1º som: v1 contra v2, mesma pergunta, pelo socket | **20,8 s → 10,6 s** (total 20,8 s → 16,4 s) |
| **v2** · turno em streaming pelo **nginx → socket** (imagem real, container de teste) | 1º byte **0,001 s**, 1º som **10,3 s**, total 14,3 s |
| **v2** · cancelar no meio libera a vaga | 3 cancelamentos seguidos e o 4º turno ainda responde 200; log marca `CANCELADO` ~1,4 s depois de fechar |
| **v2** · cancelar no meio mata o filho | cgroup do serviço volta a `Tasks=1`; nenhum `hermes chat … Voz OmegaShell` sobrevivendo |
| **v2** · VAD manda o turno sozinho (Chromium headless, microfone falso) | fala detectada em **0,76 s**, turno enviado em **3,94 s** (2,9 s de fala + 1 s de silêncio), resposta real do servidor |
| **v2** · interrupção por **voz**, sem nenhum clique | `falando` (13,2 s) → `gravando` (15,8 s) → novo turno → *"Ok, parei."* |
| **v2** · interrupção por **toque** na conversa | `falando` → `ouvindo` |
| **v2** · 390 px e 1440 px, tela de voz com conversa | `scrollWidth = innerWidth`, **0 elementos cortados** nos dois |
| **v2** · alvos de toque | falar 76 px, modo 44 px, voz 46 px, ▶ 46 px, ✕ 46 px, ↺ 44 px (HIG) |
| **v2** · `node --check voz.js` e `nginx -t` na imagem nova | ok |
| **v2** · teto do turno vale com agente tagarela (achado 2 do Conselho) | `hermes` falso escrevendo a cada 0,5 s: 12,1 s sem corte **antes**, 3,1 s com teto de 3 s **depois** |
| **v2** · cliente que não lê não prende a vaga (achado 3/8) | dois clientes mudos: 429 aos 10/20/30 s, vaga de volta aos **46,7 s** |
| **v2** · corte por frase com bloco de código, tabela, lista e versão | teste de unidade: bloco vira "um bloco de código", separador e marcador somem, `1.5 GB`/`5.2.1` não cortam |
| **v2** · barge-in por **voz** depois da carência de 700 ms | `falando` 13,6 s → `gravando` 15,8 s → *"Parei."* |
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
5. **v2:** cópia fiel dos três arquivos da v1 em
   `/home/awlsrv/.local/share/awl-voz-omega/v1-backup/{servidor.py.v1,voz.js.v1,nginx.conf.v1}`.
   Voltar o backend sem mexer na PWA: copiar o `servidor.py.v1` por cima e
   `systemctl --user restart awl-voz-omega` — as rotas `/turno-stream` somem e o `voz.js` da v2 passa a
   receber 404; por isso, se voltar o backend, volte também a imagem.
6. **v2:** tag da imagem antes do deploy —
   `astralwavelabel-astralwave_omegashell:rollback-voz-v2-20261228`.
