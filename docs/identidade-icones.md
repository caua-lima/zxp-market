# Identidade nos ícones: de onde vem cada um e como chega ao aparelho

## Fonte única

Todo ícone sai de `lib/marca.ts`, em duas identidades. Quem escolhe é
`marcaDaInstalacao()`: no modo raiz (a operação VAZXPRESS) é o VX; no modo
multiempresa é o neutro, porque o ícone instalado vale pra todas as empresas e o
VX não pode ser atribuído a terceiros.

| Desenho | Função | Onde aparece |
|---|---|---|
| VX, app | `svgAppIconVx()`: o símbolo VX recortado da arte oficial, sem o lettering, sobre o azul-noite com halo frio, raio 44 | favicon, ícone do iOS, ícones `any` do manifest |
| VX, maskable | `svgMaskableVx()`: fundo até a borda, símbolo dentro do círculo seguro | ícones `maskable` do manifest (o Android recorta) |
| VX, badge | `svgBadgeVx()`: só a silhueta, branca, sobre transparente | ícone pequeno da notificação no Android |
| Neutro (multiempresa) | `svgAppIcon()`, `svgMaskable()`, `svgBadge()`: o Z sobre contêiner escuro | as mesmas superfícies, numa instalação multiempresa |

- **O símbolo VX é a arte oficial recortada, não um vetor redesenhado.**
  `node scripts/gerar-marca-vazxpress.mjs` gera os arquivos de `public/marca/vazxpress/` e
  `lib/marca-vx-dados.ts`; a assinatura dos bytes (`ASSINATURA_VX`) entra na versão dos ícones.
- **Dentro da tela**, `components/Marca.tsx` (`LogoDaMarca` e `SimboloDaMarca`) segue `marcaNaTela()`.
  O VX aparece só para a operação (modo raiz ou a empresa `vazxpress`); empresa desconhecida fica com o neutro.
- **Favicon `.ico`:** gerado por `node scripts/gerar-favicon.mjs` a partir do mesmo desenho, com a marca da
  instalação. O `scripts/gen-favicon.mjs` é legado e não deve ser usado.
- **Extensão do Chrome** (`extensao-vigia-full/`): os quatro PNGs saem de `node scripts/gerar-icone-extensao.mjs`, do
  mesmo `svgAppIconVx()`. As cores das telas dela ficam em `extensao-vigia-full/marca.js`, com os valores de
  `app/globals.css`. `lib/domain/marca-extensao.test.ts` falha se um dos dois sair do lugar. Mudou qualquer arquivo dela?
  Suba a `version` do `manifest.json`: é o que faz a extensão instalada se recarregar sozinha.
- **Variante sazonal** (`VARIANTE_DA_MARCA`, por exemplo natal): escolha local e explícita no código. Só a arte
  sazonal muda; os ícones instalados nunca recebem a variante.
- **Cores do app instalado:** `theme_color` e `background_color` dos dois manifests e o `themeColor` do
  `<head>` são o fundo azul-noite `#020412`.

## Endereços e versão

- `VERSAO_DOS_ICONES` é um hash dos SVGs. Muda sozinha quando o desenho muda, e só então.
- Toda referência usa `urlDoIcone(nome)`, que gera `/icone/<nome>?v=<versão>`
  (rota `app/icone/[nome]/route.ts`).
  - **Com a versão atual:** `Cache-Control: public, max-age=31536000, immutable`.
  - **Sem `v`, ou com `v` antigo:** cache de 1 h com revalidação, servindo o desenho de hoje.
- **Endereços antigos mantidos** (servem o desenho atual com cache curto):
  - `/manifest-icon-192` e `/manifest-icon-512`, que estão em manifests já instalados e em pushes antigos;
  - `/apple-touch-icon.png` e `/apple-touch-icon-precomposed.png`, que o iOS procura por conta própria.
- **Os manifests nunca mudam de endereço** (`/manifest.webmanifest` e `/tarefas/manifest.webmanifest`).
  - O `id` é explícito (`"/"` e `"/tarefas"`), igual ao que o navegador já usava. Por isso não surge instalação duplicada.
  - São servidos com `max-age=0, must-revalidate`.

## Como a versão nova chega sem reinstalar

