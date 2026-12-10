#!/usr/bin/env python3
# redigir.py <arquivos…> — troca segredos por [REDIGIDO] nos arquivos dados, no lugar, antes do commit do registrar.
# É a mesma passada do sync.sh do MoabinhoIA (que espelhava o ~/sh até 03/11/2026): os valores dos .env do servidor,
# credencial em URL e token com formato próprio (JWT, bot do Telegram, sk-, gh*_, AKIA, xox*, AIza).
# Pastas onde procurar os .env: AUDITORIA_ENV_RAIZES (separadas por espaço); padrão: as que existem entre as do
# awlsrv e a /srv do srvbonatoeferraz.
import json
import os
import sys
import pathlib
import re
import subprocess


RAIZES_ENV = os.environ.get("AUDITORIA_ENV_RAIZES", "").split() or [
    d for d in ("/mnt/nvme2tb/docker-services", "/root", "/mnt/DBssd", "/srv") if os.path.isdir(d)]

CHAVE_SECRETA = re.compile(
    r'(PASS|PASSWORD|SENHA|SECRET|TOKEN|API_?KEY|_KEY$|PRIVATE|DATABASE_URL|DSN|CREDENTIAL|AUTH)', re.I)
CHAVE_INOCENTE = re.compile(r'(PUBLIC_KEY|_HOST|_PORT|_USER$|_NAME|ENDPOINT|BUCKET|SUBJECT)', re.I)
MARCA = "[REDIGIDO]"
# Trecho continuo sem metacaractere: e a parte do segredo que atravessa
# escape de shell, url-encode e aspas sem se alterar.
NUCLEO = re.compile(r'[A-Za-z0-9_]{10,}')

# Credencial embutida em URL — pega tambem segredo cujo .env ja nao existe.
URL_COM_SENHA = re.compile(r'(\b[a-z][a-z0-9+.-]*://[^:@/\s"\\]+:)([^@/\s"\\]{4,})(@)')
# Token com formato próprio, que não mora em .env nenhum (gerado e colado num
# comando permitido, p.ex. `curl -H "Authorization: Bearer eyJ..."`). Entrou em
# 11/10/2026: o SEC (awlsec-guardrail) achou um JWT assim no settings do Gemini,
# publicado no GitHub — vencido, mas a passada não pegava nenhum.
TOKEN_COM_FORMATO = re.compile(
    r'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}'   # JWT
    r'|\b[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}'                                 # bot do Telegram
    r'|\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}'                              # OpenAI / Anthropic
    r'|\bgh[pousr]_[A-Za-z0-9]{30,}'                                       # GitHub
    r'|\bAKIA[0-9A-Z]{16}\b'                                               # AWS
    r'|\bxox[abprs]-[A-Za-z0-9-]{10,}'                                     # Slack
    r'|\bAIza[0-9A-Za-z_-]{35}')                                           # Google API
PLACEHOLDER = re.compile(
    r'^(<.*>|\$\{.*\}|\*+|x+|pass|password|senha|secret|token|changeme|'
    r'your[-_].*|.*REDACTED.*|.*REDIGIDO.*|examplo?|example)$', re.I)


def e_nosso(caminho: pathlib.Path) -> bool:
    """claude/plugins/ e codigo de terceiros: cheio de 'user:password@localhost'
    em teste e documentacao. Heuristica ali corrompe o backup sem proteger nada."""
    return caminho.parts[:2] != ("claude", "plugins")


def valores_dos_env():
    achados = set()
    busca = subprocess.run(
        ["bash", "-c",
         "find " + " ".join(RAIZES_ENV) + " "
         "\\( -name .git -o -name node_modules -o -name .cache -o -name venv -o -name .venv \\) -prune "
         "-o \\( -name '.env' -o -name '.env.*' -o -name 'notify.env' \\) -print 2>/dev/null "
         "| grep -vE '\\.example$'"],
        capture_output=True, text=True).stdout.split()
    for arq in busca:
        try:
            texto = pathlib.Path(arq).read_text(errors="replace")
        except OSError:
            continue
        for linha in texto.splitlines():
            linha = linha.strip()
            if not linha or linha.startswith("#") or "=" not in linha:
                continue
            chave, valor = linha.split("=", 1)
            chave, valor = chave.strip(), valor.strip().strip('"').strip("'")
            if len(valor) < 12 or not CHAVE_SECRETA.search(chave) or CHAVE_INOCENTE.search(chave):
                continue
            achados.add(valor)
    return sorted(achados, key=len, reverse=True)


