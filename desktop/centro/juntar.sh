#!/usr/bin/env bash
# Junta em desktop/centro/recursos/ o que o centro LOCAL do app do Mac usa (29/12/2026): os arquivos de sempre do
# OmegaShell web, sem cópia à mão. Roda no build (build.sh), antes de mandar o código para o Mac compilar.
#
#   CENTRO_CLOUDSHELL=<pasta do cloudshell> CENTRO_OMEGA=<pasta com o omega do servidor> centro/juntar.sh
#
# Sem as variáveis: as cópias deste repositório (cloudshell/ e omega/omega). O build do app de uso aponta as duas
# para as fontes de verdade. recursos/ fica fora do git (.gitignore): é gerado.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)
RAIZ=$(cd "$AQUI/../.." && pwd)
CS=${CENTRO_CLOUDSHELL:-$RAIZ/cloudshell}
OM=${CENTRO_OMEGA:-$RAIZ/omega}
R=$AQUI/recursos

for f in "$CS/host/sessao.sh" "$CS/host/tmux.conf" "$CS/host/fixas.sh" "$CS/pwa/inicio.js" "$CS/nginx.conf" "$OM/omega"; do
  [[ -f $f ]] || { echo "falta $f" >&2; exit 1; }
done

rm -rf "$R"; mkdir -p "$R/host" "$R/pwa" "$R/omega" "$R/mac"
cp "$CS/host/"*.sh "$CS/host/tmux.conf" "$R/host/"
# PWA sem o service worker (no app local ele só guardaria página velha) e sem os geradores de ícone/logo.
( cd "$CS/pwa" && tar --exclude='gerar-*.sh' --exclude='sw.js' --exclude='LEIA-ME.txt' -cf - . ) | tar -C "$R/pwa" -xf -
# Telas em Vue (cloudshell/telas, 30/12/2026): compiladas aqui, numa pasta temporária, no mesmo sessoes.js que o
# Dockerfile da web gera. O Mac continua sem precisar de node.
if [[ -f $CS/telas/package.json ]]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  tar -C "$CS/telas" --exclude=node_modules --exclude=dist -cf - . | tar -C "$tmp" -xf -
  ( cd "$tmp" && npm ci --no-audit --no-fund --silent && npm run --silent build >&2 )
  cp "$tmp/dist/sessoes.js" "$R/pwa/sessoes.js"
  cp "$tmp/dist/botoes.js" "$R/pwa/botoes.js"   # o painel de botões do ⌥ Tab (etapa 2, 30/12/2026)
fi
[[ -s $R/pwa/sessoes.js && -s $R/pwa/botoes.js ]] || { echo "falta o sessoes.js ou o botoes.js (telas/)" >&2; exit 1; }
cp "$OM/omega" "$R/omega/omega"
cp "$AQUI/mac/"*.sh "$R/mac/"

# O que o nginx do OmegaShell web injeta no </head> da página do ttyd (manifest, inicio.js, fonte, atalhos): o mesmo
# trecho, tirado do nginx.conf, com os escapes do nginx desfeitos (\" e \\). O centro.rs põe antes do </head>.
linha=$(grep -m1 "sub_filter '</head>'" "$CS/nginx.conf") || { echo "nginx.conf: sem o sub_filter do </head>" >&2; exit 1; }
printf '%s' "$linha" | perl -0pe "s/^\\s*sub_filter '<\\/head>' '//; s/';\\s*\$//; s/\\\\([\"'\\\\])/\$1/g" > "$R/pwa/_injecao.html"
grep -q '</head>$' "$R/pwa/_injecao.html" || { echo "_injecao.html sem </head> no fim" >&2; exit 1; }
# Sem o service worker: a linha que o registra sai do trecho.
perl -pi -e 's#<script>if\("serviceWorker" in navigator\)navigator\.serviceWorker\.register\("/sw\.js"\)</script>##' "$R/pwa/_injecao.html"

echo "✔ recursos do centro em $R ($(find "$R" -type f | wc -l | tr -d ' ') arquivos)"
