import { bloqueia, avisa, type Achado } from "./achado";
import type { DadoDoProduto } from "./dados";
import { semAcento } from "./palavras";

/**
 * A ficha técnica do Mercado Livre: o que a categoria pede e como cada resposta
 * vira atributo da publicação.
 *
 * A pessoa responde em português comum ("33 centímetros", "sim", "Alumínio") e
 * este módulo acha a opção certa da lista do ML. O que não casar com a lista
 * vira aviso na tela, em vez de erro na hora de publicar.
 *
 * Código de barras, SKU, condição e medidas do pacote têm lugar próprio na
 * tela, então saem da lista de campos. O campo Modelo também: ver modelo.ts.
 */

export type TipoDeCampo = "texto" | "lista" | "sim_nao" | "numero" | "numero_unidade";

export type CampoDaFicha = {
  id: string;
  nome: string;
  tipo: TipoDeCampo;
  obrigatorio: boolean;
  /** O ML só exige em alguns casos (marca com código de barras registrado, por exemplo). */
  condicional: boolean;
  valores: { id: string; nome: string }[];
  unidades: string[];
  unidadePadrao?: string;
  limite?: number;
  varios: boolean;
};

export type FichaDaCategoria = {
  campos: CampoDaFicha[];
  modelo: { existe: boolean; obrigatorio: boolean; limite?: number };
  gtin: { existe: boolean; obrigatorio: boolean; condicional: boolean; motivos: { id: string; nome: string }[] };
  /** Obrigatório que esta aba ainda não sabe preencher (guia de tamanhos de roupa e calçado). */
  semSuporte: string[];
};

const FORA_DA_LISTA = new Set(["SELLER_SKU", "GTIN", "EAN", "UPC", "JAN", "ISBN", "EMPTY_GTIN_REASON", "ITEM_CONDITION", "MODEL", "PACKAGE_HEIGHT", "PACKAGE_WIDTH", "PACKAGE_LENGTH", "PACKAGE_WEIGHT", "SHIPMENT_PACKING", "WARRANTY_TYPE", "WARRANTY_TIME"]);
const MAX_CAMPOS = 45;
const TIPOS: Record<string, TipoDeCampo> = { string: "texto", list: "lista", boolean: "sim_nao", number: "numero", number_unit: "numero_unidade" };

type Bruto = Record<string, unknown>;

/** As tags vêm como objeto numa rota do ML e como lista em outra. */
const temTag = (a: Bruto, tag: string) => (Array.isArray(a.tags) ? a.tags.includes(tag) : Boolean((a.tags as Bruto | undefined)?.[tag]));
const valoresDe = (a: Bruto) => (Array.isArray(a.values) ? (a.values as Bruto[]) : []).map((v) => ({ id: String(v?.id ?? ""), nome: String(v?.name ?? "").trim() })).filter((v) => v.nome);

