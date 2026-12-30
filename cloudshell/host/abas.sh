#!/bin/bash
# CloudShell — grupos de abas (25/10/2026, pedido do dono). Chamado pelos botões "⇄ mover" e
# "▦ grupo" e pelo arrastar da barra (tmux.conf), sempre com o socket e os ids que o tmux expande:
#   abas.sh menu     <socket> <@janela> <cliente>   monta o menu do ▦ grupo
#   abas.sh grupo    <socket> <@janela>             confere o nome que o "Novo grupo…" gravou
#   abas.sh recolher <socket> <@janela>             recolhe/expande o grupo da aba
#   abas.sh clique   <socket> <@janela>             clique no rótulo do grupo (1ª aba dele): idem, e
#                                                   ao expandir vai para essa aba
#   abas.sh arruma   <socket> <@janela>             junta as abas de cada grupo e marca
#   abas.sh marca    <socket> <@janela>             só marca (depois de arrastar ou mover)
#   abas.sh arrasta  <socket> <@ativa> <@alvo>      arrastar pela barra (30/10/2026): troca a aba ativa (a
#                                                   arrastada) com a que está sob o mouse e segue nela
#   abas.sh apagar   <socket> <@janela> <grupo>     apaga o grupo: as abas dele ficam, soltas (26/10/2026)
#   abas.sh painel   <socket> <@janela> <cliente> [mover [e|d|c|f] | tamanho | cor | contexto [e|d|c|f]]
#                                                   o "☰ menu" da barra (26/10/2026); "mover" abre o dropdown
#                                                   ← → ⇤ ⇥ dentro dele, que fica aberto a cada clique; Esc fecha;
#                                                   "tamanho" e "cor" abrem o 2º menu no mesmo lugar
#   abas.sh cs       <socket> <@janela> <cliente>   o "☰ CloudShell": abre a página inicial do navegador
#   abas.sh juntar   <socket> <@janela> <cliente> [marca <@id> | limpa]
#                                                   o ⌥ G (27/10/2026): marca várias abas (caixinhas) e cria um grupo
#                                                   com elas ou põe num grupo que já existe; a seleção fica em @juntar
#   abas.sh juntar_ok  <socket> <@janela>           cria o grupo com o nome digitado (@juntar_nome)
#   abas.sh juntar_por <socket> <@janela> <grupo>   põe as marcadas no grupo
#   abas.sh editor   <socket> <@janela> <cliente>   o ⌥ P, o ⌥ F e o Fresh do ⌥ Tab: fresh ao lado no projeto (avisa se não há)
#   abas.sh renomear <socket> <@janela> <cliente>   o ✏️ Renomear… e o ⌥ R (03/11/2026): pede o nome no campo do painel
#   abas.sh renomeado  <socket> <@janela>           aba de sessão: renomeia a sessão (omega renomear); comum: apelido @aba_nome
#   abas.sh vizinha  <socket> <@janela> <e|d>       o ⌥ ← / ⌥ → (19/11/2026): vai para a aba à esquerda/direita na barra
#   abas.sh codex    <socket> <@janela> <review|adversarial|status|result>
#                                                   o 🔍 Codex… e o ⌥ K (27/12/2026): digita no Claude da aba um comando
#                                                   do plugin openai/codex-plugin-cc; só em aba de Claude
# Todo menu daqui sai em botões no navegador (botoes.sh, visual do Cmd+Tab, 26/10/2026): o clique num botão só
# digita a tecla do item. Desde 19/11/2026 (pedido do dono: "volta e meia mostra partes do antigo menu dropdown;
# nada disso deveria ter mais") não há mais o menu em texto do tmux (display-menu) atrás dos botões: as teclas do
# menu ficam numa tabela de teclas do cliente (menu_teclas, abaixo), que não desenha nada.
# Só o id da janela (@N) passa pelos comandos: o da sessão ($N) seria expandido pelo sh do run-shell.
# O grupo é a opção @grupo da janela; a 1ª aba de cada grupo leva @g_ini (rótulo "▦ nome" na barra) e
# @g_n (quantas); os recolhidos ficam na opção @recolhidos da sessão ("|nome|outro|"), e a barra
# esconde as abas deles menos a 1ª, que vira "▸ nome (N)". Recolher com a aba ativa no grupo passa
# para uma aba de fora (26/10/2026), e o grupo fica só no "▸ nome (N)"; sem aba de fora, a ativa fica.
set -u
export LC_ALL=C.UTF-8   # [[:alnum:]] aceita acento (Produção) no nome do grupo
lib=/usr/local/lib/cloudshell

acao=${1:-}; sock=${2:-}
# Só o socket de um servidor tmux da conta, e ids no formato do tmux: nada vira comando sem conferir.
# /private/tmp no Mac (centro local do app, 29/12/2026).
[[ $sock =~ ^(/private)?/tmp/tmux-[0-9]+/[A-Za-z0-9._-]+$ && -S $sock ]] || exit 0
t() { tmux -S "$sock" "$@"; }
# Paleta do ⌥ C e do menu do botão direito (30/12/2026, pedido do dono: "precisa de uma paleta maior de cor"): 24 cores,
# nome:tecla do ⌥ C:tecla do botão direito:hex. As 8 primeiras são as de sempre; as teclas não repetem as das ações.
PALETA_COR=(Vermelho:v:V:ff5c7a Laranja:l:L:ffa94d Amarelo:a:A:ffd43b Verde:g:G:69db7c Azul:z:Z:4dabf7
            Ciano:c:C:3bc9db Rosa:r:R:f783ac Cinza:i:I:adb5bd
            Bordô:b:B:c92a2a Coral:o:O:ff8787 Pêssego:y:Y:ffc9a0 Dourado:d:D:f0c040 Lima:u:U:a9e34b
            Oliva:k:K:94a03c Menta:e:Q:96f2d7 Turquesa:t:T:20c997 Céu:s:S:74c0fc Índigo:n:5:5c7cfa
            Violeta:w:W:b197fc Lavanda:j:J:d0bfff Magenta:x:X:e64de6 Marrom:h:H:b07a4f Ardósia:3:3:6c7a89
            Branco:4:4:f1f3f5)

