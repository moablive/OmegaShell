//! Centro LOCAL do OmegaShell no Mac (29/12/2026, pedido do dono: "se um servidor cair deve cair só as sessões daquele
//! servidor e não de tudo").
//!
//! Antes a janela só abria `omegashell.astralwavelabel.com`, e tudo (página, login, tmux das abas, ssh para os outros
//! servidores) passava pelo awlsrv: ele fora do ar levava o bf, o PDV e o Mac junto. Agora o app faz no próprio Mac o
//! papel do container do awlsrv:
//!
//! - `centro/mac/instalar.sh` copia, de dentro do app, os mesmos arquivos do OmegaShell web (host/ do tmux, a PWA e
//!   o omega do servidor) para `~/.local/share/omegashell/centro`, com os caminhos do Mac;
//! - um `ttyd` local, num socket Unix numa pasta só do usuário (nada de porta TCP), abre `bin/entrar`, que anexa a
//!   sessão tmux `cs-1` do servidor tmux "cloudshell" do Mac. O omega dela roda com `OMEGA_CENTRO=mac`: cada servidor
//!   (awlsrv, bf, PDV) é um ssh direto do Mac, e cada aba de sessão é o ssh dela;
//! - este módulo é o nginx: serve a PWA, injeta no `</head>` do ttyd o mesmo trecho do nginx.conf e repassa o
//!   WebSocket do terminal. Só em 127.0.0.1, e só para quem tem o token que o app pôs na própria janela (cookie
//!   HttpOnly + SameSite=Strict); o Host tem de ser o 127.0.0.1:porta (DNS rebinding) e a Origin do WebSocket também
//!   (outro site aberto no navegador não alcança o terminal).
//!
//! Precisa do Homebrew com bash 5, ttyd, tmux, jq, flock e as ferramentas GNU (coreutils, gnu-sed, findutils, grep):
//! sem elas o app avisa e oferece o OmegaShell web.

use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const COOKIE: &str = "omegashell_local";
const LIMITE_CABECALHO: usize = 32 * 1024;

/// O centro rodando: a porta do servidor local e o token que a janela recebe.
pub struct Centro {
    pub porta: u16,
    pub token: String,
    ttyd: Arc<Mutex<Option<Child>>>,
}

impl Centro {
    /// Endereço que a janela abre: grava o cookie e volta para a página principal.
    pub fn url_entrada(&self) -> String {
        format!("http://127.0.0.1:{}/_centro/entrar?k={}", self.porta, self.token)
    }