export function lerFicha(atributos: unknown): FichaDaCategoria {
  const lista = Array.isArray(atributos) ? (atributos as Bruto[]).filter((a) => a && typeof a === "object" && a.id) : [];
  const achar = (id: string) => lista.find((a) => String(a.id) === id);
  const modelo = achar("MODEL"), gtin = achar("GTIN"), motivo = achar("EMPTY_GTIN_REASON");
  const exigido = (a: Bruto) => temTag(a, "required") || temTag(a, "new_required");

  const semSuporte: string[] = [];
  const campos: (CampoDaFicha & { ordem: number })[] = [];
  lista.forEach((a, i) => {
    const id = String(a.id);
    if (FORA_DA_LISTA.has(id) || id.startsWith("SELLER_PACKAGE_") || temTag(a, "read_only") || temTag(a, "fixed") || temTag(a, "inferred")) return;
    const obrigatorio = exigido(a), condicional = temTag(a, "conditional_required");
    const tipo = TIPOS[String(a.value_type)];
    if (!tipo) { if (obrigatorio) semSuporte.push(String(a.name ?? id)); return; }
    if ((temTag(a, "hidden") || temTag(a, "vip_hidden") || temTag(a, "used_hidden")) && !obrigatorio && !condicional) return;
    const unidades = (Array.isArray(a.allowed_units) ? (a.allowed_units as Bruto[]) : []).map((u) => String(u?.name ?? u?.id ?? "")).filter(Boolean);
    const limite = Number(a.value_max_length ?? 0);
    const relevancia = Number(a.relevance ?? 2);
    campos.push({
      id, nome: String(a.name ?? id), tipo, obrigatorio, condicional,
      valores: valoresDe(a), unidades, varios: temTag(a, "multivalued"),
      ...(a.default_unit ? { unidadePadrao: String(a.default_unit) } : {}), ...(limite > 0 ? { limite } : {}),
      ordem: (obrigatorio ? 0 : condicional ? 1000 : 2000) + (relevancia === 1 ? 0 : 500) + i,
    });
  });
  campos.sort((x, y) => x.ordem - y.ordem);
  const limiteModelo = Number(modelo?.value_max_length ?? 0);
  return {
    campos: campos.slice(0, Math.max(MAX_CAMPOS, campos.filter((c) => c.obrigatorio).length)).map((c) => ({
      id: c.id, nome: c.nome, tipo: c.tipo, obrigatorio: c.obrigatorio, condicional: c.condicional, valores: c.valores, unidades: c.unidades, varios: c.varios,
      ...(c.unidadePadrao ? { unidadePadrao: c.unidadePadrao } : {}), ...(c.limite ? { limite: c.limite } : {}),
    })),
    modelo: { existe: Boolean(modelo), obrigatorio: modelo ? exigido(modelo) : false, ...(limiteModelo > 0 ? { limite: limiteModelo } : {}) },
    gtin: { existe: Boolean(gtin), obrigatorio: gtin ? exigido(gtin) : false, condicional: gtin ? temTag(gtin, "conditional_required") : false, motivos: motivo ? valoresDe(motivo) : [] },
    semSuporte,
  };
}

// ── resposta → atributo ─────────────────────────────────────────────────

export type AtributoML = { id: string; value_id?: string; value_name?: string | null };
type Resolvido = { ok: true; atributo: AtributoML } | { ok: false; motivo: string };

const igual = (t: string) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();

/** Como as pessoas escrevem a unidade → como o ML espera. */
const UNIDADES: Record<string, string[]> = {
  cm: ["centimetro", "centimetros", "cms"], mm: ["milimetro", "milimetros"], m: ["metro", "metros", "mt", "mts"], km: ["quilometro", "quilometros"],
  g: ["grama", "gramas", "gr", "grs"], kg: ["quilo", "quilos", "kilo", "kilos", "quilograma", "quilogramas", "kgs"], mg: ["miligrama", "miligramas"],
  l: ["litro", "litros", "lt", "lts"], ml: ["mililitro", "mililitros", "mls"], w: ["watt", "watts"], v: ["volt", "volts"], a: ["ampere", "amperes"],
  h: ["hora", "horas", "hs", "hr", "hrs"], min: ["minuto", "minutos", "mins"], s: ["segundo", "segundos"], dias: ["dia"], meses: ["mes"], anos: ["ano"],
  '"': ["polegada", "polegadas", "pol", "in"], "%": ["porcento", "por cento"],
};

function acharUnidade(escrita: string, campo: CampoDaFicha): string | null {
  const e = semAcento(escrita).trim();
  const direta = campo.unidades.find((u) => semAcento(u) === e);
  if (direta) return direta;
  return campo.unidades.find((u) => (UNIDADES[semAcento(u)] ?? []).includes(e)) ?? null;
}