id_ok() { [[ $1 =~ ^@[0-9]+$ ]]; }
# Nome de grupo: letras (com acento), números, _ . - e até 15; nada de | , # } (quebram a barra).
nome_ok() { [[ $1 =~ ^[[:alnum:]_.-]{1,15}$ ]]; }
# Aba com um Claude? (27/12/2026, para o 🔍 Codex): no OmegaShell o painel da aba roda "omega entrar" e o Claude fica
# na sessão de dentro (aqui, no bf ou no Mac, por ssh) — o programa do painel é bash, não claude. Quem sabe a verdade é
# a opção @omega_ia, que o omega grava na aba a cada leitura das sessões (claude, gemini, terminal). Num tmux comum,
# sem omega, vale o programa do painel. Sem um dos dois o Codex não aparece: o plugin é do Claude Code.
tem_claude() {
  [[ $(t display -p -t "$1" '#{@omega_ia}' 2>/dev/null) == claude ]] && return 0
  [[ $(t display -p -t "$1" '#{pane_current_command}' 2>/dev/null) == *claude* ]]
}
# Botões do menu no navegador ($cliente = tty do cliente tmux, já conferido): tipo tmux, id, título, itens.
# CS_ABRE=1: todo menu daqui nasce de um clique (☰ menu, ⌥ C, um botão): o painel abre na hora (27/10/2026).
btn() { CS_ABRE=1 "$lib/botoes.sh" cliente "$cliente" tmux "$@"; }
# Comando de menu que mostra Sim/Não em botões antes do confirm-before (y/n) do tmux. A pergunta
# vai entre aspas simples no sh do run-shell (que antes expande #formatos e $variáveis): sem ' " \ $ # ;.
# "🖥️ Nova sessão…" (27/10/2026, pedido do dono: o ⌥ Tab não tinha como abrir terminal novo escolhendo o
# servidor e o nome): aba própria com o omega nova — servidor, Claude ou terminal, nome, em botões.
nova='new-window -n nova-sessao -e OMEGA_ABAS=1 "/usr/local/bin/omega nova"'
# Nome do grupo na caixa de texto do painel (28/10/2026, pedido do dono: no layout novo, não só na barra do tmux):
# os botões vêm junto com o command-prompt; a caixa digita o nome e o Enter nele, e o Esc dela cancela o prompt.
caixa_grupo() { printf "run-shell \"CS_ABRE=1 %s/botoes.sh cliente %s tmux nome-grupo 'Novo grupo · digite o nome' 'g|✎|nome do grupo|letras, números, _ . - e até 15|✎'\" ; " "$lib" "$cliente"; }
# Nome que a aba mostra: o apelido (@aba_nome, do ✏️ Renomear… / ⌥ R), senão o nome da janela.
NOMEF='#{?@aba_nome,#{@aba_nome},#W}'
pergunta() { printf "run-shell \"CS_ABRE=1 %s/botoes.sh cliente %s tmux confirma '%s' 'y|✅|Sim||y' 'y|↩️|Não||n'\"" "$lib" "$cliente" "${1//[\'\"\\\$#;]/}"; }

