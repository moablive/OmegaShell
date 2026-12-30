#!/usr/bin/env python3
"""
awl-voz-omega — backend da "Sessão por voz" do OmegaShell (28/12/2026, pedido do dono:
"um botão de mais que inicia uma sessão por áudio, para eu bater papo com ele pelo
microfone do telefone").

Roda NO HOST, como `awlsrv`, porque o cérebro é o próprio `hermes` do dono — mesmo
binário, mesmo perfil, mesmas skills e mesmo Conselho que o Telegram usa. Um gateway
`api_server` dedicado daria menos poder e mais superfície; ver
docs/estudos/sessao-por-voz.md do OmegaShell.

  navegador → nginx do astralwave_omegashell (auth_request do LoginHUB/2FA)
            → socket unix 0600, montado :ro só naquele container
            → este arquivo
            → whisper (ASR) → hermes chat -c (cérebro) → piper/F5-TTS (voz)

NÃO escuta em porta nenhuma — nem em loopback. Porta de loopback é alcançável pelo host
inteiro, e aí o X-Voz-Sub seria forjável por qualquer processo local (achado do SEC).
Nenhuma chave própria — o passe é o cookie do hub, já conferido pelo nginx. A conta do
hub chega em X-Voz-Sub, posto pelo nginx a partir do auth_request (o cliente não
consegue forjar: o proxy_set_header sobrescreve).

Rotas (todas sob /_cs/voz/ no nginx):
  GET  /vozes         lista as vozes pt-BR disponíveis agora (Piper + clonada + VoiceStudio)
  POST /amostra       {voz} → WAV de amostra
  POST /turno         corpo = áudio cru; X-Voz-Voz, X-Voz-Conversa → {dito, resposta, audio}
  POST /turno-stream  idem, mas a resposta volta em NDJSON frase a frase (v2)
  POST /texto         {texto, voz, conversa} → mesmo turno, sem microfone
  POST /texto-stream  idem /texto, em NDJSON frase a frase (v2)

v2 (28/12/2026) — resposta em STREAMING POR FRASE. O que doía na v1 não era o ASR nem o
TTS: era esperar o Hermes terminar de escrever para só então ouvir alguma coisa. Agora os
eventos `text` do `--format stream-json` são lidos conforme chegam, cortados por frase,
sintetizados frase a frase e empurrados ao navegador em NDJSON (um JSON por linha).
Transporte: HTTP chunked, não WebSocket — ver docs/estudos/sessao-por-voz.md §5.
"""
from __future__ import annotations

import base64
import json
import os
import queue
import re
import select
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# 🔴 Socket unix DIRETO, sem porta TCP (achado do SEC, 28/12/2026). A primeira versão escutava
# em 127.0.0.1:7694 e confiava no header X-Voz-Sub posto pelo nginx — mas quem alcança uma
# porta de loopback é o host INTEIRO, não só o socat: `curl -H 'X-Voz-Sub: 1' 127.0.0.1:7694`
# rodava `hermes chat` com perfil default, ~210 skills e shell, sem cookie e sem 2FA. O
# LoginHUB virava enfeite. Sem porta, o único caminho é o arquivo 0600 que só o
# astralwave_omegashell monta.
SOCKET = os.environ.get("VOZ_SOCKET", "/home/awlsrv/.local/run/awl-voz-omega/voz.sock")
# A pergunta transcrita vai para arquivo (--query-file). Em /tmp ela sobreviveria a um
# SIGKILL no meio do turno, num diretório que o host inteiro lê (achado do 🛡️ SEC); aqui
# fica ao lado do socket, num diretório 0700 só do serviço.
DIR_RASCUNHO = os.path.join(os.path.dirname(SOCKET), "perguntas")
HERMES = os.environ.get("VOZ_HERMES", "/home/awlsrv/.local/bin/hermes")
DIR_TRABALHO = os.environ.get("VOZ_DIR", "/home/awlsrv")
PIPER = os.environ.get("VOZ_PIPER_URL", "http://127.0.0.1:9020")
CLONADA = os.environ.get("VOZ_CLONADA_URL", "http://127.0.0.1:9021")
VSTUDIO = os.environ.get("VOZ_VOICESTUDIO_URL", "http://127.0.0.1:3900")
VSTUDIO_CHAVE = os.environ.get("OMNIVOICE_API_KEY", "")

# Tetos duros. Sem eles, um dedo preso no botão vira fila de processos `hermes`.
MAX_AUDIO = 8 * 1024 * 1024          # 8 MB
MAX_TEXTO = 4000                     # caracteres que vão ao TTS
TIMEOUT_ASR = 120
# 90 s, não 180 (achado do 🧭 Tech Lead): a Cloudflare corta a conexão em ~100 s com 524, e aí
# o celular veria um erro de CDN enquanto o `hermes` seguiria rodando segurando a vaga. Melhor
# cortar antes e devolver 504 nosso, com mensagem em português.
TIMEOUT_HERMES = int(os.environ.get("VOZ_TIMEOUT_HERMES", "90"))
TIMEOUT_TTS = 90

# --- v2, streaming por frase -------------------------------------------------
# No caminho em streaming o limite de ~100 s da Cloudflare deixa de valer do jeito antigo:
# ela corta quando o ORIGEM demora a mandar o primeiro byte, e aqui o primeiro byte sai
# antes do ASR. Depois disso, o `ping` a cada 5 s segura a conexão. Então o teto do turno
# pode ser maior que 90 s — mas continua existindo, e continua havendo um teto curto para
# o PRIMEIRO texto (se o Hermes não escreveu nada em 90 s, algo está errado).
TIMEOUT_PRIMEIRO = int(os.environ.get("VOZ_TIMEOUT_PRIMEIRO", "90"))
TIMEOUT_TURNO = int(os.environ.get("VOZ_TIMEOUT_TURNO", "240"))
# Mesmo intervalo serve a duas coisas: keepalive para a CDN e sonda de desconexão (escrever
# num socket fechado estoura, e é assim que o cancelamento do navegador vira kill do filho).
PING_S = 5
# Prazo para o cliente ACEITAR um pedaço da resposta. Um evento de fala tem ~0,5 MB; 30 s
# é folgado até em 4G ruim, e é o que impede o cliente que não lê de prender a vaga.
TIMEOUT_ESCRITA = int(os.environ.get("VOZ_TIMEOUT_ESCRITA", "60"))
# Frase curta demais vira "ãh?" falado; frase longa demais atrasa a primeira fala. A
# primeira pode ser mais curta porque é ela que define o tempo até o som sair.
MIN_PRIMEIRA = 12
MIN_FRASE = 28
MAX_FRASE = 240

