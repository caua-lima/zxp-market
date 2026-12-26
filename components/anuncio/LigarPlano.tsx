"use client";

import { useEffect } from "react";
import StatusBadge from "@/components/StatusBadge";
import { AVISO_DO_PROGRAMA, PROGRAMA, USO_DO_PLANO } from "@/lib/domain/anuncio/programa";
import { programa, usePrograma } from "./programa";
import { Andando, Cartao } from "./pecas";
import s from "./anuncio.module.css";

/** Perto de onde o plano é gasto, a OpenAI pede pra dizer isso e levar até o uso. */
export const UsandoOPlano = () => <p className={s.plano}>Usando o plano do ChatGPT. <a href={USO_DO_PLANO} target="_blank" rel="noreferrer">Ver o uso ↗</a></p>;

/** A saída de uma falha do plano: onde a pessoa resolve. Falha de outro tipo não tem botão. */
export function SaidaDoPlano({ codigo }: { codigo: string }) {
  if (codigo === "limite_do_plano") return <a className="btn btn-ghost btn-xs" href={USO_DO_PLANO} target="_blank" rel="noreferrer">Ver o uso no ChatGPT ↗</a>;
  if (codigo === "sem_login" || codigo === "sem_plano") return <a className="btn btn-ghost btn-xs" href={PROGRAMA.endereco} target="_blank" rel="noreferrer">Entrar de novo ↗</a>;
  return null;
}

/** Ligar o Dash ao programa que usa o plano do ChatGPT, com o próximo passo de cada situação. */
export function LigarPlano({ chaveLigada }: { chaveLigada: boolean }) {
  const situacao = usePrograma(), ligado = situacao === "ligado";
  // Com as duas janelas lado a lado, nada avisa que o login terminou: pergunta ao programa, que está aqui do lado.
  const esperando = Boolean(AVISO_DO_PROGRAMA[situacao]);
  useEffect(() => {
    if (!esperando) return;
    const t = setInterval(() => void programa.procurar(), 3_000);
    return () => clearInterval(t);
  }, [esperando]);
  const conectar = (rotulo: string) => <button type="button" className="btn btn-primary" onClick={() => void programa.procurar(true)}>{rotulo}</button>;
  const entrar = (rotulo: string, classe = "btn-primary") => <a className={`btn ${classe}`} href={PROGRAMA.endereco} target="_blank" rel="noreferrer">{rotulo} ↗</a>;

  return (
    <Cartao titulo="Pelo seu plano do ChatGPT" explica="Lê as fotos, escreve o anúncio e pesquisa o que falta, dentro do limite do seu Plus e sem pagar a mais. Funciona neste computador, com o programa aberto."
      acao={ligado ? <StatusBadge tom="ok">Ligado</StatusBadge> : undefined}>
      {ligado && (
        <>
          <p className={s.ok} role="status">Está ligado. {chaveLigada ? "A chave fica só pras imagens." : "As imagens continuam pelo copiar e colar."}</p>
          <div className={s.botoes}>
            <a className="btn btn-ghost btn-sm" href={USO_DO_PLANO} target="_blank" rel="noreferrer">Ver o uso ↗</a>
            <a className="btn btn-ghost btn-sm" href={PROGRAMA.endereco} target="_blank" rel="noreferrer">Abrir o programa ↗</a>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => programa.desligar()}>Parar de usar aqui</button>
          </div>
        </>
      )}
      {situacao === "procurando" && (
        <>
          <Andando texto="Procurando o programa…" costuma={2} />
          <p className={s.explica}>Se o Chrome perguntar se o Dash pode acessar apps deste computador, clique em <b>Permitir</b>.</p>
        </>
      )}
      {situacao === "sem_login" && (
        <>
          <p className={s.explica}><b>O programa está aberto. Falta entrar com o seu ChatGPT.</b> Depois volte pra esta aba, que o Dash percebe sozinho.</p>
          <div className={s.botoes}>{entrar("Entrar com o ChatGPT")}</div>
        </>
      )}
      {situacao === "sem_plano" && (
        <>
          <p className={s.explica}><b>Você entrou, mas sem liberar o uso do plano.</b> Entre de novo e aceite quando o ChatGPT perguntar.</p>
          <div className={s.botoes}>{entrar("Abrir o programa")}</div>
        </>
      )}
      {situacao === "bloqueado" && (
        <>
          <p className={s.falha} role="alert">{AVISO_DO_PROGRAMA.bloqueado} Clique no ícone ao lado do endereço do Dash, libere o acesso a apps deste computador e tente de novo.</p>
          <div className={s.botoes}>{conectar("Tentar de novo")}</div>
        </>
      )}
      {situacao === "velho" && (
        <>
          <p className={s.falha} role="alert">{AVISO_DO_PROGRAMA.velho} Feche a janela dele e abra de novo pela pasta.</p>
          <div className={s.botoes}>{conectar("Tentar de novo")}</div>
        </>
      )}
      {(situacao === "desligado" || situacao === "fechado") && (
        <>
          {situacao === "fechado" && <p className={s.falha} role="alert">Não achei o programa aberto neste computador. No Safari ele não funciona: use o Chrome.</p>}
          <ol className={s.colar}>
            <li><div><p>No seu Mac, abra a pasta <b>zxp-market › programa-chatgpt</b> e dê dois cliques em <b>Abrir o programa</b>.</p></div></li>
            <li><div><p>Na primeira vez, clique em <b>Continuar com o ChatGPT</b> na página que abrir e entre na sua conta.</p></div></li>
            <li><div>
              <p>Volte aqui e conecte. O Chrome pergunta uma vez se o Dash pode acessar apps deste computador: clique em <b>Permitir</b>.</p>
              <span className={s.botoes}>{conectar(situacao === "fechado" ? "Tentar de novo" : "Conectar")}</span>
            </div></li>
          </ol>
        </>
      )}
    </Cartao>
  );
}
