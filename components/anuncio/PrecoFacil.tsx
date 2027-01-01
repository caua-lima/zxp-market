"use client";

import { useEffect, useRef, useState } from "react";
import { fmtBRL, fmtPct } from "@/lib/domain/calc";
import { lerValorEmReais } from "@/lib/domain/custo-form";
import { descontoQueCabe, fazerConta, MARGEM_DO_PRECO_CHEIO, MARGEM_NA_PROMOCAO, type CustosDoCanal } from "@/lib/domain/anuncio/preco";
import { precoCheio, ROTULO_CANAL } from "@/lib/domain/anuncio/rascunho";
import { api } from "./api";
import { useMontagem } from "./contexto";
import { Campo, Cartao } from "./pecas";
import s from "./anuncio.module.css";
import z from "./facil.module.css";

const emTexto = (v?: number) => (v ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");

/**
 * O preço já vem com 50% de margem, porque a promoção é ligada depois. Calcula sozinho, e
 * de novo se o canal ou o pacote mudar. Nunca troca um que alguém escolheu à mão.
 */
export function PrecoFacil() {
  const { oficina, anuncio, mudar } = useMontagem(), { preco, canais, categoria } = anuncio, id = anuncio.id;
  const [custo, setCusto] = useState(() => emTexto(preco?.custo)), [conta, setConta] = useState<{ chave: string; custos: CustosDoCanal[]; erro: string }>({ chave: "", custos: [], erro: "" });
  const digitado = lerValorEmReais(custo) || undefined, tipo = preco?.tipo ?? "gold_special", venda = preco?.venda ?? 0, temTudo = canais.length > 0 && Boolean(categoria);
  const entradas = JSON.stringify([tipo, digitado ?? 0, canais, categoria?.id, anuncio.pacote, anuncio.skus, anuncio.produto.estoqueId]), chave = `${venda} ${entradas}`, calculando = temTudo && conta.chave !== chave;
  const doDash = !venda || preco?.auto === true, calculada = useRef("");

  useEffect(() => {
    if (!temTudo) return;
    let vale = true;
    const t = setTimeout(async () => {
      try {
        // O servidor lê canal, pacote e SKU do que está salvo.
        if (!(await oficina.salvador.salvar())) throw new Error("Não consegui salvar. Confira a internet.");
        const base = { tipo, ...(digitado ? { custo: digitado } : {}) };
        const achar = doDash && calculada.current !== entradas, r = await api.preco(id, { ...base, ...(venda ? { venda } : {}) }, achar, achar ? MARGEM_DO_PRECO_CHEIO : undefined);
        if (!vale) return;
        if (!achar) return setConta({ chave, custos: r.custos, erro: "" });
        const valores = Object.values(r.minimos ?? {}), todos = valores.length > 0 && valores.every((v): v is number => typeof v === "number"), novo = todos ? Math.max(...(valores as number[])) : 0;
        if (todos) calculada.current = entradas;
        if (todos && novo === venda) setConta({ chave, custos: r.custos, erro: "" });
        else if (todos) mudar({ preco: { ...base, venda: novo, desconto: 0, auto: true } });
        else setConta({ chave, custos: [], erro: "Escreva quanto o produto custa pra você: sem isso não dá pra calcular." });
      } catch (e) { if (vale) setConta({ chave, custos: [], erro: e instanceof Error ? e.message : "Não consegui calcular." }); }
    }, 700);
    return () => { vale = false; clearTimeout(t); };
  }, [temTudo, chave, entradas, doDash, venda, tipo, digitado, id, oficina, mudar]);

  const cheio = preco ? precoCheio(preco) : 0, cabe = calculando ? null : descontoQueCabe(venda, conta.custos);
  const margens = conta.custos.filter((c) => c.custo !== null).map((c) => `${ROTULO_CANAL[c.canal]}: ${fmtPct(fazerConta(venda, c).margem)}`), semFrete = conta.custos.some((c) => c.frete === null);
  return (
    <Cartao titulo="Preço" explica={doDash ? `Calculado com ${MARGEM_DO_PRECO_CHEIO}% de margem, pra você ligar a promoção depois.` : "Este preço foi escolhido à mão."}>
      {!temTudo ? <p className={s.vazio}>{categoria ? "Escolha acima onde vender, e o preço aparece aqui." : "Falta a categoria do produto."}</p> : (
        <>
          {cheio > 0 && <p className={z.preco}>{fmtBRL(cheio)}</p>}
          {calculando ? <p className={s.vazio} role="status">Calculando com a tarifa e o frete do Mercado Livre…</p> : conta.erro ? <p className={s.falha} role="alert">{conta.erro}</p> : (
            <>
              {margens.length > 0 && <p className={s.ajuda}>Margem no {margens.join(" · ")}.{semFrete && " O frete ainda não entrou: falta o tamanho do pacote."}</p>}
              {cabe !== null && cabe > 0 && <p className={s.ok}>Com promoção de até <b>{cabe}%</b>, ainda sobram {MARGEM_NA_PROMOCAO}%. Não conta Ads nem cupom.</p>}
            </>
          )}
          <div className={s.linha}>
            <Campo rotulo="Quanto custa pra você" opcional={Boolean(conta.custos.some((c) => c.produto))} valor={custo} modo="decimal" maximo={14} prefixo="R$" placeholder={emTexto(conta.custos.find((c) => c.produto)?.custo ?? 0) || "0,00"}
              // Mudou o custo, o preço de antes não vale mais.
              aoMudar={(v) => { setCusto(v); calculada.current = ""; mudar({ preco: null }); }} ajuda={conta.custos.some((c) => c.produto) && !custo ? "Veio do Estoque." : undefined} />
            <Campo rotulo="Quer outro preço?" opcional valor={emTexto(venda)} modo="decimal" maximo={14} prefixo="R$" aoMudar={(v) => mudar({ preco: { venda: lerValorEmReais(v) ?? 0, desconto: 0, tipo, ...(digitado ? { custo: digitado } : {}) } })} />
          </div>
          {!doDash && <span><button type="button" className="btn btn-ghost btn-sm" onClick={() => { calculada.current = ""; mudar({ preco: null }); }}>Calcular de novo com {MARGEM_DO_PRECO_CHEIO}%</button></span>}
        </>
      )}
    </Cartao>
  );
}
