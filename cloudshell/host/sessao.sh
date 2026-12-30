#!/bin/bash
# CloudShell — lado do host. Comando FORÇADO da chave do CloudShell no
# ~awlsrv/.ssh/authorized_keys (restrict,pty,command="…",from= o /32 do container): a chave
# não abre shell solto nem túnel, só esta sessão tmux. Instalado em /usr/local/lib/cloudshell/
# pelo ~/sh/cloudshell-host-endurecer.sh; fonte em apps/cloudshell/host/ do OmegaShell.
#
# SSH_ORIGINAL_COMMAND = id da conta no LoginHUB (posto pelo cloudshell-login a partir do
# que o gateway conferiu). Uma sessão tmux por conta: fechar o navegador não mata as janelas
# de shell; reabrir volta a elas. A janela "conselho" (chat do 📜 Conselheiro Ômega, que roda
# como root via sudo) é fechada quando o último navegador sai (hook no tmux.conf) e recriada
# aqui na volta — reabrir pede o sudo de novo, em vez de herdar um processo root.
set -euo pipefail

# SSH_ORIGINAL_COMMAND = "<conta>" ou, num painel da divisão da tela, "<conta> <painel> <nº da janela>".
read -r conta painel aba extra <<<"${SSH_ORIGINAL_COMMAND:-}" || true
painel=${painel:-0}; aba=${aba:-0}
if [[ -n ${extra:-} || ! $painel =~ ^[a-z0-9]{1,8}$ || ! $aba =~ ^([0-9]{1,6}|n|s)$ ]]; then conta=; fi
origem=${SSH_CONNECTION:-}; origem=${origem%% *}
if ! [[ $conta =~ ^[0-9]{1,12}$ ]]; then
  logger -t cloudshell "recusado: id de conta inválido '$(printf '%s' "$conta" | tr -cd '[:alnum:]_-' | cut -c1-20)' de ${origem:--}" || true
  echo "OmegaShell: sessão inválida (sem conta do LoginHUB)." >&2
  exit 1
fi
sessao="cs-$conta"
# -u: UTF-8 sempre (o comando forçado não herda LANG; sem isso "⫼" e acentos viram "_").
tmux_cs=(tmux -u -L cloudshell -f /usr/local/lib/cloudshell/tmux.conf)
# Janelas fixas conselho, omega e sh (comandos, marcas e ordem; ficam no menu ☰ CloudShell): host/fixas.sh.
# Não fecham (26/10/2026, pedido do dono): sair do chat, q ou Ctrl-C reinicia o painel; a janela
# conselho só sai quando o último navegador sai (fechar-conselho.sh), e esta abertura recria.
# Shell solto: + nova janela.

# Duas abas abrindo juntas não podem criar a sessão (ou a janela conselho) duas vezes.
# Lock no home do awlsrv (700), nunca em /tmp: lá outro usuário pré-criaria o arquivo.
locks="$HOME/.cache/cloudshell"
mkdir -p -m 700 "$locks"
chmod 700 "$locks"
# Marcadores de quem morreu antes do attach (o hook client-attached é quem apaga).
find "$locks" -maxdepth 1 -name 'cs-*.abrindo' -mmin +1 -delete 2>/dev/null || true
exec 9>"$locks/$sessao.lock"
flock 9
# Marcador: entre criar a janela conselho e o attach a sessão fica com 0 clientes; o
# fechar-conselho.sh (hook de detach de OUTRA sessão) pula sessão marcada há menos de 15 s.
touch "$locks/$sessao.abrindo"
# 9>&-: impede que fixas.sh e o daemon tmux herdem o FD do flock e prendam o lock para sempre.
/usr/local/lib/cloudshell/fixas.sh garante "$sessao" 9>&-
flock -u 9
exec 9>&-

logger -t cloudshell "conta_hub=$conta anexou a sessão $sessao de ${origem:--}" || true
# Painel da divisão da tela (10/12/2026, pedido do dono): uma sessão do MESMO grupo (as janelas são as mesmas, cada
# sessão tem a sua janela atual), removida quando o painel fecha (limpa abaixo). O hook de fechar-conselho só olha cs-<id>.
if [ "$painel" != 0 ]; then
  filha="$sessao-$painel"
  # Varredura: sessão-filha desta conta sem cliente (quem a anexava caiu sem passar pela limpeza abaixo) é removida.
  while read -r nome anexados; do
    [[ $nome =~ ^$sessao-[a-z0-9]{1,8}$ && $nome != "$filha" && $anexados = 0 ]] &&
      "${tmux_cs[@]}" kill-session -t "=$nome" 2>/dev/null
  done < <("${tmux_cs[@]}" list-sessions -F '#{session_name} #{session_attached}' 2>/dev/null || true)
  "${tmux_cs[@]}" has-session -t "=$filha" 2>/dev/null ||
    "${tmux_cs[@]}" new-session -d -t "=$sessao" -s "$filha"
  # aba = nº da janela (abre ela), n = aba nova de terminal, s = nova sessão (o mesmo "omega nova" do ☰). A janela nova
  # leva o id do painel no nome (n) para uma reconexão do mesmo painel não abrir outra.
  case $aba in
    0) ;;
    n) "${tmux_cs[@]}" list-windows -t "=$filha" -F '#{window_name}' 2>/dev/null | grep -qx "awlsrv-term-$painel" ||
         "${tmux_cs[@]}" new-window -t "=$filha:" -n "awlsrv-term-$painel" 2>/dev/null || true ;;
    s) "${tmux_cs[@]}" list-windows -t "=$filha" -F '#{window_name}' 2>/dev/null | grep -qx 'nova-sessao' ||
         "${tmux_cs[@]}" new-window -t "=$filha:" -n nova-sessao -e OMEGA_ABAS=1 /usr/local/bin/omega nova 2>/dev/null || true ;;
    *) "${tmux_cs[@]}" select-window -t "=$filha:@$aba" 2>/dev/null || true ;;
  esac
  logger -t cloudshell "conta_hub=$conta anexou o painel $filha de ${origem:--}" || true
  # Sem exec: ao sair (fechar o painel, cair o ssh) a sessão-filha é removida, desde que ninguém tenha anexado de novo
  # (reconexão com o mesmo painel). destroy-unattached não serve: numa sessão ainda sem cliente ele a destrói na hora.
  # O tmux leva um instante para ver o cliente sair, e o ssh que cai manda outro HUP a este script: a conferência roda
  # num processo à parte (setsid), que espera até 10 s a sessão ficar sem ninguém e então a remove.
  limpa() {
    FILHA=$filha setsid -f "$BASH" -c '
      for _ in $(seq 20); do
        n=$("$@" display-message -p -t "=$FILHA:" "#{session_attached}" 2>/dev/null || echo gone)
        [ "$n" = 0 ] && { "$@" kill-session -t "=$FILHA" 2>/dev/null; break; }
        [ "$n" = gone ] && break
        sleep 0.5
      done' _ "${tmux_cs[@]}" </dev/null >/dev/null 2>&1 || true
  }
  trap limpa EXIT
  trap 'exit 0' HUP TERM
  "${tmux_cs[@]}" attach-session -t "=$filha" || true
  exit 0
fi
exec "${tmux_cs[@]}" attach-session -t "=$sessao"
