#!/bin/bash
# Centro local do OmegaShell no Mac: o comando de cada aba do ttyd local (o papel do cloudshell-login + ssh do
# OmegaShell web, sem ssh: o tmux do centro roda no próprio Mac). Instalado em __CENTRO__/bin/entrar pelo
# instalar.sh. O app só deixa chegar aqui quem abriu a janela dele (token no cookie, ver centro.rs).
#
# $1 = id do painel da divisão da tela (0 = a página principal) e $2 = nº da janela tmux que o painel abre
# (0 = a atual; n = aba nova de terminal; s = nova sessão pelo omega), os mesmos do cloudshell-login.
set -u
painel=${1:-0}; aba=${2:-0}
[[ $painel =~ ^[a-z0-9]{1,8}$ ]] || painel=0
[[ $aba =~ ^([0-9]{1,6}|n|s)$ ]] || aba=0

# Uma conta só no Mac (quem usa o Mac): sessão tmux cs-1 no servidor tmux "cloudshell" daqui.
conta=1
export OMEGA_CENTRO=mac
if [ "$painel" = 0 ]; then export SSH_ORIGINAL_COMMAND="$conta"
else export SSH_ORIGINAL_COMMAND="$conta $painel $aba"; fi
exec __CENTRO__/lib/sessao.sh