| Camada | Mecanismo |
|---|---|
| Interface (JS/CSS) | `components/AtualizacaoDoApp.tsx` compara a versão da build carregada com `/api/versao` na abertura (após 20 s), a cada 10 min, ao voltar à tela e ao reconectar. Regra em `lib/domain/atualizacao-app.ts`. |
| Fora da tela, sem edição | Recarrega sozinho; a pessoa volta já na versão nova. |
| Na tela | Aviso discreto embaixo: "Atualizar" ou "Depois". "Depois" cala o aviso, e a atualização entra na próxima vez que o app sair da tela. |
| Editando | Nunca recarrega sozinho. Conta como edição: formulário com `useFormularioSujo` alterado, modal aberto ou campo com foco. "Atualizar" pede confirmação. |
| Service Worker de push | Assume na hora (`skipWaiting` + `clients.claim`); `updateViaCache: "none"`; o app chama `registration.update()` a cada checagem. O SW não tem handler de `fetch`, então nunca serve interface velha de cache. |
| Preservado | Sessão (Firebase Auth no IndexedDB), `localStorage`, inscrição de push. Recarregar não apaga nada disso, e nada aqui remove ou registra o SW. |

## Por plataforma

| Plataforma | O que o app faz | O que esperar |
|---|---|---|
| Navegador (aba, desktop) | favicon `.ico` com hash do Next e PNG 32 px versionado | Troca na próxima carga da página. |
| Android, Chrome (app instalado/WebAPK) | manifest com `id` estável e URLs de ícone versionadas, `any` e `maskable` separados | O Chrome confere o manifest periodicamente (em geral ao abrir o app, no máximo cerca de uma vez por dia) e atualiza o ícone instalado. Versões recentes **pedem confirmação** para trocar ícone ou nome: a decisão é do usuário. O app não força nem detecta isso. |
| iOS / iPadOS (Tela de Início) | `apple-touch-icon` 180 px versionado, mais os endereços fixos que o iOS procura | O iOS guarda o ícone de quando o app foi adicionado e **não o troca**. Nada no app promete ou simula essa troca. A Ajuda tem o tópico "O ícone do app na tela de início continua o antigo" (remover e adicionar de novo, e reativar as notificações). Nada é bloqueado por isso. |
| Notificação, Android | `icon` = ícone do app versionado; `badge` = Z monocromático | O badge antigo era o ícone inteiro e aparecia como quadrado branco na barra. |
| Notificação, iOS e desktop | `icon` versionado | O iOS mostra o ícone do app instalado, não o do payload. |

Não há API para saber qual ícone está na tela de início. O app não tenta descobrir, e
não considera o ícone atualizado só porque a versão nova foi aberta.

## Testes

**Automatizados** (`npx vitest run`; os de ícone testam PIXELS, não só o texto do SVG):

| Superfície | Teste | Resultado (06/12/2026) |
|---|---|---|
| Logo interna | `lib/marca.test.ts` (geometria e cores travadas, VX só para a operação) | passa |
| Favicon `.ico` | `lib/marca-icones.test.ts`: o desenho da instalação, 16/32/48 px | passa |
| Ícone instalado (maskable) | fundo até a borda; nenhum pixel do símbolo fora do círculo de raio 40% | passa |
| Ícone de notificação (badge) | fundo transparente, traço branco, nada encostando na borda | passa |
| Versão e cache | URLs versionadas; cache longo só com a versão atual | passa |
| Atualização da interface | `lib/domain/atualizacao-app.test.ts` (fora da tela, na tela, editando, "Depois") | passa |

**Servidor local** (`npm run dev`, 06/12/2026):
- As quatro URLs do manifest dão 200 `image/png` com cache `immutable`.
- `badge` com `v` antigo e `/manifest-icon-192` respondem com cache de 1 h.
- `/icone/nao-existe.png` dá 404.
- Os dois manifests vêm com `must-revalidate` e o principal tem `id: "/"`.
- `/api/versao` responde com `no-store`.
- O `<head>` tem um único favicon `.ico` (com hash), o PNG 32 versionado e o `apple-touch-icon` versionado.
- O aviso de versão foi conferido visualmente em 1280 px e em 375 px.

**Em aparelho real: PENDENTE.** Nada abaixo foi validado ainda. Preencha ao testar:

| Superfície | Android (aparelho, versão do Chrome) | iPhone (modelo, versão do iOS) | Desktop (navegador) |
|---|---|---|---|
| Logo interna | | | |
| Favicon | n/a | n/a | |
| Ícone instalado, instalação nova | | | |
| Ícone instalado, já existente (atualiza?) | | (esperado: não atualiza) | |
| Ícone da notificação / badge | | | |
| Aviso de versão nova sem perder edição | | | |

Roteiro:
1. Instale do zero e confira o ícone (no Android, com máscara redonda e com quadrada).
2. Com o app antigo instalado, abra-o depois do deploy e espere o Chrome oferecer a troca.
3. Envie o push de teste e veja o badge na barra de status.
4. Abra um modal, digite algo, publique um deploy e volte ao app: o texto continua lá e aparece o aviso.
