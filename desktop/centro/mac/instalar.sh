#!/bin/bash
# Centro LOCAL do OmegaShell no Mac (29/12/2026, pedido do dono: "se um servidor cair deve cair só as sessões daquele
# servidor e não de tudo"). O app chama este script a cada abertura, com o bash do Homebrew:
#
#   instalar.sh <recursos do app> <destino> <versão do app>
#
# Copia o que veio dentro do OmegaShell.app (os mesmos arquivos do OmegaShell web: host/ do tmux, a PWA e o omega do
# servidor) para <destino> (~/.local/share/omegashell/centro) e troca os caminhos do awlsrv pelos do Mac. Os arquivos
# de lá não são editados à mão: cada abertura do app refaz a cópia quando a versão ou os recursos mudam.
# Caminho sem espaço de propósito: os comandos do tmux.conf e do omega levam o caminho sem aspas.
set -euo pipefail
umask 077

REC=${1:?recursos} DEST=${2:?destino} VERSAO=${3:?versão}
BASH5=$(command -v bash)
[[ ${BASH_VERSINFO[0]} -ge 5 ]] || { echo "o centro local precisa do bash 5 (brew install bash)" >&2; exit 3; }
case $DEST in *' '*) echo "destino com espaço: $DEST" >&2; exit 2 ;; esac

# Assinatura do que foi instalado: versão do app + resumo dos recursos. Igual = nada a fazer.
assinatura=$(printf '%s\n' "$VERSAO"; cd "$REC" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 1 | shasum -a 1 | cut -c1-40)
[[ -f $DEST/.assinatura && $(<"$DEST/.assinatura") == "$assinatura" ]] && exit 0

novo=$DEST.novo.$$
rm -rf "$novo"; mkdir -p "$novo/lib" "$novo/bin" "$novo/pwa"
trap 'rm -rf "$novo"' EXIT

# Troca dos caminhos: biblioteca do CloudShell, omega e home do awlsrv (só no host/; no omega o /home/awlsrv é o home
# REMOTO do awlsrv e fica). Perl para o "omega" não pegar o omega-auditoria, omega-estado…
troca() {
  LIB="$DEST/lib" OMEGA="$DEST/bin/omega" CASA="$HOME" perl -pi -e '
    s#/usr/local/lib/cloudshell#$ENV{LIB}#g;
    s#/usr/local/bin/omega(?![-\w])#$ENV{OMEGA}#g;
  ' "$@"
}

# Comando do chat do Conselho, tirado do fixas.sh de lá antes das trocas (vai para o bin/conselho, por ssh).
conselho_cmd=$(perl -ne "print \$1 if /^conselho='([^']*)'\$/" "$REC/host/fixas.sh")
[[ -n $conselho_cmd ]] || { echo "fixas.sh: não achei a linha conselho='…'" >&2; exit 4; }

# host/: shebang no bash 5 do Homebrew (o /bin/bash do macOS é o 3.2) e o home do awlsrv vira o do Mac.
cp -R "$REC/host/." "$novo/lib/"
rm -rf "$novo/lib/__pycache__" "$novo/lib/hermes-fixo.py"
for f in "$novo/lib/"*.sh; do
  B="$BASH5" perl -pi -e 's#^\#!/bin/bash#\#!$ENV{B}#  if $. == 1' "$f"
  CASA="$HOME" perl -pi -e 's#/home/awlsrv#$ENV{CASA}#g' "$f"
done
troca "$novo/lib/"*.sh "$novo/lib/tmux.conf"
# Janela conselho: o chat do Conselheiro Ômega continua rodando no awlsrv, por ssh (bin/conselho espera o awlsrv
# voltar quando ele cai, sem levar as outras abas junto).
C="$DEST/bin/conselho" perl -pi -e "s#^conselho=.*\$#conselho='\$ENV{C}'#" "$novo/lib/fixas.sh"
grep -q "^conselho='$DEST/bin/conselho'\$" "$novo/lib/fixas.sh" || { echo "fixas.sh: não achei a linha conselho=" >&2; exit 4; }

# omega do servidor, com o perfil do centro do Mac (OMEGA_CENTRO=mac, posto pelo bin/entrar).
cp "$REC/omega/omega" "$novo/bin/omega"
troca "$novo/bin/omega"
# Scripts do Mac (entrar = comando de cada aba do ttyd; conselho; setsid, que o macOS não tem).
for f in entrar conselho setsid; do
  cp "$REC/mac/$f.sh" "$novo/bin/$f"
  B="$BASH5" perl -pi -e 's#^\#!/bin/bash#\#!$ENV{B}#  if $. == 1' "$novo/bin/$f"
done
DEST="$DEST" perl -pi -e 's#__CENTRO__#$ENV{DEST}#g' "$novo/bin/entrar" "$novo/bin/conselho"
CMD=$(printf '%q' "$conselho_cmd") perl -pi -e 's#__CONSELHO_CMD__#$ENV{CMD}#g' "$novo/bin/conselho"
chmod 700 "$novo/bin/"* "$novo/lib/"*.sh
chmod 600 "$novo/lib/tmux.conf"

# PWA: os mesmos placeholders que o Dockerfile troca (versão do app e resumo dos scripts no ?v=).
cp -R "$REC/pwa/." "$novo/pwa/"
v=$(cat "$novo/pwa/"*.js | shasum -a 1 | cut -c1-12)
V="$VERSAO" perl -pi -e 's#__APP_VERSION__#$ENV{V}#g' "$novo/pwa/sessoes.js"
V="$v" perl -pi -e 's#__CS_V__#$ENV{V}#g' "$novo/pwa/inicio.js" "$novo/pwa/_injecao.html"
chmod -R u+rwX,go-rwx "$novo/pwa"

for f in "$novo/lib/"*.sh "$novo/bin/"*; do "$BASH5" -n "$f"; done

printf '%s' "$assinatura" > "$novo/.assinatura"
# Troca atômica: a pasta velha sai depois. Uma sessão do tmux que já roda segue com os arquivos que abriu.
mkdir -p "$(dirname "$DEST")"
if [[ -d $DEST ]]; then mv "$DEST" "$DEST.velho.$$"; fi
mv "$novo" "$DEST"
trap - EXIT
rm -rf "$DEST.velho.$$"
echo "centro instalado em $DEST ($VERSAO)"
