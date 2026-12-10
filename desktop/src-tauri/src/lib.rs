//! App do OmegaShell para o Mac e o Windows (Tauri 2).
//!
//! É só uma janela: abre `omegashell.astralwavelabel.com` (a PWA de sempre, com login no LoginHUB) e não expõe
//! comando nenhum do sistema à página — sem `invoke_handler`, sem capability. O que o app acrescenta:
//!
//! - menu nativo com Editar (⌘X ⌘V ⌘A ⌘Z), Janela e App (⌘Q ⌘H). O ⌘C fica de fora do menu de propósito: quem
//!   decide é o `botoes.js` (copia só com texto selecionado; sem seleção o ⌘ não vira ^C no terminal);
//! - `window.__OMEGASHELL_APP`, posto antes de cada página: o `botoes.js` liga o mapa de atalhos ⌘ só quando existe;
//! - a janela não navega para fora do OmegaShell: o resto abre no navegador do Mac e janela solta é negada.

#[cfg(target_os = "macos")]
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
#[cfg(target_os = "macos")]
use tauri::Wry;
use tauri::{webview::NewWindowResponse, AppHandle, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const HOST_SISTEMA: &str = "omegashell.astralwavelabel.com";
/// Só no Mac: no Windows o Ctrl é do terminal, então o mapa de atalhos ⌘ do `botoes.js` fica desligado.
#[cfg(target_os = "macos")]
const MARCA_DO_APP: &str = "window.__OMEGASHELL_APP = 'tauri-mac';";
#[cfg(not(target_os = "macos"))]
const MARCA_DO_APP: &str = "";

/// Página local (desktop/fallback) ou o próprio OmegaShell: o resto não abre dentro da janela.
fn navegacao_permitida(url: &url::Url) -> bool {
    match url.scheme() {
        "https" => url.host_str() == Some(HOST_SISTEMA),
        // Página local do app: tauri://localhost (macOS/Linux) e http://tauri.localhost (Windows).
        "tauri" => url.host_str() == Some("localhost"),
        "http" => url.host_str() == Some("tauri.localhost"),
        "about" | "blob" | "data" => true,
        _ => false,
    }
}

/// Endereço de verdade vai para o navegador do Mac; o que não é web (file:, javascript:…) é descartado.
fn abrir_fora(app: &AppHandle, url: &url::Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto" | "tel") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

#[cfg(target_os = "macos")]
fn criar_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let app_menu = Submenu::with_items(
        app,
        "OmegaShell",
        true,
        &[
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    // Sem Copiar: o ⌘C é do botoes.js (ver o comentário do módulo).
    let editar = Submenu::with_items(
        app,
        "Editar",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    // Sem Recarregar nem Buscar próximo: o ⌘R e o ⌘G são do OmegaShell (renomear e agrupar abas).
    let janela = Submenu::with_items(
        app,
        "Janela",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &editar, &janela])
}

fn criar_janela_principal(app: &tauri::App) -> tauri::Result<()> {
    let navegador = app.handle().clone();
    let navegador_nova = app.handle().clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("OmegaShell")
        .inner_size(1360.0, 860.0)
        .min_inner_size(900.0, 600.0)
        .initialization_script(MARCA_DO_APP)
        .on_navigation(move |url| {
            if navegacao_permitida(url) {
                return true;
            }
            abrir_fora(&navegador, url);
            false
        })
        .on_new_window(move |url, _recursos| {
            // `target=_blank` e `window.open`: nada de janela solta com o OmegaShell dentro.
            abrir_fora(&navegador_nova, &url);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Windows: sem barra de menu, o WebView2 já trata copiar e colar e o Ctrl fica para o terminal.
            #[cfg(target_os = "macos")]
            app.set_menu(criar_menu(app.handle())?)?;
            criar_janela_principal(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o app OmegaShell");
}

#[cfg(test)]
mod testes {
    use super::navegacao_permitida;

    fn pode(u: &str) -> bool {
        navegacao_permitida(&url::Url::parse(u).unwrap())
    }

    #[test]
    fn so_o_omegashell_e_a_pagina_local_abrem_na_janela() {
        assert!(pode("https://omegashell.astralwavelabel.com/"));
        assert!(pode("https://omegashell.astralwavelabel.com/login?x=1"));
        assert!(pode("tauri://localhost/index.html"));
        assert!(pode("http://tauri.localhost/index.html"));
        assert!(!pode("https://omegashell.astralwavelabel.com.golpe.com/"));
        assert!(!pode("http://omegashell.astralwavelabel.com/"));
        assert!(!pode("https://loginhub.astralwavelabel.com/cofre"));
        assert!(!pode("https://accounts.google.com/o/oauth2"));
        assert!(!pode("file:///etc/passwd"));
        assert!(!pode("javascript:alert(1)"));
    }
}
