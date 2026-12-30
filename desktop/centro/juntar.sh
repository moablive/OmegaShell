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