    /// Ao sair do app: o ttyd sai junto. O tmux do centro fica (como no awlsrv): reabrir o app volta às mesmas abas.
    pub fn parar(&self) {
        if let Ok(mut g) = self.ttyd.lock() {
            if let Some(mut c) = g.take() {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
    }
}

/// Onde o Homebrew está (Apple Silicon ou Intel).
fn prefixo_brew() -> Option<PathBuf> {
    ["/opt/homebrew", "/usr/local"]
        .iter()
        .map(PathBuf::from)
        .find(|p| p.join("bin/brew").exists())
}

/// PATH do centro: bin do centro, as ferramentas GNU sem o prefixo g (o omega e o host/ são do Linux), o Homebrew,
/// o sistema e o ~/.local/bin (claude).
fn path_do_centro(brew: &Path, centro: &Path, casa: &Path) -> String {
    let mut p: Vec<String> = vec![centro.join("bin").display().to_string()];
    for f in ["coreutils", "gnu-sed", "findutils", "grep"] {
        p.push(brew.join("opt").join(f).join("libexec/gnubin").display().to_string());
    }
    p.push(brew.join("bin").display().to_string());
    p.push(brew.join("sbin").display().to_string());
    for s in ["/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
        p.push(s.to_string());
    }
    p.push(casa.join(".local/bin").display().to_string());
    p.join(":")
}

/// O que falta instalar, na forma do `brew install`.
fn faltando(brew: &Path) -> Vec<&'static str> {
    let mut f = Vec::new();
    for (pacote, caminho) in [
        ("bash", "bin/bash"),
        ("ttyd", "bin/ttyd"),
        ("tmux", "bin/tmux"),
        ("jq", "bin/jq"),
        ("flock", "bin/flock"),
        ("coreutils", "opt/coreutils/libexec/gnubin/stat"),
        ("gnu-sed", "opt/gnu-sed/libexec/gnubin/sed"),
        ("findutils", "opt/findutils/libexec/gnubin/find"),
        ("grep", "opt/grep/libexec/gnubin/grep"),
    ] {
        if !brew.join(caminho).exists() {
            f.push(pacote);
        }
    }
    f
}

fn token_novo() -> io::Result<String> {
    let mut b = [0u8; 32];
    fs::File::open("/dev/urandom")?.read_exact(&mut b)?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// Pasta só do usuário (700), criada se faltar.
fn pasta_privada(p: &Path) -> io::Result<()> {
    fs::create_dir_all(p)?;
    fs::set_permissions(p, fs::Permissions::from_mode(0o700))
}

/// Instala os arquivos, sobe o ttyd e o servidor local. Erro = texto para a pessoa (a janela mostra e oferece o web).
pub fn iniciar(recursos: &Path, versao: &str) -> Result<Centro, String> {
    let casa = std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or("sem HOME")?;
    let brew = prefixo_brew().ok_or("Homebrew não encontrado (https://brew.sh)")?;
    let falta = faltando(&brew);
    if !falta.is_empty() {
        return Err(format!(
            "faltam programas do Homebrew para o modo local: brew install {}",
            falta.join(" ")
        ));
    }
    let centro = casa.join(".local/share/omegashell/centro");
    let run = casa.join(".cache/omegashell");
    pasta_privada(&run).map_err(|e| format!("não criei {}: {e}", run.display()))?;
    let path = path_do_centro(&brew, &centro, &casa);

    // 1) Arquivos do centro (só refaz quando a versão ou os recursos mudam).
    let saida = Command::new(brew.join("bin/bash"))
        .arg(recursos.join("mac/instalar.sh"))
        .arg(recursos)
        .arg(&centro)
        .arg(versao)
        .env("PATH", &path)
        .output()
        .map_err(|e| format!("não rodei o instalar.sh: {e}"))?;
    if !saida.status.success() {
        return Err(format!(
            "instalar.sh falhou: {}",
            String::from_utf8_lossy(&saida.stderr).trim()
        ));
    }

    // 2) ttyd no socket Unix.
    let sock = run.join("ttyd.sock");
    let ttyd = Arc::new(Mutex::new(Some(subir_ttyd(&brew, &centro, &run, &sock, &path, &casa)?)));
    vigiar_ttyd(ttyd.clone(), brew.clone(), centro.clone(), run.clone(), sock.clone(), path, casa);

    // 3) Servidor local.
    let ouvinte = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("sem porta local: {e}"))?;
    let porta = ouvinte.local_addr().map_err(|e| e.to_string())?.port();
    let token = token_novo().map_err(|e| format!("sem token: {e}"))?;
    let ctx = Arc::new(Contexto {
        porta,
        token: token.clone(),
        pwa: centro.join("pwa"),
        sock,
        log: Mutex::new(
            fs::OpenOptions::new().create(true).append(true).open(run.join("centro.log")).ok(),
        ),
    });
    thread::Builder::new()
        .name("centro-http".into())
        .spawn(move || {
            for conexao in ouvinte.incoming().flatten() {
                let ctx = ctx.clone();
                let _ = thread::Builder::new().spawn(move || {
                    let _ = atender(conexao, &ctx);
                });
            }
        })
        .map_err(|e| e.to_string())?;

    // Endereço de entrada num arquivo só do usuário (600, numa pasta 700): o mesmo usuário já alcança o tmux do centro
    // pelo socket dele, então isto não abre nada novo; serve para abrir o centro de fora da janela e para os testes.
    let entrada = run.join("entrada.url");
    let _ = fs::write(&entrada, format!("http://127.0.0.1:{porta}/_centro/entrar?k={token}\n"));
    let _ = fs::set_permissions(&entrada, fs::Permissions::from_mode(0o600));
    Ok(Centro { porta, token, ttyd })
}

fn subir_ttyd(brew: &Path, centro: &Path, run: &Path, sock: &Path, path: &str, casa: &Path) -> Result<Child, String> {
    let _ = fs::remove_file(sock);
    let log = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(run.join("ttyd.log"))
        .map_err(|e| format!("sem log do ttyd: {e}"))?;
    let log2 = log.try_clone().map_err(|e| e.to_string())?;
    // As mesmas opções do entrypoint.sh do container (fonte, tema, Option+clique seleciona).
    let filho = Command::new(brew.join("bin/ttyd"))
        .arg("--interface").arg(sock)
        .args(["--writable", "--check-origin", "--url-arg", "--ping-interval", "25"])
        .args(["-t", "titleFixed=OmegaShell", "-t", "fontSize=15", "-t", "macOptionClickForcesSelection=true"])
        .args(["-t", r#"fontFamily="\"CloudShell Nerd\", JetBrains Mono, Menlo, Consolas, monospace""#])
        .args(["-t", r##"theme={"background":"#0b0b14","foreground":"#e6e6f0","cursor":"#b388ff"}"##])
        .arg(centro.join("bin/entrar"))
        .current_dir(casa)
        .env("PATH", path)
        .env("LANG", "en_US.UTF-8")
        .env("LC_CTYPE", "en_US.UTF-8")
        .env("SHELL", "/bin/zsh")
        .env("OMEGA_CENTRO", "mac")
        .stdin(Stdio::null())
        .stdout(log)
        .stderr(log2)
        .spawn()
        .map_err(|e| format!("não subi o ttyd: {e}"))?;
    // Espera o socket aparecer (até 5 s).
    let ate = Instant::now() + Duration::from_secs(5);
    while Instant::now() < ate {
        if UnixStream::connect(sock).is_ok() {
            let _ = fs::set_permissions(sock, fs::Permissions::from_mode(0o600));
            return Ok(filho);
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(format!("o ttyd não abriu o socket (veja {})", run.join("ttyd.log").display()))
}

/// ttyd que morreu volta sozinho (a página reconecta como numa queda de rede).
fn vigiar_ttyd(
    ttyd: Arc<Mutex<Option<Child>>>,
    brew: PathBuf,
    centro: PathBuf,
    run: PathBuf,
    sock: PathBuf,
    path: String,
    casa: PathBuf,
) {
    let _ = thread::Builder::new().name("centro-ttyd".into()).spawn(move || loop {
        thread::sleep(Duration::from_secs(2));
        let mut g = match ttyd.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let morreu = match g.as_mut() {
            None => return, // parar() levou o ttyd: o app está saindo
            Some(c) => matches!(c.try_wait(), Ok(Some(_))),
        };
        if morreu {
            if let Ok(novo) = subir_ttyd(&brew, &centro, &run, &sock, &path, &casa) {
                *g = Some(novo);
            }
        }
    });
}

struct Contexto {
    porta: u16,
    token: String,
    pwa: PathBuf,
    sock: PathBuf,
    /// ~/.cache/omegashell/centro.log: método, caminho (sem a query, que leva o token) e o que aconteceu.
    log: Mutex<Option<fs::File>>,
}

impl Contexto {
    fn registra(&self, metodo: &str, caminho: &str, nota: &str) {
        if let Ok(mut g) = self.log.lock() {
            if let Some(f) = g.as_mut() {
                let t = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let _ = writeln!(f, "{t} {metodo} {caminho} {nota}");
            }
        }
    }
}

struct Pedido {
    metodo: String,
    caminho: String,
    query: String,
    versao: String,
    cabecalhos: Vec<(String, String)>,
    /// Bytes que vieram depois do cabeçalho (início do corpo ou do WebSocket).
    resto: Vec<u8>,
}

impl Pedido {
    fn cab(&self, nome: &str) -> Option<&str> {
        self.cabecalhos
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(nome))
            .map(|(_, v)| v.as_str())
    }
}

fn ler_pedido(s: &mut TcpStream) -> io::Result<Option<Pedido>> {
    let mut buf = Vec::with_capacity(4096);
    let mut pedaco = [0u8; 4096];
    let fim = loop {
        let n = s.read(&mut pedaco)?;
        if n == 0 {
            return Ok(None);
        }
        buf.extend_from_slice(&pedaco[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        if buf.len() > LIMITE_CABECALHO {
            return Ok(None);
        }
    };
    let cabeca = String::from_utf8_lossy(&buf[..fim]).to_string();
    let resto = buf[fim + 4..].to_vec();
    let mut linhas = cabeca.split("\r\n");
    let primeira = linhas.next().unwrap_or_default();
    let mut partes = primeira.split(' ');
    let metodo = partes.next().unwrap_or_default().to_string();
    let alvo = partes.next().unwrap_or_default().to_string();
    let versao = partes.next().unwrap_or("HTTP/1.1").to_string();
    let (caminho, query) = match alvo.split_once('?') {
        Some((c, q)) => (c.to_string(), q.to_string()),
        None => (alvo, String::new()),
    };
    let cabecalhos = linhas
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .collect();
    Ok(Some(Pedido { metodo, caminho, query, versao, cabecalhos, resto }))
}

fn parametros(q: &str) -> HashMap<String, String> {
    q.split('&')
        .filter_map(|p| p.split_once('=').or(Some((p, ""))))
        .filter(|(k, _)| !k.is_empty())
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

fn cookie(p: &Pedido, nome: &str) -> Option<String> {
    p.cab("cookie")?
        .split(';')
        .filter_map(|c| c.trim().split_once('='))
        .find(|(k, _)| *k == nome)
        .map(|(_, v)| v.to_string())
}

/// Comparação sem atalho (o tempo não diz quantos caracteres do token bateram).
fn iguais(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn responder(s: &mut TcpStream, status: &str, tipo: &str, extra: &[(&str, &str)], corpo: &[u8]) -> io::Result<()> {
    let mut r = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {tipo}\r\nContent-Length: {}\r\nCache-Control: no-store\r\n\
         X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n",
        corpo.len()
    );
    for (k, v) in extra {
        r.push_str(&format!("{k}: {v}\r\n"));
    }
    r.push_str("\r\n");
    s.write_all(r.as_bytes())?;
    s.write_all(corpo)?;
    s.flush()
}

fn texto(s: &mut TcpStream, status: &str, msg: &str) -> io::Result<()> {
    responder(s, status, "text/plain; charset=utf-8", &[], msg.as_bytes())
}

/// Arquivos públicos da PWA: os mesmos que o nginx serve de /srv/pwa (sem o sw.js).
fn arquivo_da_pwa(caminho: &str) -> Option<&str> {
    let c = caminho.strip_prefix('/')?;
    let ok_nome = |n: &str| !n.is_empty() && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    let fixos = [
        "manifest.webmanifest", "botoes.js", "inicio.js", "sessoes.js", "divisao.js", "logos.js", "rede.js", "voz.js",
    ];
    if fixos.contains(&c) {
        return Some(c);
    }
    if let Some(r) = c.strip_prefix("servidores/") {
        let (n, ext) = r.rsplit_once('.')?;
        return (ok_nome(n) && (ext == "png" || ext == "svg")).then_some(c);
    }
    if let Some(r) = c.strip_prefix("fontes/") {
        let (n, ext) = r.rsplit_once('.')?;
        let nome_ok = n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
        return (nome_ok && !n.is_empty() && (ext == "woff2" || ext == "txt")).then_some(c);
    }
    let (n, ext) = c.rsplit_once('.')?;
    (!c.contains('/') && ok_nome(n) && (ext == "png" || ext == "svg")).then_some(c)
}

fn tipo_de(nome: &str) -> &'static str {
    match nome.rsplit_once('.').map(|x| x.1) {
        Some("js") => "application/javascript; charset=utf-8",
        Some("webmanifest") => "application/manifest+json",
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        Some("woff2") => "font/woff2",
        _ => "text/plain; charset=utf-8",
    }
}

fn atender(mut s: TcpStream, ctx: &Contexto) -> io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(30)))?;
    let Some(p) = ler_pedido(&mut s)? else { return Ok(()) };
    let r = rotear(&mut s, &p, ctx);
    ctx.registra(&p.metodo, &p.caminho, match &r {
        Ok(n) => n,
        Err(_) => "erro de E/S",
    });
    r.map(|_| ())
}

/// Atende um pedido e diz, para o log, o que fez.
fn rotear(s: &mut TcpStream, p: &Pedido, ctx: &Contexto) -> io::Result<&'static str> {
    // Resposta + a nota do log.
    macro_rules! fim {
        ($r:expr, $nota:expr) => {{
            $r?;
            return Ok($nota);
        }};
    }
    // DNS rebinding: só o próprio endereço.
    let host_ok = p.cab("host").is_some_and(|h| h == format!("127.0.0.1:{}", ctx.porta));
    if !host_ok {
        fim!(texto(s, "421 Misdirected Request", "host recusado"), "421 host recusado");
    }
    let q = parametros(&p.query);
    if p.caminho == "/_centro/entrar" {
        let ok = q.get("k").is_some_and(|k| iguais(k, &ctx.token));
        if !ok {
            fim!(texto(s, "403 Forbidden", "token recusado"), "403 token recusado");
        }
        let c = format!("{COOKIE}={}; Path=/; HttpOnly; SameSite=Strict", ctx.token);
        // Página que leva a "/" (e não um 302): a navegação que veio do tauri:// é de outra origem, e o WebKit não manda
        // cookie SameSite=Strict no redirecionamento dela. Saindo daqui, o pedido seguinte já é da própria origem.
        let html = b"<!doctype html><meta charset=utf-8><body style=\"background:#0b0b14\"><script>location.replace('/')</script>";
        fim!(responder(s, "200 OK", "text/html; charset=utf-8", &[("Set-Cookie", &c)], html), "200 entrou");
    }
    let autorizado = cookie(p, COOKIE).is_some_and(|c| iguais(&c, &ctx.token));
    if !autorizado {
        fim!(texto(s, "403 Forbidden", "OmegaShell local: abra pelo app"), "403 sem cookie");
    }
    let upgrade = p.cab("upgrade").is_some_and(|u| u.eq_ignore_ascii_case("websocket"));
    if upgrade {
        if p.caminho != "/ws" {
            fim!(texto(s, "404 Not Found", ""), "404 websocket fora do /ws");
        }
        let origem_ok = p.cab("origin").is_some_and(|o| o == format!("http://127.0.0.1:{}", ctx.porta));
        if !origem_ok {
            fim!(texto(s, "403 Forbidden", "origem recusada"), "403 origem recusada");
        }
        s.set_read_timeout(None)?;
        ctx.registra(&p.metodo, &p.caminho, "websocket aberto");
        fim!(websocket(s.try_clone()?, p, &q, ctx), "websocket fechado");
    }
    if p.metodo != "GET" && p.metodo != "HEAD" {
        fim!(texto(s, "405 Method Not Allowed", ""), "405");
    }
    if let Some(nome) = arquivo_da_pwa(&p.caminho) {
        match fs::read(ctx.pwa.join(nome)) {
            Ok(b) => fim!(responder(s, "200 OK", tipo_de(nome), &[("X-Frame-Options", "DENY")], &b), "200 pwa"),
            Err(_) => fim!(texto(s, "404 Not Found", ""), "404 pwa"),
        }
    }
    match p.caminho.as_str() {
        // A página do ttyd com o trecho do nginx.conf no </head>. Os iframes da divisão da tela são a própria página.
        "/" => fim!(pagina(s.try_clone()?, ctx), "200 página"),
        "/token" => fim!(repassar_simples(s.try_clone()?, ctx, "/token"), "200 token do ttyd"),
        // Voz e foto do LoginHUB só existem no OmegaShell web (moram no awlsrv).
        c if c.starts_with("/_cs/voz/") => fim!(
            responder(
                s,
                "503 Service Unavailable",
                "application/json; charset=utf-8",
                &[],
                "{\"erro\":\"a voz só funciona no OmegaShell web\"}".as_bytes(),
            ),
            "503 voz"
        ),
        _ => fim!(texto(s, "404 Not Found", ""), "404"),
    }
}

/// GET simples ao ttyd, resposta inteira (Connection: close). Devolve (status, tipo, corpo).
fn buscar_no_ttyd(ctx: &Contexto, caminho: &str) -> io::Result<(String, String, Vec<u8>)> {
    let mut u = UnixStream::connect(&ctx.sock)?;
    u.set_read_timeout(Some(Duration::from_secs(15)))?;
    let pedido = format!(
        "GET {caminho} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n",
        ctx.porta
    );
    u.write_all(pedido.as_bytes())?;
    let mut tudo = Vec::new();
    u.read_to_end(&mut tudo)?;
    let fim = tudo
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "resposta sem cabeçalho"))?;
    let cabeca = String::from_utf8_lossy(&tudo[..fim]).to_string();
    let mut corpo = tudo[fim + 4..].to_vec();
    let mut linhas = cabeca.split("\r\n");
    let status = linhas.next().unwrap_or_default().splitn(2, ' ').nth(1).unwrap_or("502 Bad Gateway").to_string();
    let mut tipo = "text/html; charset=utf-8".to_string();
    let mut chunked = false;
    for l in linhas {
        if let Some((k, v)) = l.split_once(':') {
            let v = v.trim();
            if k.eq_ignore_ascii_case("content-type") {
                tipo = v.to_string();
            } else if k.eq_ignore_ascii_case("transfer-encoding") && v.eq_ignore_ascii_case("chunked") {
                chunked = true;
            } else if k.eq_ignore_ascii_case("content-length") {
                if let Ok(n) = v.parse::<usize>() {
                    corpo.truncate(n);
                }
            }
        }
    }
    if chunked {
        corpo = desfaz_chunked(&corpo);
    }
    Ok((status, tipo, corpo))
}

fn desfaz_chunked(mut b: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    while let Some(i) = b.windows(2).position(|w| w == b"\r\n") {
        let tam = std::str::from_utf8(&b[..i])
            .ok()
            .and_then(|t| usize::from_str_radix(t.split(';').next().unwrap_or("").trim(), 16).ok())
            .unwrap_or(0);
        if tam == 0 || b.len() < i + 2 + tam {
            break;
        }
        out.extend_from_slice(&b[i + 2..i + 2 + tam]);
        b = &b[(i + 4 + tam).min(b.len())..];
    }
    out
}

fn pagina(mut s: TcpStream, ctx: &Contexto) -> io::Result<()> {
    let (status, tipo, corpo) = match buscar_no_ttyd(ctx, "/") {
        Ok(r) => r,
        Err(e) => return texto(&mut s, "502 Bad Gateway", &format!("ttyd local sem resposta: {e}")),
    };
    let injecao = fs::read_to_string(ctx.pwa.join("_injecao.html")).unwrap_or_else(|_| "</head>".into());
    let html = String::from_utf8_lossy(&corpo).replacen("</head>", &injecao, 1);
    responder(&mut s, &status, &tipo, &[("X-Frame-Options", "SAMEORIGIN")], html.as_bytes())
}

fn repassar_simples(mut s: TcpStream, ctx: &Contexto, caminho: &str) -> io::Result<()> {
    match buscar_no_ttyd(ctx, caminho) {
        Ok((status, tipo, corpo)) => responder(&mut s, &status, &tipo, &[], &corpo),
        Err(e) => texto(&mut s, "502 Bad Gateway", &format!("ttyd local sem resposta: {e}")),
    }
}

/// O mesmo que o `location = /ws` do nginx: os argumentos do ttyd vêm daqui (conta 1 do Mac fica no bin/entrar),
/// painel e aba só nos formatos de lá; o que o navegador pôs na query fora isso é descartado.
fn args_do_ws(q: &HashMap<String, String>) -> String {
    let painel = q
        .get("painel")
        .filter(|v| (1..=8).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()))
        .map(String::as_str)
        .unwrap_or("0");
    let aba = q
        .get("aba")
        .filter(|v| {
            v.as_str() == "n"
                || v.as_str() == "s"
                || ((1..=6).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_digit()))
        })
        .map(String::as_str)
        .unwrap_or("0");
    format!("arg={painel}&arg={aba}")
}