AMOSTRA = "Pronto. Sou o Hermes do servidor; é esta a minha voz."

# Um turno por vez por conversa: dois `hermes chat -c` na mesma sessão brigam pelo
# histórico, e dois ao mesmo tempo na GPU não melhoram nada.
_travas: dict[str, threading.Lock] = {}
_travas_mutex = threading.Lock()
# E um teto GLOBAL (achado do SEC): a trava por conversa não segura nada sozinha, porque o id
# da conversa é escolhido pelo cliente — trocar o id a cada POST daria N processos `hermes` e
# N jobs na 3060 ao mesmo tempo.
_vagas = threading.Semaphore(int(os.environ.get("VOZ_TURNOS_SIMULTANEOS", "2")))


def trava(chave: str) -> threading.Lock:
    with _travas_mutex:
        return _travas.setdefault(chave, threading.Lock())


def solta_trava(chave: str) -> None:
    """Devolve a trava e APAGA a chave se ninguém mais a estiver usando.

    O id da conversa é escolhido pelo cliente ([a-z0-9]{1,16}): sem esta limpeza, cada id
    novo deixava um Lock no dicionário para sempre — vazamento lento (achado do 🛡️ SEC).
    """
    with _travas_mutex:
        tr = _travas.get(chave)
        if tr is None:
            return
        try:
            tr.release()
        except RuntimeError:
            pass
        if not tr.locked():
            _travas.pop(chave, None)


def log(msg: str) -> None:
    print(f"[awl-voz-omega] {msg}", flush=True)


# ---------------------------------------------------------------- ASR (whisper)

_whisper_cache: list[str] = []


def whisper_url() -> str:
    """Descobre o alvo em tempo de execução, como o stt-whisper.sh do Hermes.

    A stack publica a porta 9011 no IP da TAILSCALE, não em 127.0.0.1 (lição de
    21/10/2026: curl em loopback recusa conexão em 8 ms e a voz quebra calada).
    O resultado fica em cache: rodar `tailscale ip -4` a cada turno é 5 s de timeout
    no caminho crítico se a tailnet estiver lenta.
    """
    if os.environ.get("AWL_WHISPER_URL"):
        return os.environ["AWL_WHISPER_URL"]
    if _whisper_cache:
        return _whisper_cache[0]
    try:
        ip = subprocess.run(["tailscale", "ip", "-4"], capture_output=True, text=True,
                            timeout=5).stdout.strip().splitlines()
        if ip:
            _whisper_cache.append(f"http://{ip[0]}:9011/asr")
            return _whisper_cache[0]
    except Exception:
        pass
    return "http://127.0.0.1:9011/asr"


def transcreve(audio: bytes, nome: str) -> str:
    limite = b"----awlvoz" + uuid.uuid4().hex.encode()
    corpo = (b"--" + limite + b"\r\n"
             b'Content-Disposition: form-data; name="audio_file"; filename="' + nome.encode() + b'"\r\n'
             b"Content-Type: application/octet-stream\r\n\r\n" + audio +
             b"\r\n--" + limite + b"--\r\n")
    req = urllib.request.Request(
        whisper_url() + "?task=transcribe&language=pt&output=txt", data=corpo,
        headers={"Content-Type": b"multipart/form-data; boundary=" + limite})
    with urllib.request.urlopen(req, timeout=TIMEOUT_ASR) as r:
        return r.read().decode("utf-8", "replace").strip()


# O whisper NÃO devolve string vazia em silêncio: ele alucina a legenda com que foi
# treinado ("Legendas pela comunidade Amara.org", "Obrigado.", "Tchau!"). Na v1 isso era
# raro porque o dono segurava o botão; no modo mãos-livres um ruído de 0,9 s vira turno
# fantasma — o agente responde ao nada, fala sozinho e o VAD ouve a própria resposta.
# Filtro aplicado nos DOIS caminhos (/turno e /turno-stream).
#
# ⚠️ O que NÃO entra nesta lista: "sim", "não", "pode", "para". São respostas legítimas a
# uma pergunta do agente, e engoli-las seria pior que um turno fantasma.
ALUCINACOES = re.compile(
    r"^(?:"
    r"legendas?\s+(?:pela|por)\s+comunidade.*|legendado\s+pela\s+comunidade.*|"
    r"subtitles?\s+by\s+the\s+amara.*|amara\s*org.*|"
    r"obrigad[oa](?:\s+(?:por\s+assistir|pela\s+atenção|a\s+todos|mesmo))?|"
    r"muito\s+obrigad[oa]|valeu|tchau|até\s+(?:a\s+próxima|o\s+próximo).*|"
    r"inscreva-?se.*|deixe\s+seu\s+like.*|compartilhe\s+o\s+vídeo.*|"
    r"ahn?|hum+|uhum|eh|oh|uh|"
    r"the|you|bye|thanks?(?:\s+you)?(?:\s+for\s+watching)?"
    r")$")


def e_ruido(dito: str) -> bool:
    """True quando a transcrição é silêncio disfarçado, não fala."""
    t = (dito or "").strip()
    if not t:
        return True
    limpo = re.sub(r"[\s.,!?…\-–—\"'“”]+", " ", t).strip().lower()
    if len(limpo) < 3:
        return True
    if ALUCINACOES.match(limpo):
        return True
    # repetição da mesma palavra ("obrigado obrigado obrigado") é o outro jeito que o
    # whisper tem de preencher silêncio
    palavras = limpo.split()
    if len(palavras) >= 3 and len(set(palavras)) == 1:
        return True
    return False


# ------------------------------------------------------- corte por frase (v2)

# Fim de frase = pontuação final seguida de espaço ou fim do pedaço, ou quebra de linha.
# O lookahead `(?=\s|$)` já protege número decimal ("1.5 GB" não corta) sem lista de
# abreviaturas; `:` e `;` só valem depois de caractere visível, para não cortar "::".
FIM_FRASE = re.compile(r"(?:[.!?…]+|\n+|(?<=\S)[:;])(?=\s|$)")


