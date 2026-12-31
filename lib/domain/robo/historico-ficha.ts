/**
 * O que o histórico tem a dizer na ficha de cada campanha: se aquele movimento costuma dar
 * certo, por que a margem dela mudou e que margem o ROAS novo tende a dar.
 *
 * Fica ao lado da ordem e não troca a ordem: quem decide é a regra do dono (regras-ads.ts).
 * Uma exceção, também dele: baixa de ROAS que não trouxe lucro não se repete (baixaSemGanho).
 * No máximo três linhas, da que mais importa para a que menos importa. Puro.
 */
import { faixaDe, type ResumoDoHistorico } from "./historico";
import { contaDoRoas, demoraParaAparecer, falaDaFaixa, falaDoCliqueNoCheio, falaDoMotivo, falaDosCheios, resumoDosCheios, tomDaFaixa } from "./historico-falas";
import { placarDe, POUCA_VENDA, subidas } from "./historico-respostas";
import { fmtBRL } from "../calc";
import { diaCurto, diasDeEspera, diasEntre, MANTENHA, pctBR, REGRAS_ADS, roasBR, unidades, type AnaliseDeAds, type CampanhaDoRobo, type DecisaoAds, type RegrasAds } from "./regras-ads";

const LINHAS = 3, CASOS = 4;
/** Diferença, em pontos, entre a margem dos 5 dias e a que o ROAS tende a dar, para chamar de sorte ou azar. */
const FORA_DO_NORMAL = 5;

export function historicoDaFicha(h: ResumoDoHistorico, d: DecisaoAds, c: CampanhaDoRobo, r: RegrasAds = REGRAS_ADS): string[] {
  // Sem unidade para vender, preço e ROAS não explicam nada.
  if (c.estoque && c.estoque.unidades <= 0) return [];
  const conta = (roas: number | null) => (roas ? contaDoRoas(h, c.id, roas, r) : null), agora = conta(c.roasAlvo);
  const faixa = faixaDe({ margem: c.margemDireta, venda: c.receitaDireta }, r), f = h.subir.find((x) => x.id === faixa);
  const porque = falaDoMotivo(h.campanhas[c.id]);
  // Poucas vendas, e a margem longe do que este ROAS costuma dar: o número de agora ainda vai mudar.
  const sorte = agora && c.margemDireta != null && c.vendasDiretas < POUCA_VENDA && Math.abs(c.margemDireta - agora.margem) >= FORA_DO_NORMAL
    ? `${c.vendasDiretas === 1 ? "Foi só" : "Foram só"} ${unidades(c.vendasDiretas)} em ${r.dias} dias, então a margem de agora pode ser ${c.margemDireta > agora.margem ? "sorte" : "azar"}. Com este ROAS ela tende a dar ${pctBR(agora.margem)}.` : null;
  const costuma = f && f.medidas >= CASOS ? falaDaFaixa(f) : null;

  const linhas = (): (string | null | undefined | false)[] => {
    // O estoque decidiu: o que ROAS e preço costumam dar não vem ao caso.
    if (d.porEstoque && d.acao !== "tirar_promocao") return [];
    switch (d.acao) {
      case "subir_roas": {
        const nova = conta(d.para), t = h.campanhas[c.id]?.diagnostico?.tarifa, outra = t && t.para > t.de ? "Veja se tem outra promoção em que o ML paga parte. Se não tiver, é preço ou custo." : "É preço ou custo.";
        // O preço ou o custo é que manda: subir o ROAS segura o prejuízo, mas não leva à margem boa.
        const depois = nova && `Com ROAS ${roasBR(nova.roas)} ela tende a dar ${pctBR(nova.margem)}.${nova.margem >= r.margemBoa ? "" : !nova.chega ? ` Só com ROAS não chega a ${r.margemBoa}%: o produto deixa ${pctBR(nova.produto)} antes do Ads. ${outra}` : nova.margem <= r.margemRuim ? " Deve precisar subir de novo depois." : ""}`;
        return [porque, costuma, sorte ?? depois, sorte && depois];
      }
      case "baixar_roas": {
        const p = placarDe(subidas(h, "roas", "baixo")), nova = conta(d.para);
        return [
          sorte, nova && !sorte && (c.vendasDiretas ? `Com ROAS ${roasBR(nova.roas)} ela tende a dar ${pctBR(nova.margem)}.` : `Quando vender, com ROAS ${roasBR(nova.roas)} ela tende a dar ${pctBR(nova.margem)}. A baixa é para o produto novo aparecer, e não para dar lucro agora.`),
          p.medidas >= CASOS ? `Baixar o ROAS deu certo em ${p.certo} de ${p.medidas} vezes.` : !p.medidas && `Baixar o ROAS é novidade na loja: não foi feito desde ${diaCurto(h.de)}. Olhe o resultado em ${diasDeEspera(c, r)} dias.`,
        ];
      }
      case "deixar": return [d.titulo === "Não mexa" && faixa === "boa" && f && tomDaFaixa(f) === "ruim" && costuma, sorte, porque];
      case "esperar": {
        const t = demoraParaAparecer(h.ritmo), subiu = d.titulo.startsWith("Espere até") && c.mudouRoas?.de != null && c.mudouRoas.para != null && c.mudouRoas.para > c.mudouRoas.de;
        return [subiu && t && `Nos ${t.comeco.ate} primeiros dias depois de subir o ROAS quase nada muda. A melhora costuma aparecer do ${t.depois.de}º ao ${t.depois.ate}º dia.`];
      }
      case "subir_verba": case "cortar_verba": {
        const p = placarDe(subidas(h, "verba", d.acao === "subir_verba" ? "cima" : "baixo"));
        return [p.medidas >= CASOS && `${d.acao === "subir_verba" ? "Aumentar" : "Cortar"} a verba deu certo em ${p.certo} de ${p.medidas} vezes.`, porque];
      }
      case "tirar_promocao": {
        const cheios = c.queima || !c.promocao ? null : resumoDosCheios(h);
        return [cheios && cheios.vezes >= CASOS && cheios.porUnidade > cheios.porUnidadeAntes && `${falaDosCheios(cheios)} ${falaDoCliqueNoCheio(cheios)}`.trim()];
      }
      case "falar": return [porque];
      default: return [];
    }
  };
  const ditas = linhas().filter((x): x is string => Boolean(x)).slice(0, LINHAS), doDono = d.acao === "tirar_promocao" ? -1 : ditas.findLastIndex((x) => /preço|custo/i.test(x));
  // Preço e custo não são de quem toca o Ads: uma vez só, na última linha que fala deles. Voltar ao preço cheio, a regra já manda.
  return ditas.map((x, i) => (i === doDono ? `${x} Avise o Cauã.` : x));
}

