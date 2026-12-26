"use client";

import { useEffect, useState } from "react";
import { fmtBRL, fmtPct } from "@/lib/domain/calc";
import { lerValorEmReais } from "@/lib/domain/custo-form";
import { conferirMargem, fazerConta, FRETE_GRATIS_DESDE, MARGEM_MINIMA, type CustosDoCanal } from "@/lib/domain/anuncio/preco";
import { precoCheio, ROTULO_CANAL, ROTULO_TIPO, type CanalDoAnuncio, type PrecoDoAnuncio, type TipoDeAnuncio } from "@/lib/domain/anuncio/rascunho";
import { api } from "./api";
import { useMontagem } from "./contexto";
import { Achados, Campo, Cartao, Escolha } from "./pecas";
import s from "./anuncio.module.css";
import p from "./preco.module.css";

/** Passo 5: preço, desconto e quanto sobra. Quem não vê o financeiro só fica sabendo se já está definido. */
export function PassoPreco() {
  const { anuncio, pode } = useMontagem();
  if (pode.preco) return <Preco />;
  return <Cartao titulo="O preço é com o dono" explica={anuncio.precoDefinido ? "Já está definido. Pode seguir." : "Ele define antes de publicar. Pode seguir e deixar o resto pronto."} />;
}

const emTexto = (v?: number) => (v ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const menos = (v: number) => `− ${fmtBRL(v)}`;
const TIPOS: { valor: TipoDeAnuncio; nome: string }[] = (Object.keys(ROTULO_TIPO) as TipoDeAnuncio[]).map((valor) => ({ valor, nome: ROTULO_TIPO[valor] }));

type Form = { venda: string; desconto: string; tipo: TipoDeAnuncio; custo: string };
function lerForm(f: Form): PrecoDoAnuncio {
  const custo = lerValorEmReais(f.custo) ?? 0;
  return { venda: lerValorEmReais(f.venda) ?? 0, desconto: Math.min(80, Math.max(0, Math.round(Number(f.desconto.replace(",", ".")) || 0))), tipo: f.tipo, ...(custo ? { custo } : {}) };
}

type Conta = { chave: string; custos: CustosDoCanal[]; erro: string };

function Preco() {
  const { oficina, anuncio, mudar, irPara } = useMontagem();
  // O que está digitado manda: sem preço de venda o desconto e o custo não são salvos, e não podem sumir da tela.
  const [form, setForm] = useState<Form>(() => ({ venda: emTexto(anuncio.preco?.venda), desconto: anuncio.preco?.desconto ? String(anuncio.preco.desconto) : "", tipo: anuncio.preco?.tipo ?? "gold_special", custo: emTexto(anuncio.preco?.custo) }));
  const [conta, setConta] = useState<Conta>({ chave: "", custos: [], erro: "" });
  const [minimo, setMinimo] = useState<{ chave: string; valores: Partial<Record<CanalDoAnuncio, number | null>> | null; erro: string; procurando: boolean }>({ chave: "", valores: null, erro: "", procurando: false });

  const lido = lerForm(form), { venda, desconto, tipo, custo } = lido, id = anuncio.id, temCategoria = Boolean(anuncio.categoria);
  // Tudo que muda a conta menos o preço: com outro custo ou outro pacote, o "menor preço" achado antes não vale mais.
  const base = JSON.stringify([tipo, custo ?? 0, anuncio.canais, anuncio.categoria?.id, anuncio.pacote, anuncio.skus, anuncio.produto.estoqueId]), chave = `${venda}|${base}`;
  const trocar = (parte: Partial<Form>) => { const novo = { ...form, ...parte }; setForm(novo); mudar({ preco: lerForm(novo) }); };

  useEffect(() => {
    if (!venda || !temCategoria) return;
    let vale = true;
    const t = setTimeout(() => {
      // O servidor lê categoria, pacote e SKU do que está salvo.
      oficina.salvador.salvar().then(() => api.preco(id, { venda, tipo, ...(custo ? { custo } : {}) }))
        .then((r) => { if (vale) setConta({ chave, custos: r.custos, erro: "" }); }, (e: Error) => { if (vale) setConta({ chave, custos: [], erro: e.message }); });
    }, 900);
    return () => { vale = false; clearTimeout(t); };
  }, [oficina, id, venda, tipo, custo, chave, temCategoria]);

  async function acharMinimo() {
    setMinimo({ chave: base, valores: null, erro: "", procurando: true });
    try {
      await oficina.salvador.salvar();
      const r = await api.preco(id, { tipo, ...(custo ? { custo } : {}) }, true);
      setMinimo({ chave: base, valores: r.minimos, erro: "", procurando: false });
    } catch (e) { setMinimo({ chave: base, valores: null, erro: e instanceof Error ? e.message : "Não consegui calcular.", procurando: false }); }
  }

  const calculando = venda > 0 && temCategoria && conta.chave !== chave, cheio = precoCheio(lido);
  const doEstoque = conta.custos.find((c) => c.produto), semCusto = conta.custos.some((c) => c.custo === null);
  const achados = minimo.chave === base ? minimo : { valores: null, erro: "", procurando: false };
  const valores = Object.values(achados.valores ?? {}), paraTodos = valores.length && valores.every((v): v is number => typeof v === "number") ? Math.max(...valores) : null;

  if (!temCategoria) return (
    <Cartao titulo="Escolha a categoria antes" explica="A comissão do Mercado Livre muda de categoria pra categoria.">
      <span><button type="button" className="btn btn-primary" onClick={() => irPara("ficha")}>Ir pra Ficha</button></span>
    </Cartao>
  );
  return (
    <>
      <p className={s.abertura}>A comissão e o frete são perguntados ao Mercado Livre pra este preço, esta categoria e este pacote. Custo e imposto vêm do Estoque.</p>
      <div className={s.duas}>
        <div className={s.coluna}>
          <Cartao titulo="Preço">
            <div className={s.linha}>
              <Campo rotulo="O comprador paga" valor={form.venda} modo="decimal" maximo={14} placeholder="0,00" prefixo="R$" aoMudar={(v) => trocar({ venda: v })} />
              <Campo rotulo="Desconto da promoção" opcional valor={form.desconto} modo="numeric" maximo={2} placeholder="0" sufixo="%" aoMudar={(v) => trocar({ desconto: v.replace(/\D/g, "") })} />
            </div>
            {venda > 0 && <p className={p.resultado}>{desconto > 0 ? <>O anúncio sobe por <b>{fmtBRL(cheio)}</b>. Com a promoção de {desconto}% que você cria depois, o comprador paga <b>{fmtBRL(venda)}</b>.</> : <>O anúncio sobe por <b>{fmtBRL(cheio)}</b>. Vai fazer promoção? Ponha o desconto aqui, pra ele já caber no preço.</>}</p>}
            <div className={s.campo}>
              <span className={s.rotulo}>Tipo de anúncio</span>
              <Escolha rotulo="Tipo de anúncio" opcoes={TIPOS} valor={tipo} aoMudar={(v) => trocar({ tipo: v })} />
              <span className={s.ajuda}>{tipo === "gold_pro" ? "Comissão maior, e o comprador parcela sem juros." : "Comissão menor."}</span>
            </div>
          </Cartao>
          <Cartao titulo="Custo do produto">
            <Campo rotulo="Custo por unidade" opcional valor={form.custo} modo="decimal" maximo={14} prefixo="R$" placeholder={doEstoque?.custo ? emTexto(doEstoque.custo) : "0,00"} aoMudar={(v) => trocar({ custo: v })}
              ajuda={custo ? "Digitado aqui, vale só pra esta conta. Apague pra usar o do Estoque." : doEstoque ? `Do Estoque: ${doEstoque.produto}.` : semCusto ? "Não achei este produto no Estoque. Escreva o custo pra saber quanto sobra." : "Em branco, vale o do Estoque."} />
          </Cartao>
        </div>
        <div className={s.coluna}>
          <Cartao titulo="Quanto sobra" explica="Fora da conta: Ads, armazenagem do Full e cupom.">
            {!venda && <p className={s.vazio}>Escreva o preço pra ver a conta.</p>}
            {conta.erro && !calculando && <p className={s.falha} role="alert">{conta.erro}</p>}
            {calculando && !conta.custos.length && <p className={s.vazio} role="status">Perguntando a comissão e o frete ao Mercado Livre…</p>}
            {venda > 0 && conta.custos.length > 0 && <ul className={p.canais} data-calculando={calculando || undefined} aria-busy={calculando}>{conta.custos.map((c) => <Canal key={c.canal} venda={venda} custos={c} />)}</ul>}
            {venda > 0 && !calculando && <Achados nomes={{ bloqueia: "Falta", avisa: "Atenção" }} lista={conferirMargem(venda, conta.custos)} />}
          </Cartao>
          <Cartao titulo={`Menor preço que deixa ${MARGEM_MINIMA}%`} acao={<button type="button" className="btn btn-ghost btn-sm" disabled={achados.procurando} onClick={() => void acharMinimo()}>{achados.procurando ? "Calculando…" : "Calcular"}</button>}>
            {achados.erro && <p className={s.falha} role="alert">{achados.erro}</p>}
            {achados.valores && (paraTodos
              ? (
                <>
                  <ul className={p.minimos}>{(Object.entries(achados.valores) as [CanalDoAnuncio, number][]).map(([canal, v]) => <li key={canal}><span>{ROTULO_CANAL[canal]}</span><b>{fmtBRL(v)}</b></li>)}</ul>
                  <span><button type="button" className="btn btn-ghost btn-sm" onClick={() => trocar({ venda: emTexto(paraTodos) })}>Usar {fmtBRL(paraTodos)}</button></span>
                </>
              )
              : <p className={s.vazio}>Não deu pra achar. Confira se o custo está certo: sem ele, ou com ele alto demais, não existe preço que deixe {MARGEM_MINIMA}%.</p>)}
            <p className={s.ajuda}>De {fmtBRL(FRETE_GRATIS_DESDE)} pra cima o frete grátis é obrigatório e sai do seu lado. A conta já considera.</p>
          </Cartao>
        </div>
      </div>
    </>
  );
}

function Canal({ venda, custos: c }: { venda: number; custos: CustosDoCanal }) {
  const conta = fazerConta(venda, c), semCusto = c.custo === null;
  const linhas: [string, string][] = [
    ["Comissão", menos(c.comissao)], ["Frete", c.frete === null ? "não informado" : menos(c.frete)],
    ["Custo do produto", c.custo === null ? "falta" : menos(c.custo)], [`Imposto (${fmtPct(c.impostoPct)})`, menos(conta.imposto)],
  ];
  return (
    <li className={p.canal} data-tom={semCusto ? "sem" : conta.lucro < 0 ? "ruim" : conta.margem < MARGEM_MINIMA ? "baixo" : "bom"}>
      <h4>{ROTULO_CANAL[c.canal]}</h4>
      <p className={p.sobra}><b>{conta.lucro < 0 ? menos(-conta.lucro) : fmtBRL(conta.lucro)}</b><span>{semCusto ? "antes do custo do produto" : `${fmtPct(conta.margem)} de margem`}</span></p>
      <dl>{linhas.map(([nome, valor]) => <div key={nome}><dt>{nome}</dt><dd>{valor}</dd></div>)}</dl>
    </li>
  );
}
