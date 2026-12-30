#!/bin/bash
# Centro local do OmegaShell no Mac: janela fixa "conselho". O chat do 📜 Conselheiro Ômega mora no awlsrv (Hermes do
# awlsrv), então aqui ele abre por ssh, com o mesmo comando do fixas.sh do servidor (o instalar.sh copia de lá para
# o CMD abaixo). Se o awlsrv não responde, a janela espera ele voltar e tenta de novo, sem atrapalhar as outras abas.
# Instalado em __CENTRO__/bin/conselho.
set -u
SRV=${OMEGA_CONSELHO_SSH:-awlsrv}
CMD=__CONSELHO_CMD__
while :; do
  rc=0
  ssh -t -o ConnectTimeout=5 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 "$SRV" "$CMD" || rc=$?
  # Saiu do chat de propósito: a janela é fixa (remain-on-exit no tmux.conf), o hook reinicia.
  (( rc == 255 )) || exit "$rc"
  printf '\e[H\e[2J\e[3J\e[33m⏸ %s não responde (%s): o Conselho Ômega roda lá.\e[0m\n\n' "$SRV" "$(date +%H:%M)"
  printf 'As sessões dos outros servidores seguem normais.\n\e[2mTentando de novo a cada 15 s\e[0m\n'
  sleep 15
done