# Teto de segurança: bloco de código que nunca fecha não pode travar a fala para sempre.
MAX_BLOCO = 4000


def dentro_de_bloco(buf: str, pos: int) -> bool:
    r"""O ponto `pos` está dentro de um bloco de código ainda aberto?

    🔴 Sem isto o corte por frase retalhava YAML e comando: o `(?<=\S)[:;]` casa CADA
    dois-pontos, e `image: python:3.12-alpine` virava três frases faladas — o agente lia
    caminho de arquivo em voz alta, pedaço por pedaço (achado do 🧭 Tech Lead, medido com
    um docker-compose de 10 linhas).
    """
    return buf.count("```", 0, pos) % 2 == 1


def corta_frases(buf: str, ja_falou: bool) -> tuple[list[str], str]:
    """Tira do buffer as frases COMPLETAS; devolve (frases, resto)."""
    frases: list[str] = []
    while buf:
        minimo = MIN_FRASE if (ja_falou or frases) else MIN_PRIMEIRA
        achou = None
        for m in FIM_FRASE.finditer(buf):
            if m.end() >= minimo and not dentro_de_bloco(buf, m.start()):
                achou = m
                break
        # Bloco aberto e ainda curto: espera fechar, para sair inteiro numa frase só
        # (que o `limpa_fala` troca por "um bloco de código" na hora de falar).
        if achou is None and "```" in buf and buf.count("```") % 2 == 1 and len(buf) < MAX_BLOCO:
            break
        if achou is None:
            # Nada de pontuação e o parágrafo já está longo: corta no último espaço, senão
            # uma resposta sem ponto final (lista, tabela) nunca começaria a falar.
            if len(buf) >= MAX_FRASE:
                corte = buf.rfind(" ", 0, MAX_FRASE)
                corte = corte if corte > minimo else MAX_FRASE
                frases.append(buf[:corte].strip())
                buf = buf[corte:].lstrip()
                continue
            break
        frases.append(buf[:achou.end()].strip())
        buf = buf[achou.end():].lstrip()
    return [f for f in frases if f], buf


