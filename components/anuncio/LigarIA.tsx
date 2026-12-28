"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { emDolar, LIMITE_PADRAO_USD } from "@/lib/domain/anuncio/custo-ia";
import { api, type EstadoDaIA } from "./api";
import { LigarPlano } from "./LigarPlano";
import { Campo, Cartao } from "./pecas";
import s from "./anuncio.module.css";

/**
 * Ligar o automático, pelos dois jeitos: o plano do ChatGPT, com o programa deste
 * computador, e a chave da OpenAI, com o limite do mês. Só o dono abre.
 *
 * A chave é colada pelo dono, testada e guardada cifrada. Não volta pra tela:
 * aqui só aparecem os quatro últimos caracteres.
 */
export function LigarIA({ ia, aberto, aoFechar, aoMudar }: { ia: EstadoDaIA; aberto: boolean; aoFechar: () => void; aoMudar: (ia: EstadoDaIA) => void }) {
  return (
    <Modal open={aberto} onClose={aoFechar} wide titulo="ChatGPT automático">
      {aberto && <Conteudo ia={ia} aoFechar={aoFechar} aoMudar={aoMudar} />}
    </Modal>
  );
}

function Conteudo({ ia, aoFechar, aoMudar }: { ia: EstadoDaIA; aoFechar: () => void; aoMudar: (ia: EstadoDaIA) => void }) {
  const [chave, setChave] = useState(""), [limite, setLimite] = useState(String(ia.limiteUsd ?? LIMITE_PADRAO_USD));
  const [indo, setIndo] = useState(""), [erro, setErro] = useState(""), [ok, setOk] = useState("");
  const [trocando, setTrocando] = useState(false);
  const daVercel = ia.origem === "vercel";
  // O gasto do mês anda enquanto as imagens saem: mostra o de agora.
  useEffect(() => { let vale = true; api.configIA.ler().then((nova) => { if (vale) aoMudar(nova); }, () => {}); return () => { vale = false; }; }, [aoMudar]);

  async function fazer(o: string, chamar: () => Promise<EstadoDaIA>, deuCerto: string) {
    setIndo(o); setErro(""); setOk("");
    try { const nova = await chamar(); aoMudar(nova); setOk(deuCerto); setChave(""); setTrocando(false); } catch (e) { setErro(e instanceof Error ? e.message : "Não deu certo. Tente de novo."); }
    setIndo("");
  }
  const novoLimite = Number(limite.replace(",", ".")), mudouLimite = Number.isFinite(novoLimite) && novoLimite >= 0 && novoLimite !== ia.limiteUsd;

  return (
    <div className={s.coluna}>
      <div>
        <h2 className={s.cartaoTitulo} data-modal-title>ChatGPT automático</h2>
        <p className={s.explica}>Com ele ligado, um clique no Dash faz o que hoje é copiar e colar. São dois jeitos, e dá pra usar os dois juntos.</p>
      </div>
      <LigarPlano chaveLigada={ia.ligada} />

      <Cartao titulo="Pela chave da OpenAI" explica="Faz tudo isso e também gera as sete imagens, em qualquer computador. É cobrada à parte do Plus: perto de US$ 0,60 por anúncio completo e US$ 0,15 por pesquisa.">

        {ia.ligada && (
          <p className={s.ok} role="status">Ligado, com a chave que termina em <b>{ia.final}</b>{daVercel ? " (configurada na Vercel)" : ""}. Neste mês: <b>{emDolar(ia.gastoUsd ?? 0)}</b> de {emDolar(ia.limiteUsd ?? LIMITE_PADRAO_USD)}, {ia.imagens ?? 0} {ia.imagens === 1 ? "imagem" : "imagens"}.</p>
        )}
        {ia.ilegivel && <p className={s.falha}>A chave guardada não abre mais, porque o segredo do servidor mudou. Cole de novo.</p>}

        {trocando ? (
          <>
            <ol className={s.colar}>
              <li><div><p>Entre em <a href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noreferrer">platform.openai.com, em Billing ↗</a> e ponha crédito. Na hora de pagar, desligue a recarga automática (“Use auto-reload”), que já vem ligada. O Plus não inclui isso: a cobrança da API é separada. US$ 5 dão uns 8 anúncios.</p></div></li>
              <li><div><p>Crie uma chave em <a href="https://platform.openai.com/settings/organization/api-keys" target="_blank" rel="noreferrer">API keys ↗</a>. Ela só aparece uma vez, então copie na hora.</p></div></li>
              <li><div>
                <form onSubmit={(e) => { e.preventDefault(); if (chave.trim()) void fazer("chave", () => api.configIA.salvar({ chave: chave.trim() }), "Funcionou. O automático está ligado."); }} className={s.coluna}>
                  <div className={s.campo}>
                    <label className={s.rotulo} htmlFor="chave-da-openai">Cole a chave aqui</label>
                    <input id="chave-da-openai" className="inp" type="password" autoComplete="off" spellCheck={false} value={chave} placeholder="sk-…" onChange={(e) => setChave(e.target.value)} />
                    <span className={s.ajuda}>Fica guardada cifrada. Ninguém consegue ver depois, nem você.</span>
                  </div>
                  <span className={s.botoes}>
                    <button type="submit" className="btn btn-primary" disabled={!chave.trim() || Boolean(indo)}>{indo === "chave" ? "Testando…" : "Testar e ligar"}</button>
                    <button type="button" className="btn btn-quiet" onClick={() => setTrocando(false)}>{ia.ligada ? "Deixar como está" : "Agora não"}</button>
                  </span>
                </form>
              </div></li>
            </ol>
          </>
        ) : <span><button type="button" className="btn btn-ghost btn-sm" onClick={() => setTrocando(true)}>{daVercel ? "Usar outra chave" : ia.ligada ? "Trocar a chave" : "Colocar uma chave"}</button></span>}

        {(ia.ligada || trocando) && <form className={s.linha} onSubmit={(e) => { e.preventDefault(); if (mudouLimite) void fazer("limite", () => api.configIA.salvar({ limiteUsd: novoLimite }), "Limite salvo."); }}>
          <Campo rotulo="Limite por mês" valor={limite} modo="decimal" maximo={6} prefixo="US$" aoMudar={setLimite} ajuda="Chegou nele, o Dash para de gerar até virar o mês." />
          <span style={{ alignSelf: "center" }}><button type="submit" className="btn btn-ghost" disabled={!mudouLimite || Boolean(indo)}>{indo === "limite" ? "Salvando…" : "Salvar limite"}</button></span>
        </form>}

        {erro && <p className={s.falha} role="alert">{erro}</p>}
        {ok && !erro && <p className={s.ok} role="status">{ok}</p>}
        {ia.ligada && !daVercel && <div className={s.botoes}><button type="button" className="btn btn-danger" disabled={Boolean(indo)} onClick={() => void fazer("desligar", api.configIA.desligar, "Desligado. A chave foi apagada do Dash.")}>{indo === "desligar" ? "Desligando…" : "Desligar e apagar a chave"}</button></div>}
      </Cartao>
      <div className={s.botoes}><button type="button" className="btn btn-ghost" onClick={aoFechar}>Fechar</button></div>
    </div>
  );
}
