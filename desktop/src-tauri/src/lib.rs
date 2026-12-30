//! App do OmegaShell para o Mac e o Windows (Tauri 2).
//!
//! É só uma janela: abre `omegashell.astralwavelabel.com` (a PWA de sempre, com login no LoginHUB) e não expõe
//! comando nenhum do sistema à página — sem `invoke_handler`, sem capability. O que o app acrescenta:
//!
//! - menu nativo com Editar (⌘X ⌘V ⌘A ⌘Z), Janela e App (⌘Q ⌘H). O ⌘C fica de fora do menu de propósito: quem
//!   decide é o `botoes.js` (copia só com texto selecionado; sem seleção o ⌘ não vira ^C no terminal);
//! - `window.__OMEGASHELL_APP`, posto antes de cada página: o `botoes.js` liga o mapa de atalhos ⌘ só quando existe;
//! - a janela não navega para fora do OmegaShell: o resto abre no navegador do Mac e janela solta é negada;
//! - no Mac (29/12/2026), o **centro local** (`centro.rs`): a janela abre o OmegaShell rodando no próprio Mac, e cada
//!   servidor é um ssh direto daqui. Um servidor fora do ar derruba só as abas dele. Sem o que o centro precisa
//!   (Homebrew), a janela explica e oferece o OmegaShell web; o menu Janela troca entre os dois.

#[cfg(target_os = "macos")]
mod centro;

#[cfg(target_os = "macos")]
use std::sync::{Arc, Mutex};
use std::sync::OnceLock;
#[cfg(target_os = "macos")]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
#[cfg(target_os = "macos")]
use tauri::{Manager, RunEvent, Wry};
use tauri::{webview::NewWindowResponse, AppHandle, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// Porta do centro local (só no Mac, quando ele subiu): a janela pode navegar para http://127.0.0.1:<ela>.
static PORTA_LOCAL: OnceLock<u16> = OnceLock::new();
const URL_WEB: &str = "https://omegashell.astralwavelabel.com/";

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
        // Centro local do Mac: só a porta que o app abriu.
        "http" if url.host_str() == Some("127.0.0.1") => {
            PORTA_LOCAL.get().is_some_and(|p| url.port() == Some(*p))
        }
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
    let local = MenuItem::with_id(app, "modo-local", "OmegaShell local (este Mac)", true, Some("CmdOrCtrl+Shift+L"))?;
    let web = MenuItem::with_id(app, "modo-web", "OmegaShell web (awlsrv)", true, Some("CmdOrCtrl+Shift+W"))?;
    let janela = Submenu::with_items(
        app,
        "Janela",
        true,
        &[
            &local,
            &web,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &editar, &janela])
}

/// Página local do app: sem âncora = OmegaShell web (como antes); `#local` = esperando o centro; `#erro=…` = o centro
/// não subiu (a página mostra o motivo e o botão do web).
fn criar_janela_principal(app: &tauri::App, pagina: &str) -> tauri::Result<()> {
    let navegador = app.handle().clone();
    let navegador_nova = app.handle().clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App(pagina.into()))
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

#[cfg(target_os = "macos")]
type CentroVivo = Arc<Mutex<Option<centro::Centro>>>;

/// Leva a janela principal a um endereço (o centro local ou o web).
#[cfg(target_os = "macos")]
fn ir_para(app: &AppHandle, url: &str) {
    if let (Some(j), Ok(u)) = (app.get_webview_window("main"), url::Url::parse(url)) {
        let _ = j.navigate(u);
    }
}

/// Sobe o centro local fora da thread da janela (instalar + ttyd levam até alguns segundos) e leva a janela a ele.
#[cfg(target_os = "macos")]
fn abrir_centro(app: AppHandle, vivo: CentroVivo) {
    std::thread::spawn(move || {
        if let Ok(g) = vivo.lock() {
            if let Some(c) = g.as_ref() {
                ir_para(&app, &c.url_entrada());
                return;
            }
        }
        let recursos = match app.path().resource_dir() {
            Ok(r) => r.join("centro"),
            Err(e) => return mostrar_erro(&app, &format!("sem a pasta de recursos do app: {e}")),
        };
        let versao = app.package_info().version.to_string();
        match centro::iniciar(&recursos, &versao) {
            Ok(c) => {
                let _ = PORTA_LOCAL.set(c.porta);
                let url = c.url_entrada();
                if let Ok(mut g) = vivo.lock() {
                    *g = Some(c);
                }
                ir_para(&app, &url);
            }
            Err(e) => mostrar_erro(&app, &e),
        }
    });
}

#[cfg(target_os = "macos")]
fn mostrar_erro(app: &AppHandle, msg: &str) {
    let mut u = match url::Url::parse("tauri://localhost/index.html") {
        Ok(u) => u,
        Err(_) => return,
    };
    u.set_fragment(Some(&format!("erro={}", url::form_urlencoded::byte_serialize(msg.as_bytes()).collect::<String>())));
    ir_para(app, u.as_str());
}

pub fn run() {
    #[cfg(target_os = "macos")]
    let vivo: CentroVivo = Arc::new(Mutex::new(None));
    #[cfg(target_os = "macos")]
    let vivo_setup = vivo.clone();
    #[cfg(target_os = "macos")]
    let vivo_menu = vivo.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            // Windows: sem barra de menu, o WebView2 já trata copiar e colar e o Ctrl fica para o terminal.
            #[cfg(target_os = "macos")]
            {
                app.set_menu(criar_menu(app.handle())?)?;
                criar_janela_principal(app, "index.html#local")?;
                abrir_centro(app.handle().clone(), vivo_setup.clone());
            }
            #[cfg(not(target_os = "macos"))]
            criar_janela_principal(app, "index.html")?;
            Ok(())
        });
    #[cfg(target_os = "macos")]
    let app = app.on_menu_event(move |app, ev| match ev.id().as_ref() {
        "modo-local" => abrir_centro(app.clone(), vivo_menu.clone()),
        "modo-web" => ir_para(app, URL_WEB),
        _ => {}
    });
    let app = app.build(tauri::generate_context!()).expect("erro ao iniciar o app OmegaShell");
    app.run(move |_app, ev| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Exit = ev {
            if let Ok(g) = vivo.lock() {
                if let Some(c) = g.as_ref() {
                    c.parar();
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = ev;
    });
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
        // Centro local: só com a porta que o app abriu (nenhuma, nos testes).
        assert!(!pode("http://127.0.0.1:8080/"));
        assert!(!pode("https://omegashell.astralwavelabel.com.golpe.com/"));
        assert!(!pode("http://omegashell.astralwavelabel.com/"));
        assert!(!pode("https://loginhub.astralwavelabel.com/cofre"));
        assert!(!pode("https://accounts.google.com/o/oauth2"));
        assert!(!pode("file:///etc/passwd"));
        assert!(!pode("javascript:alert(1)"));
    }
}