const numeroLimpo = (t: string) => { const n = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."); return Number.isFinite(Number(n)) && n !== "" ? String(Number(n)) : null; };

export function resolverAtributo(campo: CampoDaFicha, resposta: string): Resolvido {
  const valor = resposta.replace(/\s+/g, " ").trim();
  if (!valor) return { ok: false, motivo: "sem resposta" };
  const casar = (t: string) => campo.valores.find((v) => igual(v.nome) === igual(t));

  if (campo.tipo === "sim_nao") {
    const sim = /^(sim|s|yes|true|tem|possui)$/i.test(valor), nao = /^(nao|n|no|false|nao tem)$/i.test(semAcento(valor));
    if (!sim && !nao) return { ok: false, motivo: "responda Sim ou Não" };
    const v = casar(sim ? "Sim" : "Não");
    return { ok: true, atributo: v?.id ? { id: campo.id, value_id: v.id, value_name: v.nome } : { id: campo.id, value_name: sim ? "Sim" : "Não" } };
  }
  if (campo.tipo === "numero") {
    const n = numeroLimpo(valor);
    return n ? { ok: true, atributo: { id: campo.id, value_name: n } } : { ok: false, motivo: "escreva só o número" };
  }
  if (campo.tipo === "numero_unidade") {
    const m = valor.replace(/^(?:aprox\.?|ate|até|cerca de)\s+/i, "").match(/^(\d+(?:[.,]\d+)*)\s*(.*)$/);
    const n = m ? numeroLimpo(m[1]) : null;
    if (!m || !n) return { ok: false, motivo: "comece pelo número" };
    const unidade = m[2] ? acharUnidade(m[2], campo) : campo.unidadePadrao ?? (campo.unidades.length === 1 ? campo.unidades[0] : null);
    if (!unidade) return { ok: false, motivo: `use uma destas unidades: ${campo.unidades.slice(0, 8).join(", ")}` };
    return { ok: true, atributo: { id: campo.id, value_name: `${n} ${unidade}` } };
  }

  const partes = campo.varios ? valor.split(/[,;]/).map((p) => p.trim()).filter(Boolean) : [valor];
  if (campo.tipo === "lista") {
    const achados = partes.map(casar);
    if (achados.some((v) => !v)) return { ok: false, motivo: "escolha uma das opções da lista" };
    return achados.length === 1 && achados[0]!.id ? { ok: true, atributo: { id: campo.id, value_id: achados[0]!.id, value_name: achados[0]!.nome } } : { ok: true, atributo: { id: campo.id, value_name: achados.map((v) => v!.nome).join(",") } };
  }
  if (campo.limite && valor.length > campo.limite) return { ok: false, motivo: `até ${campo.limite} letras` };
  const v = partes.length === 1 ? casar(valor) : undefined;
  return { ok: true, atributo: v?.id ? { id: campo.id, value_id: v.id, value_name: v.nome } : { id: campo.id, value_name: partes.join(",") } };
}

/** Dígito verificador de EAN-8, UPC-12, EAN-13 e GTIN-14. */
export function gtinValido(gtin: unknown): boolean {
  const g = String(gtin ?? "").replace(/\D/g, "");
  if (![8, 12, 13, 14].includes(g.length) || /^0+$/.test(g)) return false;
  const soma = [...g.slice(0, -1)].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === Number(g.at(-1));
}

/** Pacote pronto pra enviar, em cm e gramas inteiros (o ML não aceita vírgula). */
export type Pacote = { altura: number; largura: number; comprimento: number; peso: number };

export function lerPacote(bruto: unknown): Pacote | null {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const n = (v: unknown, max: number) => { const x = Math.ceil(Number(v)); return Number.isFinite(x) && x > 0 && x <= max ? x : 0; };
  const p = { altura: n(b.altura, 300), largura: n(b.largura, 300), comprimento: n(b.comprimento, 300), peso: n(b.peso, 100_000) };
  return p.altura || p.largura || p.comprimento || p.peso ? p : null;
}

export const pacoteCompleto = (p: Pacote | null | undefined): p is Pacote => Boolean(p && p.altura && p.largura && p.comprimento && p.peso);

export type EntradaDaFicha = {
  ficha: FichaDaCategoria;
  dados: readonly DadoDoProduto[];
  marca?: string;
  modelo?: string;
  sku?: string;
  gtin?: string;
  /** id de EMPTY_GTIN_REASON, quando não há código de barras. */
  motivoSemGtin?: string;
  pacote?: Pacote | null;
};

export const NOVO = "2230284";

/** Os atributos da publicação e o que ainda impede publicar. */
export function montarFicha(e: EntradaDaFicha): { atributos: AtributoML[]; achados: Achado[] } {
  const atributos: AtributoML[] = [];
  const achados: Achado[] = [];
  const porAtributo = new Map(e.dados.filter((d) => d.atributo).map((d) => [d.atributo!, d]));

  for (const nome of e.ficha.semSuporte) achados.push(bloqueia("ficha_sem_suporte", `Esta categoria exige "${nome}", que a aba ainda não preenche. Publique este produto pelo Mercado Livre.`));

  for (const campo of e.ficha.campos) {
    const d = porAtributo.get(campo.id);
    const valor = campo.id === "BRAND" ? String(e.marca ?? "").trim() || (d?.situacao === "confirmado" ? d.valor : "") : d?.situacao === "confirmado" ? d.valor : "";
    if (!valor) {
      if (d?.situacao === "nao_se_aplica" && !campo.obrigatorio) { atributos.push({ id: campo.id, value_id: "-1", value_name: null }); continue; }
      if (campo.obrigatorio) achados.push(bloqueia(`ficha_falta_${campo.id}`, d?.situacao === "a_confirmar" && d.valor ? `Confirme "${campo.nome}": o Mercado Livre exige.` : `Preencha "${campo.nome}": o Mercado Livre exige.`));
      continue;
    }
    const r = resolverAtributo(campo, valor);
    if (r.ok) atributos.push(r.atributo);
    else achados.push((campo.obrigatorio ? bloqueia : avisa)(`ficha_invalido_${campo.id}`, `"${campo.nome}": ${r.motivo}${campo.obrigatorio ? "." : ". Do jeito que está, este dado não vai pra ficha."}`, valor));
  }

  if (e.ficha.modelo.existe) {
    const modelo = String(e.modelo ?? "").trim();
    if (modelo) atributos.push({ id: "MODEL", value_name: modelo });
    else if (e.ficha.modelo.obrigatorio) achados.push(bloqueia("ficha_falta_MODEL", 'Preencha o campo "Modelo": o Mercado Livre exige.'));
  }

  const gtin = String(e.gtin ?? "").replace(/\D/g, "");
  if (gtin) {
    if (gtinValido(gtin)) atributos.push({ id: "GTIN", value_name: gtin });
    else achados.push(bloqueia("ficha_gtin_invalido", "O código de barras está errado: o último número não confere. Digite de novo olhando a embalagem.", gtin));
  } else if (e.ficha.gtin.obrigatorio) {
    achados.push(bloqueia("ficha_falta_GTIN", "Esta categoria exige o código de barras (os números embaixo das listras da embalagem)."));
  } else if (e.ficha.gtin.condicional) {
    const motivo = e.ficha.gtin.motivos.find((m) => m.id === e.motivoSemGtin);
    if (motivo) atributos.push({ id: "EMPTY_GTIN_REASON", value_id: motivo.id, value_name: motivo.nome });
    else achados.push(bloqueia("ficha_falta_GTIN", "Digite o código de barras da embalagem ou diga por que o produto não tem."));
  }

  const sku = String(e.sku ?? "").trim();
  if (sku) atributos.push({ id: "SELLER_SKU", value_name: sku });
  atributos.push({ id: "ITEM_CONDITION", value_id: NOVO, value_name: "Novo" });

  if (pacoteCompleto(e.pacote)) {
    atributos.push(
      { id: "SELLER_PACKAGE_HEIGHT", value_name: `${e.pacote.altura} cm` }, { id: "SELLER_PACKAGE_WIDTH", value_name: `${e.pacote.largura} cm` },
      { id: "SELLER_PACKAGE_LENGTH", value_name: `${e.pacote.comprimento} cm` }, { id: "SELLER_PACKAGE_WEIGHT", value_name: `${e.pacote.peso} g` },
    );
  } else achados.push(bloqueia("ficha_pacote", "Informe altura, largura, comprimento e peso do pacote pronto pra envio. O frete sai dessas medidas."));
  return { atributos, achados };
}
