# OmegaShell

**Gerenciador multi-IA para múltiplos servidores, no navegador.**

O OmegaShell junta num app só (PWA, instalável no computador e no celular) as sessões de IA e os terminais de
vários servidores: Claude, Gemini e shells comuns rodando em tmux no servidor principal, num segundo servidor e
num Mac, todos abertos e controlados de uma tela só. Nasceu para o meu dia a dia, que tem vários agentes de IA
trabalhando ao mesmo tempo em projetos diferentes, cada um numa máquina.

![Tela de Sessões](docs/img/sessoes.png)

O app abre direto na tela de Sessões: sem página inicial no caminho.

## O que ele faz

- **Sessões de todos os servidores numa tela.** Um bloco por servidor, com logo, estado da conexão e um cartão
  por sessão. Ao vivo: mostra quem está **trabalhando**, quem está **pronto** e quem está **esperando você**.
  O Claude e o Gemini são reconhecidos pela tela da sessão (não só pelo processo).
- **Nova sessão em dois cliques.** Escolhe o servidor, a IA (Claude, Gemini ou só o terminal) e o nome; a
  sessão abre numa aba própria, com o servidor no nome (`srv2-cliente-api`).
- **Scripts de manutenção com histórico.** Os scripts pendentes de cada servidor em lista, com dependência
  entre eles ("depois de x.sh"), execução em ordem (modo automático), saída em aba própria (verde = ok,
  vermelho = falhou) e arquivamento automático do que terminou bem.
- **Tudo em botões, no estilo do Cmd+Tab do Mac.** Segurar **⌥ Option + Tab** abre o painel da aba atual;
  Tab anda, soltar o ⌥ abre. **⌥ C** abre a paleta de cores da aba, **⌥ R** renomeia a aba (campo no painel, com o
  nome atual; o logo do servidor fica), **⌥ G** agrupa abas escolhendo em caixinhas e **⌥ K** abre as ações do
  Codex na aba do Claude (abaixo).
- **Revisão pelo Codex, de dentro da aba do Claude.** Numa aba de sessão do Claude o painel ganha **🔍 Codex…**
  (⌥ K): **🔍 revisar** (`/codex:review --background`, só leitura), **🥊 do contra**
  (`/codex:adversarial-review --background`), **📊 status** e **📄 resultado**. É o plugin oficial
  [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc) do Claude Code; o botão só **digita** o
  comando na caixa do Claude, como todo o resto — nenhum comando sai da página. Só aparece em aba de Claude
  (a opção `@omega_ia` que o omega grava), e precisa do `codex` instalado e do login da conta no próprio
  computador (`codex login --device-auth`). Revisão manda trecho do seu código à OpenAI: decida por projeto.