# Menu sem dropdown (19/11/2026): no lugar do display-menu, as teclas do menu viram uma tabela de teclas só deste
# cliente (csm<nº do pts>) e o cliente entra nela (switch-client -T). Nada é desenhado no terminal: quem mostra o
# menu são os botões da página. A tabela vale para UMA tecla, como o menu: tecla do menu roda o comando; qualquer
# outra (Esc, clique na barra, ⌥ ←/→, o ⌂ Início) sai da tabela e é tratada como sempre — o menu aberto não engole
# mais o clique seguinte nem fica na tela quando os botões somem.
# Argumentos como os do display-menu: trincas "rótulo" "tecla" "comando"; "" sozinho = separador; rótulo que
# começa com "-" (depois de expandir os #{…} na janela) = item apagado, sem tecla.
menu_teclas() {
  local tab="csm${cliente//[^0-9]/}" rot
  [[ $tab != csm ]] || return 0
  t unbind-key -a -q -T "$tab" 2>/dev/null || true
  while (( $# )); do
    if [[ -z $1 ]]; then shift; continue; fi
    (( $# >= 3 )) || break
    rot=$1
    [[ $rot == *'#{'* ]] && rot=$(t display -p -t "$w" -- "$rot" 2>/dev/null || true)
    [[ $rot == -* || -z $2 || -z $3 ]] || t bind-key -T "$tab" "$2" "$3" 2>/dev/null || true
    shift 3
  done
  t switch-client -c "$cliente" -T "$tab" 2>/dev/null || true
}

# Marca a 1ª aba de cada grupo (@g_ini/@g_n) e tira a marca das outras.
marca() {
  local s=$1 w g visto='|'
  declare -A n=()
  while IFS='|' read -r w g; do [[ -n $g ]] && n[$g]=$(( ${n[$g]:-0} + 1 )); done \
    < <(t list-windows -t "$s" -F '#{window_id}|#{@grupo}')
  while IFS='|' read -r w g; do
    if [[ -n $g && $visto != *"|$g|"* ]]; then
      t set -w -t "$w" @g_ini 1 \; set -w -t "$w" @g_n "${n[$g]}"; visto+="$g|"
    else
      t set -wu -t "$w" @g_ini \; set -wu -t "$w" @g_n
    fi
  done < <(t list-windows -t "$s" -F '#{window_id}|#{@grupo}')
  # Grupo que deixou de existir sai da lista de recolhidos.
  local r novo='|' x
  r=$(t show -v -t "$s" @recolhidos 2>/dev/null || true)
  IFS='|' read -ra x <<< "$r"
  for g in "${x[@]}"; do [[ -n $g && $visto == *"|$g|"* ]] && novo+="$g|"; done
  if [[ $novo == '|' ]]; then t set -u -t "$s" @recolhidos; else t set -t "$s" @recolhidos "$novo"; fi
}

# Junta as abas de cada grupo logo depois da 1ª dele (a ordem de cada grupo e das abas soltas fica).
arruma() {
  local s=$1 w g i k ordem=() idx=() quer atual
  declare -A membros=() feito=()
  while IFS='|' read -r w g; do [[ -n $g ]] && membros[$g]+="$w "; done \
    < <(t list-windows -t "$s" -F '#{window_id}|#{@grupo}')
  while IFS='|' read -r i w g; do
    idx+=("$i")
    if [[ -z $g ]]; then ordem+=("$w")
    elif [[ -z ${feito[$g]:-} ]]; then feito[$g]=1; for k in ${membros[$g]}; do ordem+=("$k"); done
    fi
  done < <(t list-windows -t "$s" -F '#{window_index}|#{window_id}|#{@grupo}')
  # Posição k recebe ordem[k]: troca com a janela que está lá (swap -d não muda a aba ativa).
  for k in "${!ordem[@]}"; do
    quer=${ordem[k]}
    atual=$(t list-windows -t "$s" -F '#{window_index} #{window_id}' | awk -v i="${idx[k]}" '$1 == i { print $2 }')
    [[ $atual == "$quer" ]] || t swap-window -d -s "$quer" -t "$atual"
  done
  marca "$s"
}

w=${3:-}
id_ok "$w" || exit 0
s=$(t display -p -t "$w" '#{session_id}' 2>/dev/null) || exit 0
[[ -n $s ]] || exit 0

case $acao in
  marca|arruma) "$acao" "$s" ;;
  vizinha)
    # ⌥ ← / ⌥ → (19/11/2026, pedido do dono): a aba vizinha na barra, dando a volta nas pontas. Só as abas que
    # aparecem contam: as fixas (@jfixa) e as escondidas de grupo recolhido são puladas. Da tela de Sessões (aba
    # fixa omega), → vai para a 1ª aba e ← para a última.
    dir=${4:-}
    [[ $dir == [ed] ]] || exit 0
    r=$(t show -v -t "$s" @recolhidos 2>/dev/null || true)
    vis=() p=-1
    while IFS='|' read -r j jf jg ji; do
      [[ -z $jf ]] || continue
      [[ $j != "$w" && -n $jg && $r == *"|$jg|"* && -z $ji ]] && continue
      [[ $j == "$w" ]] && p=${#vis[@]}
      vis+=("$j")
    done < <(t list-windows -t "$s" -F '#{window_id}|#{@jfixa}|#{@grupo}|#{@g_ini}')
    n=${#vis[@]}
    (( n )) || exit 0
    if (( p < 0 )); then [[ $dir == d ]] && alvo=${vis[0]} || alvo=${vis[n - 1]}
    elif [[ $dir == d ]]; then alvo=${vis[(p + 1) % n]}
    else alvo=${vis[(p + n - 1) % n]}
    fi
    [[ $alvo == "$w" ]] || t select-window -t "$alvo" ;;
  arrasta)
    # $w = aba ativa (a arrastada), $4 = aba sob o mouse. A cada movimento do mouse o tmux chama de novo: igual =
    # nada; diferente = troca (-d, para a ativa não mudar de índice) e seleciona a arrastada, que assim segue o
    # mouse. Os rótulos dos grupos são refeitos ao soltar (MouseDragEnd1Status → marca).
    alvo=${4:-}
    id_ok "$alvo" || exit 0
    [[ $alvo == "$w" ]] && exit 0
    t swap-window -d -s "$w" -t "$alvo" && t select-window -t "$w" ;;
  apagar)
    g=${4:-}
    nome_ok "$g" || exit 0
    n=0
    while IFS='|' read -r j jg; do
      [[ $jg == "$g" ]] && { t set -wu -t "$j" @grupo; n=$((n + 1)); }
    done < <(t list-windows -t "$s" -F '#{window_id}|#{@grupo}')
    arruma "$s"   # tira as marcas e o grupo da lista de recolhidos
    t display-message -d 1500 "grupo $g apagado: $n aba(s) soltas" ;;
  grupo)
    # O "Novo grupo…" gravou o que foi digitado (%%%, com aspas escapadas) direto no @grupo: aqui
    # ele é conferido antes de ir para a barra ou para outro comando.
    g=$(t show -wv -t "$w" @grupo 2>/dev/null || true)
    if ! nome_ok "$g"; then
      t set -wu -t "$w" @grupo
      t display-message "nome de grupo inválido (letras, números, _ . - e até 15)"
    fi
    arruma "$s" ;;
  recolher|clique)
    g=$(t show -wv -t "$w" @grupo 2>/dev/null || true)
    nome_ok "$g" || { t display-message "esta aba não está em nenhum grupo"; exit 0; }
    r=$(t show -v -t "$s" @recolhidos 2>/dev/null || true); r=${r:-|}
    if [[ $r == *"|$g|"* ]]; then
      r=${r/"|$g|"/|}; msg="grupo $g expandido"
      [[ $acao == clique ]] && t select-window -t "$w"
    else
      r+="$g|"; msg="grupo $g recolhido: ▸ $g"
      # Aba ativa no grupo: vai para a última usada fora dele (ou a 1ª visível de fora).
      if [[ $(t display -p -t "$s" '#{@grupo}') == "$g" ]]; then
        fora=$(t list-windows -t "$s" -F '#{window_last_flag} #{window_id} #{@grupo}' |
          awk -v g="$g" -v r="$r" '$3 != g && ($3 == "" || index(r, "|" $3 "|") == 0) { if ($1 == 1) { print $2; achou = 1; exit } if (!p) p = $2 } END { if (!achou && p) print p }')
        if id_ok "$fora"; then t select-window -t "$fora"; else msg+=" (a aba ativa fica à vista)"; fi
      fi
    fi
    if [[ $r == '|' ]]; then t set -u -t "$s" @recolhidos; else t set -t "$s" @recolhidos "$r"; fi
    arruma "$s"
    t display-message -d 1200 "$msg" ;;
  editor)
    # ⌥ P (16/12/2026, pedido do dono): fresh ao lado, no projeto da sessão. Sessão sem projeto detectado: avisa e não
    # divide (omega projeto sai 1). Aba comum: fresh na pasta do painel; fixa: avisa.
    id_ok "$w" || exit 0
    [[ ${4:-} =~ ^/dev/(pts/[0-9]+|ttys[0-9]+)$ ]] || exit 0
    if [[ -n $(t display -p -t "$w" '#{@jfixa}') ]]; then t display-message -d 2500 "aba fixa: não abre o editor"; exit 0; fi
    sc=$(t list-panes -t "$w" -F '#{pane_index} #{pane_start_command}' | awk '$1 == 1 { $1 = ""; print; exit }')
    if [[ $sc =~ omega\ entrar\ ([A-Za-z0-9_]+)\ ([A-Za-z0-9._-]+) ]]; then
      if ! /usr/local/bin/omega projeto "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" >/dev/null 2>&1; then
        t display-message -d 4000 "✗ nenhum projeto detectado nesta sessão: não dá para abrir o editor sem projeto"; exit 0
      fi
      t split-window -h -t "$w" -e OMEGA_ABAS=1 "/usr/local/bin/omega editor ${BASH_REMATCH[1]} ${BASH_REMATCH[2]}"
    else
      t split-window -h -t "$w" -c "#{pane_current_path}" fresh
    fi ;;
  ocultar)
    # Depois do "Sim" do ⌥ X: anota no omega que a aba foi fechada de propósito e fecha só a aba (a sessão segue).
    id_ok "$w" || exit 0
    sc=$(t list-panes -t "$w" -F '#{pane_index} #{pane_start_command}' | awk '$1 == 1 { $1 = ""; print; exit }')
    if [[ $sc =~ omega\ entrar\ ([A-Za-z0-9_]+)\ ([A-Za-z0-9._-]+) ]]; then
      /usr/local/bin/omega ocultar "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" || exit 0
    fi
    t kill-window -t "$w" ;;
  codex)
    # 🔍 Codex (27/12/2026, pedido do dono: "aplique esse plugin no meu omega shell"): digita na sessão do Claude desta
    # aba um comando do plugin oficial openai/codex-plugin-cc — /codex:review (revisão só leitura),
    # /codex:adversarial-review (a revisão do contra), /codex:status e /codex:result. Como todo botão do OmegaShell,
    # isto só DIGITA: o texto entra na caixa do Claude igual ao dono digitando, nenhum shell roda aqui e nada sai do
    # tmux. Quem dispara a revisão é o Claude, e ela exige o login do dono no Codex (codex login --device-auth).
    # As duas revisões vão com --background: o Claude não fica travado esperando; o resultado sai pelo 📄 Codex: resultado.
    id_ok "$w" || exit 0
    [[ ${4:-} == @(review|adversarial|status|result) ]] || exit 0
    case $4 in
      review)      txt='/codex:review --background' ;;
      adversarial) txt='/codex:adversarial-review --background' ;;
      status)      txt='/codex:status' ;;
      result)      txt='/codex:result' ;;
    esac
    if ! tem_claude "$w"; then
      t display-message -d 3500 "esta aba não tem um Claude: o Codex é plugin do Claude Code"; exit 0
    fi
    t send-keys -t "$w" -l "$txt"
    t send-keys -t "$w" Enter
    t display-message -d 2500 "Codex · $txt" ;;
  painel|mover)
    # O "☰ menu" da barra (26/10/2026, pedido do dono): montado aqui para o ⇄ Mover abrir como
    # dropdown DENTRO dele — o tmux não tem submenu em cascata, então o mesmo menu reabre no mesmo
    # lugar com ← → ⇤ ⇥ logo abaixo do "⇄ Mover ▾", e continua aberto a cada clique (Esc fecha).
    #   painel <socket> <@janela> <cliente> [mover [e|d|c|f]]   (mover … = painel … mover …)
    cliente=${4:-}
    if [[ $acao == mover ]]; then aberto=mover para=${5:-}; else aberto=${5:-} para=${6:-}; fi
    [[ $cliente =~ ^/dev/(pts/[0-9]+|ttys[0-9]+)$ ]] || exit 0
    [[ -z $aberto || $aberto == @(mover|tamanho|cor|contexto|atalhos|encerrar|fechar|codex) ]] || exit 0
    [[ -z $para || $para == [edcf] ]] || exit 0
    base="$lib/abas.sh painel $sock $w $cliente"
    titulo="aba $NOMEF"
    janela=$(t display -p -t "$w" "$NOMEF")
    jfixa=$(t display -p -t "$w" '#{@jfixa}') pfixa=$(t display -p -t "$w" '#{@pfixa}')
    # ⏻ Encerrar aba (28/10/2026, pedido do dono: diferente do ✕ Fechar shell, que só fecha o painel e, numa aba de
    # sessão, a aba volta): aba de sessão → "omega encerrar <conta> <sessão>" numa aba própria (a pergunta da tecla d:
    # Claude sai com /quit e a Regra 7; terminal é morto); aba comum → kill-window depois de confirmar; fixa → apagado.
    # O tmux guarda o comando de partida com as aspas ("/usr/local/bin/omega entrar bf gps"): sem o $ no fim da
    # expressão (28/10/2026: com ele, a aba de sessão caía no ramo de aba comum e o fresh abria aqui, na home).
    sessao_cmd=$(t list-panes -t "$w" -F '#{pane_index} #{pane_start_command}' | awk '$1 == 1 { $1 = ""; print; exit }')
    # ✎✕ Fechar editor (28/10/2026, pedido do dono): fecha os painéis do fresh desta aba (apagado se não há).
    fe_cmd=$(t list-panes -t "$w" -F '#{pane_id} #{pane_start_command}' | awk '/fresh|omega editor/ { printf "kill-pane -t %s ; ", $1 }')
    fe_cmd=${fe_cmd% ; }
    if [[ -n $fe_cmd ]]; then fe_k=f fe_d='fecha o fresh desta aba'; else fe_k=- fe_d='sem editor aberto'; fi
    if [[ $sessao_cmd =~ omega\ entrar\ ([A-Za-z0-9_]+)\ ([A-Za-z0-9._-]+) ]]; then
      enc_k=e enc_d="⌥ E · finaliza de vez"
      enc_cmd="run-shell \"$base encerrar\""
    elif [[ -n $jfixa ]]; then enc_k=- enc_d='aba fixa' enc_cmd=''
    else
      enc_k=e enc_d='fecha a aba inteira'
      enc_cmd="$(pergunta "encerrar a aba $janela?") ; confirm-before -p \"encerrar a aba (#W)? y/n\" kill-window"
    fi
    # ✎ Abrir projeto no editor (28/10/2026, pedido do dono): o fresh num painel dividido da aba, na pasta do projeto
    # da sessão (omega editor descobre: transcript do Claude/agy, senão a pasta do painel); aba comum → fresh na
    # pasta do painel; fixa → apagado.
    if [[ -n $jfixa ]]; then ed_k=- ed_d='aba fixa' ed_cmd=''
    else
      ed_k=p ed_d="fresh ao lado, no projeto da sessão"
      ed_cmd="run-shell \"$lib/abas.sh editor $sock $w $cliente\""
    fi
    # 🔍 Codex (27/12/2026, pedido do dono): as ações do plugin do Codex, só em aba com um Claude; nas outras o item
    # já vem apagado (o - no lugar da tecla), como o ✎ Fresh nas fixas.
    if tem_claude "$w"; then cx_k=k cx_d='revisar esta sessão pelo Codex'; else cx_k=- cx_d='só em aba do Claude'; fi
    # ⌥ X e ⌥ E (27/11/2026, pedido do dono): ⌥ X (fechar) só tira a aba do painel, pergunta antes, e a sessão segue
    # viva — o omega a anota em ~/.omega/abas-ocultas (não recria a aba) e o Início reabre; ⌥ E (encerrar) é o
    # encerramento completo (aba de sessão: omega encerrar, com a pergunta Sim/Não; aba comum: confirma e mata a aba).
    # Aba fixa só avisa. Comandos pelo run-shell -C com o cliente: o confirm-before precisa dele.
    if [[ $aberto == @(fechar|encerrar) ]]; then
      if [[ -z $enc_cmd ]]; then t display-message "a aba $janela é fixa: não fecha"; exit 0; fi
      if [[ $sessao_cmd =~ omega\ entrar\ ([A-Za-z0-9_]+)\ ([A-Za-z0-9._-]+) ]]; then
        sconta=${BASH_REMATCH[1]} ssessao=${BASH_REMATCH[2]}
        if [[ $aberto == encerrar ]]; then
          # Sem aba nova (30/12/2026, pedido do dono: "a modal já cumpre esse papel"): o omega encerrar roda num popup de
          # 1 célula, sem borda, só para ter um terminal que leia as teclas dos botões; quem aparece é o painel da modal.
          # @encerrando trava o ⌥ E repetido enquanto a pergunta está aberta.
          if [[ -z $(t display -p -t "$w" '#{@encerrando}') ]]; then
            t set -w -t "$w" @encerrando 1
            t display-popup -B -E -c "$cliente" -w 1 -h 1 -e OMEGA_ABAS=1 -e "TMUX_PANE=$w" "/usr/local/bin/omega encerrar $sconta $ssessao" || true
            t set -wu -t "$w" @encerrando 2>/dev/null || true
          fi
        else
          t run-shell -C "$(pergunta "fechar só a aba $janela? A sessão continua e volta pelo Início.") ; confirm-before -t $cliente -p \"fechar só a aba (#W)? y/n\" \"run-shell '$lib/abas.sh ocultar $sock $w'\""
        fi
      elif [[ $aberto == encerrar ]]; then
        t run-shell -C "$(pergunta "encerrar a aba $janela?") ; confirm-before -t $cliente -p \"encerrar a aba (#W)? y/n\" \"kill-window -t $w\""
      else
        t run-shell -C "$(pergunta "fechar a aba $janela?") ; confirm-before -t $cliente -p \"fechar a aba (#W)? y/n\" \"kill-window -t $w\""
      fi
      exit 0
    fi
    case $aberto in
      atalhos)
        # "⌨️ Mostrar todos os comandos" do ⌥ Tab (25/11/2026, pedido do dono): lista de todos os atalhos, só leitura.
        btn atalhos "todos os comandos" \
          'atalhos|⌥ Tab|Abrir este menu|segure e Tab anda; ⇧ volta|-' \
          'atalhos|⌥ X|Fechar a aba|só tira da barra; reabre pelo Início|-' \
          'atalhos|⌥ E|Encerrar a aba|sai da sessão de vez; pede confirmação|-' \
          'atalhos|⌥ P|Abrir o editor (fresh) ao lado|no projeto da sessão; avisa se não há projeto|-' \
          'atalhos|⌥ F|Abrir o Fresh ao lado|o mesmo que o ⌥ P|-' \
          'atalhos|⌥ R|Renomear a aba||-' \
          'atalhos|⌥ C|Cor da aba|Tab anda pelas cores|-' \
          'atalhos|⌥ K|Codex na sessão do Claude|revisar, do contra, status, resultado|-' \
          'atalhos|⌥ G|Agrupar abas||-' \
          'atalhos|⌥ V|Dividir a tela|pergunta qual aba|-' \
          'atalhos|⌥ ←|Aba da esquerda||-' \
          'atalhos|⌥ →|Aba da direita||-' \
          'atalhos|⌥ Enter|Escolher o item|com o ⌥ apertado|-' \
          'atalhos|⌥ Esc|Cancelar o menu||-' \
          'atalhos|↩|Voltar ao menu||b'
        menu_teclas 'Voltar ao menu' b "run-shell \"$base\""
        exit 0 ;;
      codex)
        # ⌥ K e o 🔍 Codex… do ☰ menu (27/12/2026, pedido do dono: "aplique esse plugin no meu omega shell"): as quatro
        # ações do plugin openai/codex-plugin-cc na sessão do Claude desta aba. Cada botão só digita a tecla; quem manda
        # o texto ao Claude é o "abas.sh codex" (send-keys), e a revisão em si só roda depois do login do dono no Codex.
        if ! tem_claude "$w"; then t display-message -d 3500 "o Codex só roda em aba do Claude"; exit 0; fi
        btn codex "Codex · $janela" \
          'codex|🔍|Codex: revisar|/codex:review --background (só leitura)|r' \
          'codex|🥊|Codex: do contra|/codex:adversarial-review --background|x' \
          'codex|📊|Codex: status|/codex:status|s' \
          'codex|📄|Codex: resultado|/codex:result|d' \
          'codex|↩️|Voltar ao menu||b'
        menu_teclas \
          'Codex: revisar' r "run-shell \"$lib/abas.sh codex $sock $w review\"" \
          'Codex: do contra' x "run-shell \"$lib/abas.sh codex $sock $w adversarial\"" \
          'Codex: status' s "run-shell \"$lib/abas.sh codex $sock $w status\"" \
          'Codex: resultado' d "run-shell \"$lib/abas.sh codex $sock $w result\"" \
          '' 'Voltar ao menu' b "run-shell \"$base\""
        exit 0 ;;
      tamanho)
        btn tamanho "tamanho do painel · $janela" 'tamanho|◧|Metade||m' 'tamanho|▯|1/3 (estreito)||1' \
          'tamanho|▭|2/3 (largo)||2' 'tamanho|⊞|Igualar todos||i' 'tamanho|⛶|Tela cheia / voltar||z'
        menu_teclas \
          'Metade' m 'resize-pane -x 50%' '1/3 (estreito)' 1 'resize-pane -x 33%' '2/3 (largo)' 2 'resize-pane -x 67%' \
          'Igualar todos' i 'select-layout -E' '' 'Tela cheia / voltar' z 'resize-pane -Z'
        exit 0 ;;
      cor)
        # ⌥ C (27/10/2026: abre esta paleta em vez de passar para a próxima cor); nas fixas a cor não muda.
        if [[ -n $jfixa ]]; then t display-message "a aba $janela é fixa: fica sempre azul"; exit 0; fi
        args=() bt=()
        for c in "${PALETA_COR[@]}"; do
          IFS=: read -r cn ck _ ch <<< "$c"
          args+=("$cn" "$ck" "set -w -t $w @cor \"#$ch\"")
          bt+=("cor|#$ch|$cn||$ck")   # ícone = a cor: a página desenha uma esfera dela
        done
        btn cor "cor da aba $janela" "${bt[@]}" 'cor|◯|Padrão|sem cor|p'
        menu_teclas \
          "${args[@]}" '' 'Padrão' p "set -wu -t $w @cor"
        exit 0 ;;
    esac
    mov=("⇄ Mover ▸" m "run-shell \"$base mover\"")
    bmov=()
    if [[ $aberto == mover || $aberto == contexto ]]; then
      # Só as abas que aparecem na barra contam como vizinhas: fixas (@jfixa) e as escondidas de
      # grupo recolhido (menos a 1ª, o "▸ nome") são puladas, para cada clique mexer a aba de verdade.
      visiveis() {
        local r j jf jg ji
        vis=() p=0
        r=$(t show -v -t "$s" @recolhidos 2>/dev/null || true)
        while IFS='|' read -r j jf jg ji; do
          if [[ $j != "$w" ]]; then
            [[ -z $jf ]] || continue
            [[ -n $jg && $r == *"|$jg|"* && -z $ji ]] && continue
          fi
          [[ $j == "$w" ]] && p=${#vis[@]}
          vis+=("$j")
        done < <(t list-windows -t "$s" -F '#{window_id}|#{@jfixa}|#{@grupo}|#{@g_ini}')
        n=${#vis[@]}
      }
      visiveis
      case $para in
        e) (( p > 0 ))     && t swap-window -d -s "$w" -t "${vis[p - 1]}" ;;
        d) (( p < n - 1 )) && t swap-window -d -s "$w" -t "${vis[p + 1]}" ;;
        c) (( p > 0 ))     && t move-window -b -s "$w" -t "${vis[0]}" ;;
        f) (( p < n - 1 )) && t move-window -a -s "$w" -t "${vis[n - 1]}" ;;
      esac
      if [[ -n $para ]]; then
        t move-window -r -t "$s"
        marca "$s"
        antes=$p; visiveis
        (( p == antes )) && t display-message -d 900 "a aba já está $([[ $para == [ec] ]] && echo 'no começo' || echo 'no fim')"
      fi
      ini=; fim=
      (( p == 0 )) && ini=-
      (( p == n - 1 )) && fim=-
      titulo="aba $NOMEF ($((p + 1)) de $n)"
      # Teclas < > Home End (as letras e d c f já são de Dividir e Cor no menu; as setas ← → o menu usa).
      mov=("⇄ Mover ▾" m "run-shell \"$base\""
           "${ini}     ← Para a esquerda" "<"   "run-shell \"$base mover e\""
           "${fim}     → Para a direita"  ">"   "run-shell \"$base mover d\""
           "${ini}     ⇤ Para o começo"   Home  "run-shell \"$base mover c\""
           "${fim}     ⇥ Para o fim"      End   "run-shell \"$base mover f\"")
      bmov=("mover · $((p + 1)) de $n|←|Para a esquerda||${ini:-<}" "mover · $((p + 1)) de $n|→|Para a direita||${fim:->}"
            "mover · $((p + 1)) de $n|⇤|Para o começo||${ini:-Home}" "mover · $((p + 1)) de $n|⇥|Para o fim||${fim:-End}")
    fi
    if [[ $aberto == contexto ]]; then
      # Menu do botão direito na aba (20/11/2026, pedido do dono: "um menu ao clicar com o direito do mouse na aba,
      # com todas as opções juntas num drop down"): cor, mover, tamanho e as ações da aba num menu só, sem 2º menu
      # (só o ▦ Grupo…, que depende dos grupos que existem). A página (pwa/botoes.js) desenha como lista embaixo da
      # aba clicada. Teclas próprias, sem repetir: cores em maiúsculas (as minúsculas são das ações), tamanho M 1 2 E F.
      # "contexto e|d|c|f" = o mover já feito acima: não reabre nada.
      [[ -z $para ]] || exit 0
      [[ -z $jfixa ]] || exit 0
      args=() bt=()
      for c in "${PALETA_COR[@]}"; do
        IFS=: read -r cn _ ck ch <<< "$c"
        args+=("$cn" "$ck" "set -w -t $w @cor \"#$ch\"")
        bt+=("cor|#$ch|$cn||$ck")
      done
      btn contexto "aba $janela" "${bt[@]}" 'cor|◯|Padrão|sem cor|P' \
        "mover · $((p + 1)) de $n|←|Para a esquerda||${ini:-<}" "mover · $((p + 1)) de $n|→|Para a direita||${fim:->}" \
        "mover · $((p + 1)) de $n|⇤|Para o começo||${ini:-Home}" "mover · $((p + 1)) de $n|⇥|Para o fim||${fim:-End}" \
        'tamanho do painel|◧|Metade||M' 'tamanho do painel|▯|1/3 (estreito)||1' 'tamanho do painel|▭|2/3 (largo)||2' \
        'tamanho do painel|⊞|Igualar todos||E' 'tamanho do painel|⛶|Tela cheia / voltar||F' \
        'ações|✏️|Renomear…|⌥ R|r' 'ações|▦|Grupo…||g' 'ações|⫼|Dividir|escolhe a aba|d' 'ações|➕|Nova janela|shell aqui|n' \
        'ações|🖥️|Nova sessão…|servidor e nome|N' \
        "ações|fresh|Fresh|$ed_d|$ed_k" "ações|⌧|Fechar editor|$fe_d|$fe_k" \
        "codex|🔍|Codex…|$cx_d|$cx_k" \
        "ações|✕|Fechar shell|${pfixa:+aba fixa}${pfixa:-⌥ X · fica no servidor}|$([[ -n $pfixa ]] && echo - || echo x)" \
        "ações|⏻|Encerrar aba|$enc_d|$enc_k"
      menu_teclas \
        "${args[@]}" 'Padrão' P "set -wu -t $w @cor" \
        "${ini}← Para a esquerda" "<"  "run-shell \"$base contexto e\"" \
        "${fim}→ Para a direita"  ">"  "run-shell \"$base contexto d\"" \
        "${ini}⇤ Para o começo"   Home "run-shell \"$base contexto c\"" \
        "${fim}⇥ Para o fim"      End  "run-shell \"$base contexto f\"" \
        'Metade' M 'resize-pane -x 50%' '1/3 (estreito)' 1 'resize-pane -x 33%' '2/3 (largo)' 2 'resize-pane -x 67%' \
        'Igualar todos' E 'select-layout -E' 'Tela cheia / voltar' F 'resize-pane -Z' \
        "✏️ Renomear…" r "run-shell \"$lib/abas.sh renomear $sock $w $cliente\"" \
        "▦ Grupo…" g "run-shell \"$lib/abas.sh menu $sock $w $cliente\"" \
        "⫼ Dividir (escolher a aba)" d "run-shell \"$lib/botoes.sh abas $sock #{client_tty} #{session_name}\"" \
        "+ Nova janela (shell aqui)" n 'new-window -c "#{pane_current_path}"' \
        "🖥️ Nova sessão… (servidor e nome)" N "$nova" \
        "✎ Fresh (editor)" p "$ed_cmd" \
        "$([[ -n $fe_cmd ]] || echo -)⌧ Fechar editor" f "$fe_cmd" \
        "$([[ $cx_k == - ]] && echo -)🔍 Codex…" k "run-shell \"$base codex\"" \
        "#{?@pfixa,-,}✕ Fechar shell" x "$(pergunta "fechar este shell ($janela)?") ; confirm-before -p \"fechar este shell (#W)? y/n\" kill-pane" \
        "⏻ Encerrar aba" e "$enc_cmd"
      exit 0
    fi
    # Abas para trocar (o ⌥ Tab do navegador abre este menu nas abas sem menu próprio, como o Cmd+Tab):
    # a última usada primeiro — ⌥ Tab e soltar volta para ela —, depois as outras na ordem da barra;
    # teclas 1–9, e O e S para a omega e a sh no ⌥ Tab (as minúsculas são das ações).
    mabas=() bfix=() mfix=() k=0
    while IFS='|' read -r ultima j jn jc jf ja; do
      [[ $j == "$w" ]] && continue
      case $jn in
        # As fixas saíram da lista do ☰ menu (27/10/2026, pedido do dono: ficam na página inicial). Pelo ⌥ Tab
        # (CS_ATALHO=1, tmux.conf) a omega e a sh voltam, num grupo à parte no começo (27/10/2026, pedido do dono).
        # O grupo "OmegaShell" saiu dos botões (28/10/2026, pedido do dono: repete a página inicial); o 🧾 sh voltou
        # no mesmo dia (de uma sessão se vai rodar um ~/sh): só ele nos botões; o Ω omega fica só no menu em texto.
        omega|sh)
          [[ ${CS_ATALHO:-} == 1 ]] || continue
          # 12/11/2026 (pedido do dono: sem página inicial e sem botões do sh, só as sessões): o 🧾 sh saiu dos botões
          # (os ~/sh o Claude roda sozinho, Regra 17, e aparecem no Parlamento do Escritórios 3D; fica só no menu em
          # texto) e o Ω Sessões entrou no lugar: é por ele que se volta de uma aba à tela de Sessões.
          if [[ $jn == omega ]]; then jk=O ic=Ω d='sessões'; bfix+=("OmegaShell|$ic|Sessões|todas as sessões|$jk"); else jk=S ic=🧾 d='scripts ~/sh'; fi
          mfix+=("$ic $jn ($d)" "$jk" "select-window -t $j")
          continue ;;
        conselho) continue ;;
        *) [[ -n $jf ]] && continue
           (( k < 9 )) || continue
           jk=$((++k)); [[ $jc == *claude* ]] && ic=🤖 || ic=⌨️ ;;
      esac
      # A seção "abas" saiu dos botões (28/10/2026, pedido do dono: repete a barra do topo e a página inicial);
      # fica só no menu em texto do tmux.
      mabas+=("$ic ${ja//[\'\"\\\$#;]/}" "$jk" "select-window -t $j")
    done < <(t list-windows -t "$s" -F "#{window_last_flag}|#{window_id}|#{window_name}|#{pane_current_command}|#{@jfixa}|$NOMEF" | sort -t'|' -k1,1nr -s)
    mabas=("${mfix[@]}" "${mabas[@]}")
    (( ${#mabas[@]} )) && mabas+=("")
    btn painel "aba $janela" "${bfix[@]}" 'janela|🖥️|Nova sessão…|servidor e nome|N' \
      'janela|➕|Nova janela|shell aqui|n' 'janela|⫼|Dividir|escolhe a aba|d' \
      "janela|✏️|Renomear…|$([[ -n $jfixa ]] && echo 'aba fixa' || echo '⌥ R')|$([[ -n $jfixa ]] && echo - || echo r)" \
      "janela|✕|Fechar shell|${pfixa:+aba fixa}${pfixa:-⌥ X · fica no servidor}|$([[ -n $pfixa ]] && echo - || echo x)" \
      "janela|⏻|Encerrar aba|$enc_d|$enc_k" \
      "janela|fresh|Fresh|$ed_d|$ed_k" \
      "janela|⌧|Fechar editor|$fe_d|$fe_k" \
      "codex|🔍|Codex…|$cx_d|$cx_k" \
      'organizar|▦|Grupo…||g' "organizar|⇄|Mover|$([[ $aberto == mover ]] && echo 'aberto abaixo')|m" \
      'organizar|⇔|Tamanho…||t' \
      'ajuda|⌨️|Mostrar todos os comandos||h' \
      "${bmov[@]}"
    menu_teclas \
      "${mabas[@]}" \
      "🖥️ Nova sessão… (servidor e nome)" N "$nova" \
      "+ Nova janela (shell aqui)" n 'new-window -c "#{pane_current_path}"' \
      "⫼ Dividir (escolher a aba)" d "run-shell \"$lib/botoes.sh abas $sock #{client_tty} #{session_name}\"" \
      "#{?@jfixa,-,}✏️ Renomear…" r "run-shell \"$lib/abas.sh renomear $sock $w $cliente\"" \
      "#{?@pfixa,-,}✕ Fechar shell" x "$(pergunta "fechar este shell ($janela)?") ; confirm-before -p \"fechar este shell (#W)? y/n\" kill-pane" \
      "#{?@jfixa,-,}⏻ Encerrar aba" e "$enc_cmd" \
      "#{?@jfixa,-,}✎ Fresh (editor)" p "$ed_cmd" \
      "$([[ -n $fe_cmd ]] || echo -)⌧ Fechar editor" f "$fe_cmd" \
      "$([[ $cx_k == - ]] && echo -)🔍 Codex…" k "run-shell \"$base codex\"" \
      "" \
      "▦ Grupo…" g "run-shell \"$lib/abas.sh menu $sock $w $cliente\"" \
      "${mov[@]}" \
      "⇔ Tamanho…" t "run-shell \"$base tamanho\"" \
      "⌨️ Mostrar todos os comandos" h "run-shell \"$base atalhos\"" ;;
    # A cor saiu do ☰ menu (27/10/2026, pedido do dono): só pelo ⌥ C (e Ctrl-b C), na paleta de caixinhas.
  cs)
    # "☰ CloudShell" da barra: abre só a página inicial do navegador (27/10/2026, pedido do dono; até então era o
    # menu das janelas fixas, que agora ficam nos cartões da página inicial).
    cliente=${4:-}
    [[ $cliente =~ ^/dev/(pts/[0-9]+|ttys[0-9]+)$ ]] || exit 0
    "$lib/botoes.sh" inicio "$cliente" ;;
  juntar)
    # ⌥ G (27/10/2026, pedido do dono: "agrupar, escolhendo as sessões, visualmente parecido com a seleção de cor"):
    # cada aba é uma caixinha na cor dela; o clique marca/desmarca (✓) e o menu reabre no mesmo lugar, como o ⇄ Mover.
    cliente=${4:-} op=${5:-} alvo=${6:-}
    [[ $cliente =~ ^/dev/(pts/[0-9]+|ttys[0-9]+)$ ]] || exit 0
    [[ -z $op || $op == @(marca|limpa) ]] || exit 0
    eu="$lib/abas.sh"; base="$eu juntar $sock $w $cliente"
    sel=$(t show -v -t "$w" @juntar 2>/dev/null || true)
    case $op in
      marca) id_ok "$alvo" || exit 0
             if [[ ${sel:-|} == *"|$alvo|"* ]]; then sel=${sel/"|$alvo|"/|}; else sel=${sel:-|}$alvo'|'; fi ;;
      limpa) sel='|' ;;
      '')    [[ -n $sel && $sel != '|' ]] || sel="|$w|" ;;   # 1ª abertura: a aba ativa já vem marcada
    esac
    # Só as abas que existem e não são fixas.
    novo='|' itens=() bt=() k=0 n=0
    teclas=(1 2 3 4 5 6 7 8 9 A B C D E F G H I J K L M O P Q R S T U V W Y Z)
    while IFS='|' read -r j jn jc jg jf; do
      [[ -n $jf ]] && continue
      (( k < ${#teclas[@]} )) || break
      tk=${teclas[k]}; k=$((k + 1))
      # Sem @cor: a aba é preta (tmux.conf, 28/10/2026, pedido do dono: toda aba nasce preta até ganhar cor).
      pad='#000000'
      cor=${jc:-$pad}; [[ $cor =~ ^#[0-9a-fA-F]{6}$ ]] || cor=$pad
      if [[ $sel == *"|$j|"* ]]; then novo+="$j|"; n=$((n + 1)); marca='✓ marcada'; caixa='☑'
      else marca=${jg:+▦ $jg}; caixa='☐'; fi
      bt+=("abas|$cor|${jn//|/}|$marca|$tk")
      itens+=("$caixa ${jn//[\'\"\\\$#;]/}" "$tk" "run-shell \"$base marca $j\"")
    done < <(t list-windows -t "$s" -F "#{window_id}|$NOMEF|#{@cor}|#{@grupo}|#{@jfixa}")
    if [[ $novo == '|' ]]; then t set -u -t "$w" @juntar; else t set -t "$w" @juntar "$novo"; fi
    [[ -n $op ]] && sleep 0.2   # reaberto por um clique no próprio menu (ver o ⇄ Mover)
    tem=-; (( n )) && tem=
    itens+=("" "${tem}➕ Criar grupo com as $n marcadas…" n \
      "$(caixa_grupo)command-prompt -p 'nome do grupo:' \"set -t $w @juntar_nome \\\"%%%\\\" ; run-shell \\\"$eu juntar_ok $sock $w\\\"\"")
    bt+=("ações|➕|Criar grupo…|com as $n marcada$( (( n == 1 )) || echo s)|${tem:-n}")
    letras=(a b c d e f g h i) l=0
    while IFS= read -r g; do
      nome_ok "$g" || continue
      (( l < 9 )) || break
      itens+=("${tem}▦ Pôr as marcadas em $g" "${letras[l]}" "run-shell \"$eu juntar_por $sock $w $g\"")
      bt+=("ações|▦|Pôr em $g|as marcadas|${tem:-${letras[l]}}")
      l=$((l + 1))
    done < <(t list-windows -t "$s" -F '#{@grupo}' | awk 'NF && !v[$0]++')
    itens+=("" "✕ Limpar a seleção" x "run-shell \"$base limpa\"")
    bt+=("ações|✕|Limpar seleção||x")
    btn juntar "agrupar abas · $n marcada$( (( n == 1 )) || echo s)" "${bt[@]}"
    args=() i=0
    while (( i < ${#itens[@]} )); do
      if [[ -z ${itens[i]} ]]; then args+=(""); i=$((i + 1)); else args+=("${itens[i]}" "${itens[i+1]}" "${itens[i+2]}"); i=$((i + 3)); fi
    done
    menu_teclas "${args[@]}" ;;
  juntar_ok|juntar_por)
    sel=$(t show -v -t "$w" @juntar 2>/dev/null || true)
    if [[ $acao == juntar_ok ]]; then
      g=$(t show -v -t "$w" @juntar_nome 2>/dev/null || true); t set -u -t "$w" @juntar_nome
    else g=${4:-}; fi
    nome_ok "$g" || { t display-message "nome de grupo inválido (letras, números, _ . - e até 15)"; exit 0; }
    n=0
    IFS='|' read -ra ids <<< "$sel"
    for j in "${ids[@]}"; do
      id_ok "$j" || continue
      [[ -z $(t display -p -t "$j" '#{@jfixa}' 2>/dev/null) ]] || continue
      t set -w -t "$j" @grupo "$g" && n=$((n + 1))
    done
    t set -u -t "$w" @juntar
    arruma "$s"
    t display-message -d 1500 "grupo $g: $n aba(s)" ;;
  renomear)
    # ✏️ Renomear… (☰ menu, Ctrl-b , e botão direito) e ⌥ R (03/11/2026, pedido do dono: o nome era pedido na linha
    # do tmux, fora do painel, e o rename-window tirava o awlsrv-/bf- do nome — a aba perdia o logo do servidor, e
    # na aba de sessão o omega voltava o nome da sessão). Agora: campo ✎ no painel, já com o nome atual, junto com o
    # command-prompt (como o Novo grupo…); o que se digita vira o apelido @aba_nome e o nome da janela não muda.
    cliente=${4:-}
    [[ $cliente =~ ^/dev/(pts/[0-9]+|ttys[0-9]+)$ ]] || exit 0
    if [[ -n $(t display -p -t "$w" '#{@jfixa}') ]]; then t display-message "a aba $(t display -p -t "$w" '#W') é fixa: o nome não muda"; exit 0; fi
    atual=$(t display -p -t "$w" '#{?@aba_nome,#{@aba_nome},#{s/^(awlsrv|bf|mac|pdv)-//:window_name}}')
    if [[ -n $(t display -p -t "$w" '#{@omega_sid}') ]]; then
      btn renomear "renomear a sessão · digite o novo nome" "sessão|✎|${atual//|/}|letras, números, - e _ · troca no servidor da sessão|✎"
    else
      btn renomear "renomear a aba · digite o novo nome" "aba|✎|${atual//|/}|letras, números, _ . - e até 40 · vazio volta ao nome de origem|✎"
    fi
    t command-prompt -t "$cliente" -p 'novo nome da aba:' "set -w -t $w @renome \"%%%\" ; run-shell \"$lib/abas.sh renomeado $sock $w\"" ;;
  renomeado)
    # O command-prompt gravou o que foi digitado (%%%, aspas escapadas) em @renome: conferido aqui antes de ir para
    # a barra. awlsrv-/bf-/mac- digitado à mão sai (o logo do servidor já vem do nome da janela).
    # Aba de sessão (@omega_conta/@omega_sid, 03/11/2026, pedido do dono: a tela de Sessões e o Início mostravam o
    # nome velho): troca o nome da SESSÃO no servidor dela (omega renomear), e o nome da aba vem junto (bf-<novo>).
    # Aba comum: o apelido @aba_nome. Sem mensagem amarela do tmux no sucesso: a barra já mostra o nome novo.
    v=$(t show -wv -t "$w" @renome 2>/dev/null || true); t set -wu -t "$w" @renome
    [[ -z $(t display -p -t "$w" '#{@jfixa}') ]] || exit 0
    v=$(sed -E 's/^(awlsrv|bf|mac|pdv)-//' <<< "$v")
    conta=$(t display -p -t "$w" '#{@omega_conta}') sid=$(t display -p -t "$w" '#{@omega_sid}')
    if [[ -n $conta && $sid =~ ^\$[0-9]+$ ]]; then
      [[ -n $v ]] || exit 0
      if ! [[ $v =~ ^[A-Za-z0-9_-]{1,40}$ ]]; then t display-message "nome inválido para sessão (letras, números, - e _)"; exit 0; fi
      if erro=$(OMEGA_ABAS=1 TMUX="$sock,0,0" /usr/local/bin/omega renomear "$conta" "$sid" "$v" 2>&1 </dev/null); then
        t set -wu -t "$w" @aba_nome
      else
        t display-message "não renomeei: ${erro//[#]/}"
      fi
    elif [[ -z $v ]]; then
      t set -wu -t "$w" @aba_nome
    elif [[ $v =~ ^[A-Za-z0-9._-]{1,40}$ ]]; then
      t set -w -t "$w" @aba_nome "$v"
    else
      t display-message "nome inválido (letras, números, _ . - e até 40)"
    fi ;;
  menu)
    cliente=${4:-}
    [[ $cliente =~ ^/dev/(pts/[0-9]+|ttys[0-9]+)$ ]] || exit 0
    atual=$(t show -wv -t "$w" @grupo 2>/dev/null || true); nome_ok "$atual" || atual=
    r=$(t show -v -t "$s" @recolhidos 2>/dev/null || true)
    eu="$lib/abas.sh"
    itens=() k=0 bt=()
    # Grupos que já existem (menos o desta aba): 1–9 põem a aba nele.
    while IFS= read -r g; do
      nome_ok "$g" && [[ $g != "$atual" ]] || continue
      (( ++k <= 9 )) || break
      itens+=("Pôr no grupo $g" "$k" "set -w -t $w @grupo $g ; run-shell \"$eu arruma $sock $w\"")
      bt+=("pôr no grupo|▦|$g||$k")
    done < <(t list-windows -t "$s" -F '#{@grupo}' | awk 'NF && !v[$0]++')
    bt+=("pôr no grupo|➕|Novo grupo…||n")
    itens+=("Novo grupo…" n "$(caixa_grupo)command-prompt -p 'nome do grupo:' \"set -w -t $w @grupo \\\"%%%\\\" ; run-shell \\\"$eu grupo $sock $w\\\"\"")
    if [[ -n $atual ]]; then
      itens+=("" "" "")
      if [[ $r == *"|$atual|"* ]]; then itens+=("Expandir o grupo $atual" r "run-shell \"$eu recolher $sock $w\""); bt+=("grupo $atual|▾|Expandir||r")
      else itens+=("Recolher o grupo $atual" r "run-shell \"$eu recolher $sock $w\""); bt+=("grupo $atual|▸|Recolher||r"); fi
      itens+=("Tirar esta aba do grupo" t "set -wu -t $w @grupo ; run-shell \"$eu arruma $sock $w\"")
      bt+=("grupo $atual|⤴|Tirar esta aba||t")
    fi
    itens+=("" "" "" "Juntar as abas de cada grupo" j "run-shell \"$eu arruma $sock $w\"")
    bt+=("todos|🧲|Juntar as abas de cada grupo||j")
    # Apagar um grupo (26/10/2026, pedido do dono): as abas ficam, só saem do grupo; confirma com y.
    # Teclas a, b, c… (as outras letras do menu são n, r, t, j).
    primeiro=1 k=0 letras=(a b c d e f g h i)
    while IFS= read -r g; do
      nome_ok "$g" || continue
      (( primeiro )) && { itens+=("" "" ""); primeiro=0; }
      (( k < 9 )) || break
      itens+=("✕ Apagar o grupo $g" "${letras[k]}" "$(pergunta "apagar o grupo $g? as abas ficam abertas") ; confirm-before -p 'apagar o grupo $g? as abas ficam abertas (y/n)' { run-shell \"$eu apagar $sock $w $g\" }")
      bt+=("apagar|🗑|$g|as abas ficam|${letras[k]}")
      k=$((k + 1))
    done < <(t list-windows -t "$s" -F '#{@grupo}' | awk 'NF && !v[$0]++')
    # Linha vazia do display-menu é separador só com UM argumento: tira as chaves/comandos vazios.
    args=() i=0
    while (( i < ${#itens[@]} )); do
      if [[ -z ${itens[i]} ]]; then args+=(""); else args+=("${itens[i]}" "${itens[i+1]}" "${itens[i+2]}"); fi
      i=$((i + 3))
    done
    btn grupo "grupo da aba $(t display -p -t "$w" "$NOMEF")" "${bt[@]}"
    menu_teclas "${args[@]}" ;;
esac
exit 0