fn websocket(s: TcpStream, p: &Pedido, q: &HashMap<String, String>, ctx: &Contexto) -> io::Result<()> {
    let mut u = UnixStream::connect(&ctx.sock)?;
    let mut cabeca = format!("GET /ws?{} {}\r\n", args_do_ws(q), p.versao);
    for (k, v) in &p.cabecalhos {
        if k.eq_ignore_ascii_case("cookie") {
            continue; // o token não vai para o ttyd
        }
        cabeca.push_str(&format!("{k}: {v}\r\n"));
    }
    cabeca.push_str("\r\n");
    u.write_all(cabeca.as_bytes())?;
    if !p.resto.is_empty() {
        u.write_all(&p.resto)?;
    }
    let mut s2 = s.try_clone()?;
    let mut u2 = u.try_clone()?;
    let mut s1 = s;
    let mut u1 = u;
    let ida = thread::spawn(move || {
        let _ = io::copy(&mut s1, &mut u1);
        let _ = u1.shutdown(Shutdown::Write);
    });
    let _ = io::copy(&mut u2, &mut s2);
    let _ = s2.shutdown(Shutdown::Both);
    let _ = ida.join();
    Ok(())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn so_os_arquivos_da_pwa() {
        assert_eq!(arquivo_da_pwa("/sessoes.js"), Some("sessoes.js"));
        assert_eq!(arquivo_da_pwa("/servidores/awlsrv.png"), Some("servidores/awlsrv.png"));
        assert_eq!(arquivo_da_pwa("/favicon-192.png"), Some("favicon-192.png"));
        assert_eq!(
            arquivo_da_pwa("/fontes/JetBrainsMonoNerdFontMono-Bold.woff2"),
            Some("fontes/JetBrainsMonoNerdFontMono-Bold.woff2")
        );
        assert_eq!(arquivo_da_pwa("/sw.js"), None);
        assert_eq!(arquivo_da_pwa("/_injecao.html"), None);
        assert_eq!(arquivo_da_pwa("/../etc/passwd"), None);
        assert_eq!(arquivo_da_pwa("/servidores/../../x.png"), None);
        assert_eq!(arquivo_da_pwa("/fontes/../x.woff2"), None);
        assert_eq!(arquivo_da_pwa("/"), None);
    }

    #[test]
    fn args_do_ws_como_o_nginx() {
        let q = |s: &str| parametros(s);
        assert_eq!(args_do_ws(&q("")), "arg=0&arg=0");
        assert_eq!(args_do_ws(&q("painel=ab12&aba=3")), "arg=ab12&arg=3");
        assert_eq!(args_do_ws(&q("painel=x&aba=n")), "arg=x&arg=n");
        assert_eq!(args_do_ws(&q("painel=A;rm&aba=1234567")), "arg=0&arg=0");
        assert_eq!(args_do_ws(&q("arg=99&painel=p")), "arg=p&arg=0");
    }

    #[test]
    fn token_e_cookie() {
        assert!(iguais("abc", "abc"));
        assert!(!iguais("abc", "abd"));
        assert!(!iguais("abc", "abcd"));
        let t = token_novo().unwrap();
        assert_eq!(t.len(), 64);
    }

    #[test]
    fn chunked() {
        assert_eq!(desfaz_chunked(b"5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"), b"hello world");
    }
}