- **Estado vindo do próprio Claude, não da tela.** Um hook do Claude Code (`omega/omega-estado`) grava o estado
  de cada sessão (trabalhando, pedindo permissão, pergunta, pronto), a ferramenta em uso e os tokens gastos; o
  omega lê isso antes de olhar o terminal. Sessão pedindo permissão ganha **✅ Sim / ✖ Não** no cartão, sem abrir
  o terminal, e um aviso no Telegram. Arquivo editado pelo Claude abre no editor `fresh` da pasta do projeto, se
  houver um aberto. (Ideias do [agent-dashboard](https://github.com/bjornjee/agent-dashboard).)
- **Fecha uma sessão de IA sem perder trabalho.** Ao encerrar, o Claude recebe `/quit` e o servidor roda o
  fechamento da sessão (auditoria de segurança, commit e push do que ficou, aviso no Telegram).

| Scripts ~/sh |
|---|
| ![Scripts](docs/img/scripts.png) |

| ⌥ Tab numa aba do Claude | ⌥ C — cor da aba | ⌥ G — agrupar abas |
|---|---|---|
| ![⌥ Tab](docs/img/optab.png) | ![Paleta](docs/img/cor.png) | ![Agrupar](docs/img/grupo.png) |

## Como funciona

```
navegador (PWA)                         container cloudshell                     servidor(es)
┌───────────────────────┐   HTTPS   ┌──────────────────────────────┐   SSH    ┌─────────────────────────────┐
│ xterm.js (ttyd)       │──────────▶│ nginx ─ login (Vue + 2FA)     │─────────▶│ tmux por conta (abas)       │
│ botoes.js  inicio.js  │◀── OSC ───│ gateway Node/TS (sessão)      │  chave   │ omega: sessões, IA, scripts │
│ sessoes.js            │   7717    │ ttyd ─ ssh com comando fixo   │  restrita│ host/: abas.sh, botoes.sh   │
└───────────────────────┘           └──────────────────────────────┘          └──────────────┬──────────────┘
                                                                                             │ ssh
                                                                               srv2, mac (tmux + Claude/Gemini)
```

- **omega** (`omega/omega`, bash) é o gerenciador: lista as sessões tmux de todos os servidores (local, srv2
  pelo ssh, Mac pelo ssh), detecta Claude/Gemini e o estado de cada um, abre/renomeia/fecha sessões e roda os
  scripts `~/sh` com histórico. Funciona sozinho num terminal; dentro do CloudShell abre cada coisa numa aba.
- **CloudShell** (`cloudshell/`) é o terminal web: login com e-mail, senha e 2FA (TOTP) no LoginHUB, depois
  um terminal (ttyd + xterm.js) que entra por SSH com uma chave restrita a um comando — ela só abre a sessão
  tmux da conta, sem túnel nem shell solto.
- **Os botões são desenhados pelo navegador, mas quem manda é o terminal.** O omega e os menus do tmux
  escrevem uma sequência OSC 7717 (o menu em JSON, base64) no terminal; a página (`pwa/botoes.js`,
  `pwa/sessoes.js`) desenha os botões por cima. O clique só **digita** a tecla do item — o programa continua
  lendo do teclado como sempre, e o menu em texto continua valendo. Nenhum comando sai da página.
- A página recarrega sozinha quando sai versão nova dos scripts dela (ETag), sem derrubar as sessões tmux.

## Apps nativos (Mac e Windows)

Além da PWA, há um app de janela própria em **Rust** (Tauri 2, `desktop/`) que abre o OmegaShell hospedado e não
expõe nenhum comando do sistema à página. No Mac ele liga os atalhos ⌘ (⌘K, ⌘⇧], ⌘⇧[, ⌘⇧C, ⌘R, ⌘G, ⌘C); no Windows o
Ctrl continua do terminal. Instaladores no [release v0.1.0](https://github.com/moablive/OmegaShell/releases/tag/v0.1.0):
`.dmg` universal (Intel e Apple Silicon) e `.exe` (Windows 10/11, 64 bits). Sem certificado pago: o Mac pede
botão direito > Abrir na primeira vez e o Windows mostra o aviso do SmartScreen (Mais informações > Executar assim mesmo).

## Stack

Bash · tmux · ttyd / xterm.js · nginx · Rust (Tauri, apps Mac e Windows) · Node.js + TypeScript (gateway de sessão) · Vue 3 + Vite (login com 2FA)
· Docker · Cloudflare Tunnel · Claude Code e Gemini CLI como agentes.

## Estrutura

```
cloudshell/
  Dockerfile, nginx.conf, entrypoint.sh, cloudshell-login, ssh_config, known_hosts (vazio: o seu servidor)
  gateway/   sessão e login (Node/TS) contra o LoginHUB
  web/       telas de login, 2FA e convite (Vue)
  pwa/       botoes.js (painel ⌥ Tab), inicio.js (entrada direta nas Sessões, versão da página), sessoes.js (Sessões/Scripts), ícones, logos
  host/      lado do servidor: tmux.conf, abas.sh (menus), botoes.sh (OSC 7717), sessao.sh, fixas.sh
omega/omega  o gerenciador de sessões, IA e scripts
omega/auditoria/  omega-auditoria: grava a auditoria dos scripts no seu Postgres (e redigir.py, que tira segredos)
desktop/     app nativo (Rust, Tauri 2) para Mac e Windows
```

## Observações

- É o código que roda no meu servidor, publicado como está: nomes de servidor, contas e domínios foram
  trocados por exemplos (`srv2`, `macuser`, `*.example.com`) e as chaves do servidor não vêm junto. Para usar
  em outro lugar é preciso ajustar esses pontos (os remotos ficam no começo do `omega/omega`).
- O login usa o [LoginHUB](https://github.com/moablive/LoginHUB), o login central da minha suíte
  [LifeBusinessSuit](https://github.com/moablive/LifeBusinessSuit).
- Comentários e textos em português.

## Auditoria dos scripts no seu banco

Cada script de manutenção que roda (`~/sh/*.sh`, com o cabeçalho Ômega) vira uma linha **no Postgres que você
configura**: script, usuário, início, fim, estado, duração e a saída, sempre com os segredos trocados por
`[REDIGIDO]`, mais o texto de cada versão do script. Nada de auditoria vai para o git.

- **Primeira abertura:** o OmegaShell abre a janela 🧾 **Auditoria** (host, porta, banco, usuário e senha; ou depois,
  pelo botão "🧾 Auditoria dos scripts" no fim da tela de Sessões). Ele testa a conexão, cria as tabelas
  (`execucoes`, `scripts`, `config`) e guarda a senha num arquivo 600 do servidor. Pela linha de comando:
  `omega-auditoria configurar <host> <porta> <banco> <usuário>`.
- **Retenção em dias** (padrão 90, `0` = para sempre): passada a data, o histórico mais velho some sozinho do
  banco, de `~/sh/logs` e do `historico.log`, uma vez por dia.
- **Apagar log:** botão na janela (mais antigos que N dias, ou tudo, com confirmação) ou
  `omega-auditoria apagar <dias>|tudo`.
- **Banco fora do ar:** a execução fica numa fila local e é enviada na próxima vez.
- **Vários servidores:** um servidor sem acesso direto ao banco manda o SQL por ssh a outro que tem
  (`omega-auditoria configurar --ssh <alias>`).

## Código aberto e licença

O OmegaShell é **código aberto**, sob a [licença MIT](LICENSE): pode usar, copiar, modificar e distribuir, inclusive
em projeto comercial, mantendo o aviso de copyright. O software vem "como está", sem garantia. Contribuições são
bem-vindas por issue ou pull request.

---

Feito por [Guilherme Bonato](https://moablive.github.io/).
