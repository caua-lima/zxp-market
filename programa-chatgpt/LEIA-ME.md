# Programa do ChatGPT

Deixa a aba **Criar anúncio** do Dash escrever os textos e pesquisar os dados que faltam
com o plano do ChatGPT que você já paga. Roda no seu Mac e não precisa de chave da OpenAI.

## Ligar

1. Dê dois cliques em **Abrir o programa**. Abre uma janela do Terminal e uma página. Se o Mac
   perguntar se o Terminal pode acessar a pasta, deixe.
2. Na página, clique em **Continuar com o ChatGPT** e entre na sua conta.
3. Clique em **Entendi, abrir o Dash** e depois em **Conectar**. O Chrome pergunta uma vez
   se o Dash pode acessar apps deste computador: clique em **Permitir**.

Nas próximas vezes é só abrir o programa. Pra nem isso, clique em **Abrir sozinho com o
Mac** na página dele: ele passa a rodar sem janela.

## Bom saber

- **Gasta do limite do seu plano**, o mesmo das suas conversas. Bateu no limite, o Dash
  avisa e você espera ou copia e cola. Nada é cobrado a mais.
- **Não faz imagem.** A OpenAI ainda não deixa.
- **Só funciona no computador em que está aberto**, com o Dash no Chrome. No Safari, não.
- **Deixe a aba do Dash aberta** enquanto ele escreve: o texto chega nela.
- O login vale enquanto você usa. Parado por 30 dias, ele pede pra entrar de novo.
- A OpenAI ainda chama esse login de prévia: pode mudar.

## Segurança

- A senha é digitada no site da OpenAI. O programa recebe só uma permissão de uso, guardada
  em `~/.config/programa-do-dash`, que só o seu usuário do Mac lê.
- Ele só atende este computador, e só o endereço do Dash pode pedir texto. Outro site
  recebe um não.
- Pra cortar de vez, clique em **Sair desta conta** na página dele ou tire o acesso nas
  configurações do ChatGPT.

## Pra quem mexe no código

Só Node, sem instalar nada. `node programa.mjs` abre; `--escondido` abre sem página.

| Arquivo | O que faz |
|---|---|
| `login.mjs` e `cofre.mjs` | Entrar, renovar e guardar o login |
| `plano.mjs` | Perguntar pro ChatGPT e traduzir o que deu errado |
| `servidor.mjs` e `pagina.mjs` | A porta que o Dash usa e a página |
| `abrir-sozinho.mjs` | Abrir junto com o Mac |
| `ensaio.mjs` | O programa inteiro com uma OpenAI de mentira: `node ensaio.mjs 3` |

Porta, versão e endereço do Dash ficam em `config.mjs`. Mudou o que o Dash e o programa
falam entre si? Suba `VERSAO` lá e em `lib/domain/anuncio/programa.ts`: o Dash pede pra
abrir o programa de novo.