def limpa_fala(t: str) -> str:
    """Tira do texto o que é para OLHO, não para ouvido: marcação, crase, URL, bullet."""
    # Bloco de código inteiro: ninguém quer ouvir YAML sendo lido linha a linha.
    t = re.sub(r"```[\s\S]*?```", " um bloco de código ", t)
    t = re.sub(r"```[\s\S]*$", " um bloco de código ", t)        # bloco que não fechou
    t = re.sub(r"`{1,2}[^`]*`{1,2}", " ", t)
    # O link em markdown vem ANTES da URL nua: trocar a URL primeiro deixaria "[rótulo](um
    # endereço" na fala (erro pego no teste de unidade).
    t = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"https?://\S+", "um endereço", t)
    # `re.M`: o marcador de lista aparece em TODA linha, não só na primeira — sem isso
    # "1. o teto do ASR\n2. o gzip" virava "o teto do ASR. 2. o gzip" (achado do Tech Lead).
    t = re.sub(r"^\s*(?:[-*•–]|\d+[.)])\s+", "", t, flags=re.M)
    t = re.sub(r"-{2,}", " ", t)              # separador de tabela não é fala
    t = re.sub(r"[*_#>|~`]+", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    # Sobrou só pontuação/símbolo (linha de tabela, separador): não vira áudio.
    return "" if len(re.sub(r"[^0-9A-Za-zÀ-ÿ]", "", t)) < 2 else t


# ------------------------------------------------------------------- TTS

def vozes() -> list[dict]:
    """O que dá para escolher AGORA. Nada é prometido sem o serviço responder."""
    saida: list[dict] = []
    rotulo = {
        "pt_BR-cadu-medium": ("Cadu", "a mais grave (135 Hz) — padrão da casa"),
        "pt_BR-jeff-medium": ("Jeff", "mais clara (148 Hz)"),
        "pt_BR-edresson-low": ("Edresson", "leve e rápida (149 Hz)"),
        "pt_BR-faber-medium": ("Faber", "padrão antigo, mais arrastada"),
    }
    try:
        with urllib.request.urlopen(PIPER + "/voices", timeout=5) as r:
            for v in json.load(r).get("voices", []):
                nm, ds = rotulo.get(v, (v, "voz pt-BR do Piper"))
                saida.append({"id": v, "nome": nm, "motor": "Piper · CPU", "descr": ds})
    except Exception as e:
        log(f"piper /voices falhou: {e}")
    try:
        with urllib.request.urlopen(CLONADA + "/voices", timeout=5) as r:
            for v in json.load(r).get("voices", []):
                saida.append({"id": "clonada:" + v, "nome": "Moab (clonada)",
                              "motor": "F5-TTS · GPU", "descr": "a voz clonada do dono"})
    except Exception as e:
        log(f"voz clonada /voices falhou: {e}")
    # VoiceStudio: só perfis de verdade (os "openai_alias" são apelidos, não vozes) e
    # só em português. Hoje não há nenhum; no dia em que o dono clonar uma por lá, ela
    # aparece sozinha aqui, sem deploy.
    if VSTUDIO_CHAVE:
        try:
            req = urllib.request.Request(VSTUDIO + "/v1/audio/voices",
                                         headers={"Authorization": "Bearer " + VSTUDIO_CHAVE})
            with urllib.request.urlopen(req, timeout=8) as r:
                for v in json.load(r).get("voices", []):
                    if v.get("type") == "openai_alias":
                        continue
                    if not re.search(r"portug|pt[-_ ]?br", str(v.get("language", "")), re.I):
                        continue
                    saida.append({"id": "vs:" + v["voice_id"], "nome": v.get("name") or v["voice_id"],
                                  "motor": "VoiceStudio · GPU", "descr": "voz sua, do VoiceStudio"})
        except Exception as e:
            log(f"voicestudio /voices falhou: {e}")
    return saida


def fala(texto: str, voz: str) -> bytes:
    texto = texto.strip()[:MAX_TEXTO]
    if not texto:
        return b""
    if voz.startswith("vs:"):
        if not VSTUDIO_CHAVE:
            raise RuntimeError("VoiceStudio sem chave configurada")
        pedido = json.dumps({"model": "tts-1", "voice": voz[3:], "input": texto,
                             "response_format": "wav"}).encode()
        req = urllib.request.Request(VSTUDIO + "/v1/audio/speech", data=pedido,
                                     headers={"Content-Type": "application/json",
                                              "Authorization": "Bearer " + VSTUDIO_CHAVE})
    elif voz.startswith("clonada:"):
        pedido = json.dumps({"text": texto, "voice": voz[8:]}).encode()
        req = urllib.request.Request(CLONADA + "/tts", data=pedido,
                                     headers={"Content-Type": "application/json"})
    else:
        # length_scale/noise_w_scale: os mesmos do tts-piper.sh da casa (0.92 dá
        # agilidade sem engolir sílaba; abaixo de 0.85 atropela).
        pedido = json.dumps({"text": texto, "voice": voz, "length_scale": 0.92,
                             "noise_w_scale": 0.85}).encode()
        req = urllib.request.Request(PIPER + "/tts", data=pedido,
                                     headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_TTS) as r:
        return r.read()


# ------------------------------------------------------------------- cérebro

def pensa(pergunta: str, sessao: str) -> str:
    """Um turno do Hermes, com o histórico da conversa.

    A pergunta vai por ARQUIVO (--query-file), nunca na linha de comando: aspas,
    `$(...)` e crase chegariam ao shell. A saída vem em stream-json porque o texto
    normal traz moldura, aviso de modelo e rodapé de sessão — lixo na tela.
    """
    os.makedirs(DIR_RASCUNHO, mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".txt", encoding="utf-8",
                                     dir=DIR_RASCUNHO, delete=False) as f:
        f.write(pergunta)
        caminho = f.name
    try:
        p = subprocess.run(
            [HERMES, "chat", "--in", DIR_TRABALHO, "-c", sessao, "--create-if-missing",
             "-Q", "--format", "stream-json", "--query-file", caminho],
            capture_output=True, text=True, timeout=TIMEOUT_HERMES,
            # Ambiente MONTADO À MÃO (achado do SEC): repassar os.environ entregaria a
            # OMNIVOICE_API_KEY (que a unit carrega do .env) a um agente com shell, que lê
            # env e imprime o que pedirem. A chave fica só neste processo.
            env={"HOME": "/home/awlsrv", "USER": "awlsrv", "LOGNAME": "awlsrv",
                 "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
                 "LANG": os.environ.get("LANG", "pt_BR.UTF-8"),
                 "TZ": os.environ.get("TZ", "America/Sao_Paulo"),
                 "TERM": "dumb"})
    finally:
        try:
            os.unlink(caminho)
        except OSError:
            pass
    pedacos: list[str] = []
    resultado = ""
    for linha in p.stdout.splitlines():
        linha = linha.strip()
        if not linha.startswith("{"):
            continue          # ex.: "Warning: Unknown toolsets: a2a"
        try:
            d = json.loads(linha)
        except ValueError:
            continue
        if d.get("type") == "result":
            resultado = d.get("text") or d.get("result") or ""
        elif d.get("type") == "text" and isinstance(d.get("text"), str):
            pedacos.append(d["text"])
    texto = (resultado or "".join(pedacos)).strip()
    if not texto:
        primeira = (p.stderr.strip().splitlines() or ["(sem stderr)"])[0][:160]
        log(f"hermes sem resposta (exit {p.returncode}): {primeira}")
        raise RuntimeError("o Hermes não respondeu nada")
    return texto


# ------------------------------------------------- cérebro em streaming (v2)

def argv_hermes(sessao: str, caminho: str) -> list[str]:
    """Os mesmos argumentos do caminho síncrono — argv em LISTA, pergunta por arquivo."""
    return [HERMES, "chat", "--in", DIR_TRABALHO, "-c", sessao, "--create-if-missing",
            "-Q", "--format", "stream-json", "--query-file", caminho]


def _env_filho() -> dict:
    """Ambiente MONTADO À MÃO (achado do SEC): repassar os.environ entregaria a
    OMNIVOICE_API_KEY a um agente com shell."""
    return {"HOME": "/home/awlsrv", "USER": "awlsrv", "LOGNAME": "awlsrv",
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
            "LANG": os.environ.get("LANG", "pt_BR.UTF-8"),
            "TZ": os.environ.get("TZ", "America/Sao_Paulo"),
            "TERM": "dumb"}


def mata(proc: subprocess.Popen) -> None:
    """Mata o `hermes` E a prole dele.

    `proc.kill()` sozinho não basta: o Hermes abre subprocessos (ferramentas, shell) e
    matar só o pai deixaria neto rodando na GPU depois do cancelamento. Por isso o filho
    nasce em sessão própria (`start_new_session=True`) e aqui vai um sinal ao GRUPO.
    """
    if proc.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        pass
    try:
        proc.wait(timeout=3)
        return
    except subprocess.TimeoutExpired:
        pass
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    try:
        proc.wait(timeout=3)
    except subprocess.TimeoutExpired:
        log("o hermes não morreu nem com SIGKILL")


def corrente(pergunta: str, sessao: str, voz: str, parar: threading.Event,
             nascido_em: float = 0.0):
    """Gera os eventos de um turno conforme o Hermes escreve.

    Três atores: o LEITOR consome o `stream-json` e corta frases; o FALADOR sintetiza
    cada frase (uma por vez, para chegarem na ordem); este gerador escreve na conexão.
    Separados porque o TTS de uma frase (~0,4 s) não pode segurar a leitura da próxima.

    Quem consome fecha o gerador (ou o `parar` é acionado) e o `finally` mata o filho —
    é isso que faz o cancelamento do navegador liberar a vaga do semáforo de verdade.
    """
    os.makedirs(DIR_RASCUNHO, mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".txt", encoding="utf-8",
                                     dir=DIR_RASCUNHO, delete=False) as f:
        f.write(pergunta)
        caminho = f.name
    argv = argv_hermes(sessao, caminho)
    erros = tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace")
    proc = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=erros, text=True,
                            bufsize=1, env=_env_filho(), start_new_session=True)

    saida: queue.Queue = queue.Queue()
    frases: queue.Queue = queue.Queue()
    visto = {"texto": False, "escreveu": False, "resultado": "", "n": 0}

    def leitor():
        buf = ""
        try:
            for linha in proc.stdout:                      # type: ignore[union-attr]
                if parar.is_set():
                    break
                linha = linha.strip()
                if not linha.startswith("{"):
                    continue                               # "Warning: Unknown toolsets: a2a"
                try:
                    d = json.loads(linha)
                except ValueError:
                    continue
                if d.get("type") == "result":
                    visto["resultado"] = d.get("text") or d.get("result") or ""
                elif d.get("type") == "text" and isinstance(d.get("text"), str):
                    buf += d["text"]
                    # "Já escreveu alguma coisa" é o que vale para o teto do PRIMEIRO texto:
                    # marcar só no corte da 1ª frase derrubava com "demorou demais para
                    # responder" quem escreve devagar e sem pontuação (achado do Tech Lead).
                    visto["escreveu"] = True
                    prontas, buf = corta_frases(buf, visto["texto"])
                    for fr in prontas:
                        visto["texto"] = True
                        visto["n"] += 1
                        saida.put({"t": "texto", "i": visto["n"], "texto": fr})
                        frases.put((visto["n"], fr))
        except Exception as e:                             # noqa: BLE001
            log(f"leitor do hermes parou: {type(e).__name__}: {e}")
        finally:
            resto = buf.strip()
            if resto and not parar.is_set():
                visto["texto"] = True
                visto["n"] += 1
                saida.put({"t": "texto", "i": visto["n"], "texto": resto})
                frases.put((visto["n"], resto))
            frases.put(None)
            saida.put("FIM_TEXTO")

    def falador():
        while True:
            item = frases.get()
            if item is None or parar.is_set():
                break
            n, fr = item
            limpo = limpa_fala(fr)
            if not limpo:
                continue                                   # tabela/separador: texto sim, voz não
            try:
                wav = fala(limpo, voz)
            except Exception as e:                         # noqa: BLE001 — sem voz o texto já está na tela
                log(f"TTS da frase {n} falhou: {type(e).__name__}: {e}")
                continue
            if parar.is_set() or not wav:
                break
            saida.put({"t": "fala", "i": n,
                       "audio": "data:audio/wav;base64," + base64.b64encode(wav).decode()})
        saida.put("FIM_FALA")

    t0 = time.monotonic()
    # O teto do turno conta do início do PEDIDO, não do fim do ASR: senão os tetos somam
    # (120 s de ASR + 240 s de turno = 6 min com a vaga presa, e só há 2 vagas — achado do
    # 🛡️ SEC e do 🧭 Tech Lead na mesma rodada).
    limite = (nascido_em or t0) + TIMEOUT_TURNO
    th = [threading.Thread(target=leitor, daemon=True),
          threading.Thread(target=falador, daemon=True)]
    for t in th:
        t.start()
    try:
        fim_texto = fim_fala = False
        while not (fim_texto and fim_fala):
            # 🔴 O teto é conferido em TODA volta, não só quando a fila esvazia (achado do
            # 🧭 Tech Lead, provado com um `hermes` falso que escreve a cada 0,5 s: com os
            # tetos dentro do `except queue.Empty`, um turno de 12 s passava batido com
            # TIMEOUT_TURNO=3 s — ou seja, agente tagarela segurava a vaga para sempre).
            decorrido = time.monotonic() - t0
            if not visto["escreveu"] and decorrido > TIMEOUT_PRIMEIRO:
                yield {"t": "erro", "erro": "o Hermes demorou demais para responder"}
                return
            if time.monotonic() > limite:
                yield {"t": "erro", "erro": "a resposta passou do tempo máximo"}
                return
            try:
                ev = saida.get(timeout=PING_S)
            except queue.Empty:
                # Keepalive para a Cloudflare E sonda de desconexão: se o navegador
                # cancelou, este write estoura e o `finally` mata o filho.
                yield {"t": "ping"}
                continue
            if ev == "FIM_TEXTO":
                fim_texto = True
                continue
            if ev == "FIM_FALA":
                fim_fala = True
                continue
            if parar.is_set():
                return
            yield ev
        if not visto["texto"]:
            # Só o código de saída e a PRIMEIRA linha do stderr: o rodapé de um traceback
            # do Hermes carrega trecho do prompt, e prompt é conteúdo de conversa — que
            # esta função promete não registrar (achado do 🛡️ SEC).
            erros.seek(0)
            primeira = (erros.read().strip().splitlines() or ["(sem stderr)"])[0][:160]
            log(f"hermes sem resposta (exit {proc.poll()}): {primeira}")
            yield {"t": "erro", "erro": "o Hermes não respondeu nada"}
            return
        yield {"t": "fim", "texto": (visto["resultado"] or "").strip(),
               "ms": int((time.monotonic() - t0) * 1000)}
    finally:
        parar.set()
        frases.put(None)
        mata(proc)
        try:
            proc.stdout and proc.stdout.close()
        except Exception:                                  # noqa: BLE001
            pass
        erros.close()
        try:
            os.unlink(caminho)
        except OSError:
            pass