def prefixos(valores):
    """Regex que engole o token inteiro em volta de um prefixo distintivo.

    Existe porque o mesmo segredo aparece escapado para shell, url-encoded ou
    so pelo comeco num grep — e nenhuma dessas formas casa com o valor exato.
    So para segredo que NAO e URL: o prefixo de uma DATABASE_URL seria
    'postgres', que aparece em todo lugar."""
    saida = []
    for v in valores:
        if len(v) < 16 or "://" in v:
            continue
        # Duas agulhas por segredo, porque ele aparece de formas diferentes:
        #   - o comeco, 6 caracteres e nao 8: uma das entradas do settings era
        #     um grep pelos SETE primeiros caracteres da senha;
        #   - o maior miolo so de [A-Za-z0-9_], que sobrevive ao escape. Uma
        #     chave que comeca com metacaractere de shell entra no permission
        #     store com barra invertida no meio, e a barra derruba tanto o
        #     casamento do valor exato quanto o do prefixo.
        agulhas = [v[:6]] + sorted(NUCLEO.findall(v), key=len, reverse=True)[:2]
        for p in agulhas:
            if len(p) < 6:
                continue
            if not (any(c.isdigit() for c in p) and any(c.isalpha() for c in p)):
                continue
            saida.append((p, re.compile(r'[^\s"]*' + re.escape(p) + r'[^\s"]*')))
    return saida


SEGREDOS = valores_dos_env()
PREFIXOS = prefixos(SEGREDOS)


def redige(s: str, heuristica: bool) -> tuple:
    n = 0
    for v in SEGREDOS:
        if v in s:
            n += s.count(v)
            s = s.replace(v, MARCA)
    if heuristica:
        for p, rx in PREFIXOS:
            if p in s:
                s, k = rx.subn(MARCA, s)
                n += k

        def _troca(m):
            return m.group(0) if PLACEHOLDER.match(m.group(2)) else f"{m.group(1)}{MARCA}{m.group(3)}"
        s, _ = URL_COM_SENHA.subn(_troca, s)
        s, k = TOKEN_COM_FORMATO.subn(MARCA, s)
        n += k
    return s, n


def anda_no_json(obj, heuristica):
    """Redige DENTRO da estrutura. Fazer isso no texto cru quebra o escape:
    um \" antes do segredo era engolido junto e o JSON deixava de ser valido."""
    total = 0
    if isinstance(obj, str):
        novo, n = redige(obj, heuristica)
        return novo, n
    if isinstance(obj, list):
        saida = []
        for item in obj:
            novo, n = anda_no_json(item, heuristica)
            saida.append(novo); total += n
        return saida, total
    if isinstance(obj, dict):
        saida = {}
        for k, v in obj.items():
            novo, n = anda_no_json(v, heuristica)
            saida[k] = novo; total += n
        return saida, total
    return obj, 0



alterados = trocas = 0
for nome in sys.argv[1:]:
    caminho = pathlib.Path(nome)
    if not caminho.is_file():
        continue
    try:
        original = caminho.read_text()
    except (UnicodeDecodeError, OSError):
        continue
    if caminho.suffix == ".json":
        try:
            dados = json.loads(original)
        except json.JSONDecodeError:
            texto, n = redige(original, True)
        else:
            limpo, n = anda_no_json(dados, True)
            texto = json.dumps(limpo, indent=2, ensure_ascii=False) + "\n" if n else original
    else:
        texto, n = redige(original, True)
    if n and texto != original:
        caminho.write_text(texto)
        alterados += 1
        trocas += n
        print(f"redigido: {caminho} ({n})")
if trocas:
    print(f"{trocas} ocorrência(s) em {alterados} arquivo(s).")
