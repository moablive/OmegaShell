#!/bin/bash
# setsid para o centro local do Mac (o macOS não tem): os scripts do host/ usam "setsid -f cmd…" e "setsid nohup cmd…".
# -f = não espera (roda em segundo plano); sem -f, o comando substitui este processo numa sessão nova.
set -u
fundo=0
[[ ${1:-} == -f ]] && { fundo=1; shift; }
(( $# )) || { echo "uso: setsid [-f] comando [args…]" >&2; exit 2; }
# Como o setsid do util-linux: se este processo já lidera um grupo (o setsid() falharia), bifurca antes.
PERL_SETSID='if (getpgrp() == $$) { defined(my $p = fork) or die "setsid: $!\n"; exit 0 if $p }
POSIX::setsid(); exec @ARGV or die "setsid: $!\n"'
if (( fundo )); then
  perl -MPOSIX -e "$PERL_SETSID" -- "$@" &
  exit 0
fi
exec perl -MPOSIX -e "$PERL_SETSID" -- "$@"