# ------------------------------------------------------------------- HTTP

CONVERSA_OK = re.compile(r"^[a-z0-9]{1,16}$")
VOZ_OK = re.compile(r"^(pt_BR-[a-z]+-[a-z]+|clonada:[a-z0-9_-]{1,40}|vs:[A-Za-z0-9_-]{1,40})$")


class Handler(BaseHTTPRequestHandler):
    server_version = "awl-voz-omega"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    # Corpo que chega arrastado não pode prender a thread para sempre (achado do 🛡️ SEC):
    # hoje o nginx já tem `client_body_timeout`, mas o serviço não pode depender disso.
    timeout = 60
    _fluxo = False            # True depois que a resposta NDJSON já começou a sair

    def log_message(self, fmt, *args):      # o log útil é o nosso, com conta e duração
        pass

    def _json(self, status: int, corpo: dict):
        b = json.dumps(corpo, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def _audio(self, dados: bytes):
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(dados)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(dados)

    # ---------------------------------------------------- NDJSON em streaming (v2)

    def _abre_fluxo(self):
        """Abre a resposta em chunked ANTES do ASR.

        Por que HTTP chunked e não WebSocket nem SSE: o WebSocket exigiria falar o
        protocolo de quadros na mão (isto é `http.server` da biblioteca padrão) e um
        `location` novo com Upgrade; o SSE acrescenta um formato de texto só para
        reempacotar JSON. NDJSON sobre POST reaproveita, sem uma linha nova de
        perímetro, o mesmo `location /_cs/voz/` com `auth_request` que já existe.
        Atrás da Cloudflare funciona porque `application/x-ndjson` não está na lista
        de tipos que ela comprime (compressão é o que costuma bufferizar) e porque o
        primeiro byte sai em milissegundos — o corte de ~100 s dela é do PRIMEIRO byte.
        """
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        # nginx e qualquer proxy intermediário: não segure para bufferizar.
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Transfer-Encoding", "chunked")
        self.send_header("Connection", "close")
        self.end_headers()
        self._fluxo = True
        self.close_connection = True
        # Cliente que ABRE a conexão e não LÊ faria o `wfile.write` bloquear para sempre
        # quando o buffer do socket enchesse — e aí nenhum teto de tempo adianta, porque o
        # turno nunca chega na volta do laço: duas conexões dessas prendem as 2 vagas do
        # semáforo. Com prazo de escrita, isso vira exceção, mata o filho e devolve a vaga.
        try:
            self.connection.settimeout(TIMEOUT_ESCRITA)
        except OSError:
            pass

    def _ev(self, d: dict):
        b = (json.dumps(d, ensure_ascii=False) + "\n").encode()
        self.wfile.write(b"%x\r\n" % len(b) + b + b"\r\n")
        self.wfile.flush()

    def _fecha_fluxo(self):
        try:
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except OSError:
            pass

    def _conta(self) -> str:
        """A conta do hub, posta pelo nginx (auth_request). Só dígitos."""
        s = self.headers.get("X-Voz-Sub", "")
        return s if re.fullmatch(r"[0-9]{1,12}", s or "") else ""

    def _ip(self) -> str:
        """IP real de quem falou, repassado pelo nginx. Trilha: turno de voz roda comando
        no servidor, e sem isto nenhum log teria de onde veio (achado do SEC)."""
        s = self.headers.get("X-Voz-Ip", "")
        return s if re.fullmatch(r"[0-9a-fA-F:.]{3,45}", s or "") else "-"

    def _corpo(self, teto: int) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > teto:
            raise ValueError(f"corpo de {n} bytes fora do limite de {teto}")
        return self.rfile.read(n)

    def do_GET(self):
        rota = self.path.split("?")[0].rstrip("/")
        if rota in ("/vozes", ""):
            return self._json(200, {"vozes": vozes()})
        if rota == "/saude":
            return self._json(200, {"ok": True})
        self._json(404, {"erro": "rota desconhecida"})

    def do_POST(self):
        rota = self.path.split("?")[0].rstrip("/")
        conta = self._conta()
        if not conta:
            # O nginx só põe o X-Voz-Sub depois do auth_request. Quem chega sem ele não
            # passou pelo LoginHUB — falha FECHADO. (A tranca de verdade é o socket 0600
            # montado só no container do OmegaShell; este header é a segunda.)
            return self._json(401, {"erro": "sem sessão"})
        try:
            if rota == "/amostra":
                return self._amostra()
            if rota == "/turno":
                return self._turno(conta)
            if rota == "/texto":
                return self._texto(conta)
            if rota == "/turno-stream":
                return self._turno_stream(conta)
            if rota == "/texto-stream":
                return self._texto_stream(conta)
        except ValueError as e:
            return self._erro_tardio(413, str(e))
        except urllib.error.URLError as e:
            log(f"serviço de voz fora: {e}")
            return self._erro_tardio(502, "um serviço de voz do servidor não respondeu")
        except subprocess.TimeoutExpired:
            return self._erro_tardio(504, "o Hermes demorou demais; tente de novo")
        except (BrokenPipeError, ConnectionResetError):
            # Cancelamento limpo: o navegador fechou (barge-in, tela fechada). O filho já
            # foi morto no `finally` do gerador; aqui não há mais a quem responder.
            log("conexão fechada pelo cliente")
            return
        except Exception as e:                       # noqa: BLE001 — o cliente precisa de algo na tela
            log(f"erro no turno: {type(e).__name__}: {e}")
            return self._erro_tardio(500, "não deu para completar o turno")
        self._json(404, {"erro": "rota desconhecida"})

    def _erro_tardio(self, status: int, msg: str):
        """Erro depois que a resposta pode já ter começado.

        Com o NDJSON aberto não dá para mandar status novo: o cabeçalho 200 já saiu, e
        um `send_response` aqui escreveria HTTP cru no meio do corpo. Vira evento.
        """
        if self._fluxo:
            try:
                self._ev({"t": "erro", "erro": msg})
                self._fecha_fluxo()
            except OSError:
                pass
            return
        self._json(status, {"erro": msg})

    def _amostra(self):
        corpo = json.loads(self._corpo(2048).decode("utf-8", "replace"))
        voz = str(corpo.get("voz", ""))
        if not VOZ_OK.match(voz):
            return self._json(400, {"erro": "voz inválida"})
        self._audio(fala(AMOSTRA, voz))

    def _turno(self, conta: str):
        voz = self.headers.get("X-Voz-Voz", "pt_BR-cadu-medium")
        if not VOZ_OK.match(voz):
            return self._json(400, {"erro": "voz inválida"})
        conversa = self.headers.get("X-Voz-Conversa", "")
        if not CONVERSA_OK.match(conversa):
            return self._json(400, {"erro": "conversa inválida"})
        tipo = (self.headers.get("Content-Type") or "").split(";")[0].lower()
        ext = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav",
               "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/mpeg": "mp3",
               "video/mp4": "m4a", "audio/aac": "m4a"}.get(tipo)
        if not ext:
            return self._json(415, {"erro": f"formato de áudio não aceito: {tipo}"})
        audio = self._corpo(MAX_AUDIO)

        chave = f"{conta}-{conversa}"
        if not _vagas.acquire(blocking=False):
            return self._json(429, {"erro": "o servidor já está respondendo; espere um instante"})
        if not trava(chave).acquire(blocking=False):
            _vagas.release()
            return self._json(429, {"erro": "ainda estou respondendo a fala anterior"})
        t0 = time.monotonic()
        try:
            dito = transcreve(audio, f"fala.{ext}")
            if e_ruido(dito):
                return self._json(200, {"dito": "", "resposta": "", "audio": None,
                                        "aviso": "não entendi o áudio; fale mais perto"})
            self._responde(conta, conversa, voz, dito, t0, time.monotonic(), len(audio))
        finally:
            solta_trava(chave)
            _vagas.release()

    def _texto(self, conta: str):
        """Resposta dada por TOQUE na tela (✅/✖ de uma ação de risco, ou texto digitado).

        Existe para que confirmação de risco nunca dependa de transcrição de voz: o
        whisper erra, e um "sim" por engano em comando destrutivo é inaceitável.
        """
        corpo = json.loads(self._corpo(8192).decode("utf-8", "replace"))
        voz = str(corpo.get("voz", "pt_BR-cadu-medium"))
        conversa = str(corpo.get("conversa", ""))
        texto = str(corpo.get("texto", "")).strip()[:MAX_TEXTO]
        if not VOZ_OK.match(voz):
            return self._json(400, {"erro": "voz inválida"})
        if not CONVERSA_OK.match(conversa):
            return self._json(400, {"erro": "conversa inválida"})
        if not texto:
            return self._json(400, {"erro": "texto vazio"})
        chave = f"{conta}-{conversa}"
        if not _vagas.acquire(blocking=False):
            return self._json(429, {"erro": "o servidor já está respondendo; espere um instante"})
        if not trava(chave).acquire(blocking=False):
            _vagas.release()
            return self._json(429, {"erro": "ainda estou respondendo a fala anterior"})
        t0 = time.monotonic()
        try:
            self._responde(conta, conversa, voz, texto, t0, t0, 0)
        finally:
            solta_trava(chave)
            _vagas.release()

    def _responde(self, conta: str, conversa: str, voz: str, dito: str,
                  t0: float, t_asr: float, bytes_audio: int):
        """Do texto do usuário até a resposta falada. O caminho comum de /turno e /texto."""
        resposta = pensa(dito, f"Voz OmegaShell {conta} {conversa}")
        t_llm = time.monotonic()
        try:
            wav = fala(resposta, voz)
        except Exception as e:                       # noqa: BLE001 — sem voz, o texto ainda serve
            log(f"TTS falhou, devolvendo só texto: {e}")
            wav = b""
        # Nunca o que foi dito: o log vai para o stdout do serviço, e conteúdo de
        # conversa não é trilha de auditoria.
        log(f"turno conta_hub={conta} ip={self._ip()} conversa={conversa} voz={voz} audio={bytes_audio}B "
            f"asr={t_asr - t0:.1f}s hermes={t_llm - t_asr:.1f}s tts={time.monotonic() - t_llm:.1f}s "
            f"total={time.monotonic() - t0:.1f}s")
        self._json(200, {
            "dito": dito,
            "resposta": resposta,
            "audio": ("data:audio/wav;base64," + base64.b64encode(wav).decode()) if wav else None,
            "ms": int((time.monotonic() - t0) * 1000),
        })

    # ------------------------------------------------------ v2: turno em streaming

    def _valida(self, voz: str, conversa: str):
        """As mesmas regras do caminho v1. Devolve a mensagem de erro, ou ''."""
        if not VOZ_OK.match(voz or ""):
            return "voz inválida"
        if not CONVERSA_OK.match(conversa or ""):
            return "conversa inválida"
        return ""

    def _vigia_desconexao(self, parar: threading.Event):
        """Aciona o `parar` assim que o navegador some.

        O `ping` de 5 s já pegaria a desconexão (escrever em socket fechado estoura),
        mas 5 s de atraso fazem o barge-in parecer travado e, pior, deixam o `hermes`
        rodando na GPU depois que ninguém mais escuta. Com a sonda, o cancelamento sai
        em menos de 1 s. MSG_PEEK: olha sem consumir.
        """
        s = self.connection
        while not parar.is_set():
            try:
                pronto, _, _ = select.select([s], [], [], 1.0)
            except (OSError, ValueError):
                break
            if not pronto:
                continue
            try:
                if s.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT) == b"":
                    parar.set()
                    break
                # Byte sobrando depois do corpo: a sonda não serve mais, mas isso NÃO é
                # desconexão — sair daqui sem avisar deixava o cancelamento dependendo só
                # do ping de 5 s (achado do 🛡️ SEC). Então apenas para de olhar.
                return
            except BlockingIOError:
                continue
            except OSError:
                parar.set()
                break

    def _transcreve_com_ping(self, audio: bytes, ext: str) -> str:
        """ASR sem deixar a conexão muda.

        O whisper responde em ~0,8 s quente, mas **16,5 s frio** (medido) e tem teto de
        120 s. Entre o `inicio` e o `dito` havia, no pior caso, dois minutos sem um byte —
        e CDN corta conexão ociosa por volta de 100 s (achado do 🧭 Tech Lead). Então o ASR
        roda numa thread e cada 5 s sem resposta vira um `ping`.
        """
        saida: dict = {}

        def tarefa():
            try:
                saida["ok"] = transcreve(audio, f"fala.{ext}")
            except BaseException as e:                  # noqa: BLE001 — repassada abaixo
                saida["erro"] = e

        th = threading.Thread(target=tarefa, daemon=True)
        th.start()
        # 🔴 Prazo TOTAL, não por operação (achado do 🧭 Tech Lead): `TIMEOUT_ASR` é o
        # timeout de socket do urlopen, então um whisper que responde em gotas — ou que
        # trava com a conexão viva — deixaria este laço pingando para sempre, segurando a
        # vaga e a trava da conversa, sem que nenhum teto de `corrente()` chegue a existir.
        prazo = time.monotonic() + TIMEOUT_ASR + 10
        while True:
            th.join(PING_S)
            if not th.is_alive():
                break
            if time.monotonic() > prazo:
                raise TimeoutError("o reconhecimento de fala passou do tempo")
            self._ev({"t": "ping"})
        if "erro" in saida:
            raise saida["erro"]
        return saida.get("ok", "")

    def _fluxo_turno(self, conta: str, conversa: str, voz: str, dito: str,
                     t0: float, t_asr: float, bytes_audio: int):
        """Escreve os eventos do turno na conexão até acabar — ou até o cliente sumir."""
        parar = threading.Event()
        threading.Thread(target=self._vigia_desconexao, args=(parar,), daemon=True).start()
        gerador = corrente(dito, f"Voz OmegaShell {conta} {conversa}", voz, parar, t0)
        t_1a_fala = 0.0
        frases = falas = 0
        cancelado = False
        try:
            for ev in gerador:
                if ev["t"] == "fala":
                    falas += 1
                    if not t_1a_fala:
                        t_1a_fala = time.monotonic()
                elif ev["t"] == "texto":
                    frases += 1
                self._ev(ev)
                if parar.is_set():
                    cancelado = True
                    break
        except (BrokenPipeError, ConnectionResetError, OSError):
            cancelado = True
        finally:
            parar.set()
            gerador.close()          # dispara o finally do gerador: mata o `hermes`
        # Nunca o que foi dito: conteúdo de conversa não é trilha de auditoria.
        log(f"turno-stream conta_hub={conta} ip={self._ip()} conversa={conversa} voz={voz} "
            f"audio={bytes_audio}B asr={t_asr - t0:.1f}s "
            f"1a_fala={(t_1a_fala - t0) if t_1a_fala else -1:.1f}s "
            f"frases={frases} falas={falas} total={time.monotonic() - t0:.1f}s "
            f"{'CANCELADO' if cancelado else 'ok'}")
        if not cancelado:
            self._fecha_fluxo()

    def _turno_stream(self, conta: str):
        voz = self.headers.get("X-Voz-Voz", "pt_BR-cadu-medium")
        conversa = self.headers.get("X-Voz-Conversa", "")
        ruim = self._valida(voz, conversa)
        if ruim:
            return self._json(400, {"erro": ruim})
        tipo = (self.headers.get("Content-Type") or "").split(";")[0].lower()
        ext = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav",
               "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/mpeg": "mp3",
               "video/mp4": "m4a", "audio/aac": "m4a"}.get(tipo)
        if not ext:
            return self._json(415, {"erro": f"formato de áudio não aceito: {tipo}"})
        audio = self._corpo(MAX_AUDIO)

        chave = f"{conta}-{conversa}"
        if not _vagas.acquire(blocking=False):
            return self._json(429, {"erro": "o servidor já está respondendo; espere um instante"})
        if not trava(chave).acquire(blocking=False):
            _vagas.release()
            return self._json(429, {"erro": "ainda estou respondendo a fala anterior"})
        t0 = time.monotonic()
        try:
            # O cabeçalho sai ANTES do ASR: é o primeiro byte cedo que tira a Cloudflare
            # da jogada (ela corta em ~100 s esperando o primeiro byte, não o último).
            self._abre_fluxo()
            self._ev({"t": "inicio"})
            dito = self._transcreve_com_ping(audio, ext)
            if e_ruido(dito):
                # Silêncio/alucinação do whisper NÃO vira turno: no modo mãos-livres isso
                # faria o agente responder ao nada e se ouvir falando.
                self._ev({"t": "ruido", "aviso": "não entendi; fale mais perto"})
                self._ev({"t": "fim", "ms": int((time.monotonic() - t0) * 1000)})
                return self._fecha_fluxo()
            self._ev({"t": "dito", "texto": dito})
            self._fluxo_turno(conta, conversa, voz, dito, t0, time.monotonic(), len(audio))
        finally:
            solta_trava(chave)
            _vagas.release()

    def _texto_stream(self, conta: str):
        corpo = json.loads(self._corpo(8192).decode("utf-8", "replace"))
        voz = str(corpo.get("voz", "pt_BR-cadu-medium"))
        conversa = str(corpo.get("conversa", ""))
        texto = str(corpo.get("texto", "")).strip()[:MAX_TEXTO]
        ruim = self._valida(voz, conversa)
        if ruim:
            return self._json(400, {"erro": ruim})
        if not texto:
            return self._json(400, {"erro": "texto vazio"})
        chave = f"{conta}-{conversa}"
        if not _vagas.acquire(blocking=False):
            return self._json(429, {"erro": "o servidor já está respondendo; espere um instante"})
        if not trava(chave).acquire(blocking=False):
            _vagas.release()
            return self._json(429, {"erro": "ainda estou respondendo a fala anterior"})
        t0 = time.monotonic()
        try:
            self._abre_fluxo()
            self._ev({"t": "inicio"})
            self._fluxo_turno(conta, conversa, voz, texto, t0, t0, 0)
        finally:
            solta_trava(chave)
            _vagas.release()


