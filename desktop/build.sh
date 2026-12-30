#!/usr/bin/env bash
# Gera o app do OmegaShell para o Mac (Tauri 2, sem node: só Rust e o cargo-tauri), no molde do
# sul-alimentos/desktop/build.sh. Compila no próprio Mac por ssh e traz o .dmg universal (Intel + Apple).
#
#   desktop/build.sh --testar   # gera os ícones (1ª vez) e roda os testes do Rust no Mac
#   desktop/build.sh --mac      # testa e gera o .dmg universal em $DESTINO
#
# Pré-requisitos no Mac: Rust (rustup) e `cargo install tauri-cli --version '^2' --locked`
# (~/sh/omegashell-mac-preparar-noite.sh confere). O .app sai com assinatura ad-hoc (signingIdentity "-"): sem
# Developer ID o macOS avisa na 1ª abertura; ~/sh/omegashell-mac-instalar.sh tira a quarentena e assina.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)
MAC=${MAC_SSH:-mac}
DESTINO=${DESTINO:-$AQUI/instaladores}
REMOTO='~/omegashell-desktop-build'
VERSAO=$(sed -n 's/^version = "\(.*\)"/\1/p' "$AQUI/src-tauri/Cargo.toml" | head -1)
PREPARA='export PATH=$HOME/.cargo/bin:/usr/local/bin:/opt/homebrew/bin:$PATH'

modo=${1:-}
[ "$modo" = "--testar" ] || [ "$modo" = "--mac" ] || { echo "uso: $0 --testar | --mac"; exit 2; }

# Centro local do Mac (29/12/2026): o app leva dentro os mesmos host/, PWA e omega do OmegaShell web (centro/recursos,
# gerado aqui a partir das fontes do awlsrv; fora do git).
echo "▶ juntando os recursos do centro local"
"$AQUI/centro/juntar.sh"

echo "▶ enviando o código para $MAC"
ssh "$MAC" "rm -rf $REMOTO && mkdir -p $REMOTO"
tar -C "$AQUI" --exclude=src-tauri/target --exclude=src-tauri/gen -cf - . | ssh "$MAC" "tar -C $REMOTO -xf -"

echo "▶ ícones (se faltar o icon.icns) e testes do Rust"
ssh "$MAC" "$PREPARA; cd $REMOTO \
  && { [ -f src-tauri/icons/icon.icns ] || cargo tauri icon src-tauri/icons/fonte-1024.png -o src-tauri/icons; } \
  && cd src-tauri && cargo test"
# Os ícones gerados voltam para o repositório (são código-fonte do app).
ssh "$MAC" "tar -C $REMOTO/src-tauri -cf - icons" | tar -C "$AQUI/src-tauri" -xf -
[ "$modo" = "--testar" ] && { echo "✔ testes ok"; exit 0; }

echo "▶ macOS universal (.dmg)"
ssh "$MAC" "$PREPARA; cd $REMOTO \
  && rustup target add x86_64-apple-darwin aarch64-apple-darwin >/dev/null \
  && caffeinate -dimsu cargo tauri build --target universal-apple-darwin --bundles dmg"
mkdir -p "$DESTINO"
ssh "$MAC" "cat $REMOTO/src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg" > "$DESTINO/omegashell-$VERSAO-macos-universal.dmg"
chmod 644 "$DESTINO/omegashell-$VERSAO-macos-universal.dmg"
echo "  ✔ $DESTINO/omegashell-$VERSAO-macos-universal.dmg ($(du -h "$DESTINO/omegashell-$VERSAO-macos-universal.dmg" | cut -f1))"