/** Lucro por dia que ainda não é ganho, e por quantos dias uma baixa sem ganho segura a próxima. */
const GANHO_MINIMO = 0.3, VALE_POR = 30;
/**
 * A última mudança de ROAS dela foi uma baixa, já medida, e o lucro por dia não subiu? Então baixar
 * de novo não se justifica (dono, 31/12/2026: sem melhora que se note, mantém). O veredito não serve
 * aqui: ele pede margem maior, e baixar o ROAS troca um pouco de margem por mais venda.
 */
export function baixaSemGanho(h: ResumoDoHistorico, id: string) {
  const u = h.mudancas.filter((m) => m.campanha === id && m.campo === "roas").sort((a, b) => b.em - a.em || b.dia.localeCompare(a.dia))[0];
  if (!u || u.para >= u.de || u.junto || !["certo", "nao", "meio"].includes(u.veredito) || diasEntre(u.fecha, h.ate) > VALE_POR) return null;
  const antes = (u.antes.lucro ?? 0) / u.antes.dias, depois = (u.depois.lucro ?? 0) / u.depois.dias;
  return depois > antes + GANHO_MINIMO ? null : { ...u, porDia: { antes, depois } };
}
function semRepetirABaixa(d: DecisaoAds, h: ResumoDoHistorico, c: CampanhaDoRobo | undefined, r: RegrasAds): DecisaoAds {
  // Produto novo que quase não aparece baixa para aparecer, e não por lucro.
  const b = d.acao === "baixar_roas" && c?.margemDireta != null ? baixaSemGanho(h, d.id) : null;
  return !b ? d : {
    ...d, acao: "deixar", grupo: "deixar", titulo: MANTENHA, de: null, para: null, olharDeNovo: null,
    porque: `A margem está boa (${pctBR(c!.margemDireta!)}), mas a última baixa do ROAS, de ${roasBR(b.de)} para ${roasBR(b.para)} em ${diaCurto(b.dia)}, não trouxe mais lucro: ${fmtBRL(b.porDia.antes)} por dia antes e ${fmtBRL(b.porDia.depois)} depois.`,
    regra: `Baixar o ROAS só continua enquanto o lucro por dia sobe. Se a margem cair para ${r.margemRuim}% ou menos, volta a subir.`,
  };
}

/** A mesma análise, com o histórico ao lado de cada decisão. */
export function comHistorico(a: AnaliseDeAds, campanhas: readonly CampanhaDoRobo[], h: ResumoDoHistorico | null, r: RegrasAds = REGRAS_ADS): AnaliseDeAds {
  if (!h) return a;
  const novas = new Map(a.decisoes.map((antes) => { const c = campanhas.find((x) => x.id === antes.id), d = semRepetirABaixa(antes, h, c, r), historico = c ? historicoDaFicha(h, d, c, r) : []; return [d.id, historico.length ? { ...d, historico } : d]; }));
  // A baixa que virou "mantenha" sai de "mexer" e entra no fim de "não mexer".
  const de = (l: readonly DecisaoAds[]) => l.map((d) => novas.get(d.id)!), lista = de(a.lista), g = (q: DecisaoAds["grupo"]) => lista.filter((d) => d.grupo === q);
  return { decisoes: de(a.decisoes), lista, porGrupo: { mexer: g("mexer"), esperar: g("esperar"), deixar: g("deixar"), conferir: g("conferir") } };
}