class ServidorUnix(ThreadingHTTPServer):
    """HTTP sobre socket unix. Sem porta TCP: no host inteiro, só quem abre o arquivo entra."""
    address_family = socket.AF_UNIX
    daemon_threads = True

    def server_bind(self):
        # unlink do socket velho: o systemd reinicia o serviço e o bind falharia em "address
        # already in use" com um arquivo órfão de um crash anterior.
        try:
            os.unlink(self.server_address)
        except FileNotFoundError:
            pass
        # 0600 ANTES de aceitar conexão. O uid 1000 do container (usuário `shell` do
        # Dockerfile) é o mesmo do awlsrv no host, então 0600 basta — não precisa do 0666
        # que o caso do naoteesquece exigia (lá o nginx roda como uid 101).
        anterior = os.umask(0o177)
        try:
            super().server_bind()
        finally:
            os.umask(anterior)
        os.chmod(self.server_address, 0o600)
        self.server_name = "awl-voz-omega"
        self.server_port = 0


def main() -> int:
    Path(DIR_TRABALHO).exists() or sys.exit(f"diretório {DIR_TRABALHO} não existe")
    if not Path(HERMES).exists():
        sys.exit(f"hermes não encontrado em {HERMES}")
    Path(SOCKET).parent.mkdir(parents=True, exist_ok=True)
    srv = ServidorUnix(SOCKET, Handler)
    log(f"unix:{SOCKET} (0600, sem porta TCP) · hermes={HERMES} · whisper={whisper_url()} · "
        f"voicestudio={'com chave' if VSTUDIO_CHAVE else 'sem chave'}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
