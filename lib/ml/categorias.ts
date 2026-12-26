import "server-only";
import { getMlAccessToken } from "@/app/api/ml/token";
import { lerFicha, type FichaDaCategoria } from "@/lib/domain/anuncio/ficha";
import type { SugestaoDeCategoria } from "@/lib/domain/anuncio/ia";
import { LIMITE_TITULO } from "@/lib/domain/anuncio/titulo";
import { fetchML } from "./fetch-ml";

/**
 * Categoria do Mercado Livre: qual combina com o produto e o que ela exige.
 *
 * Tudo aqui muda raramente, então fica guardado na memória do servidor por 6
 * horas: montar dez anúncios da mesma categoria faz uma leitura só no ML.
 */

const API = "https://api.mercadolibre.com";
const VALE_MS = 6 * 60 * 60 * 1000;
const guardado = new Map<string, { ate: number; valor: unknown }>();

async function lembrar<T>(chave: string, buscar: () => Promise<T>): Promise<T> {
  const g = guardado.get(chave);
  if (g && g.ate > Date.now()) return g.valor as T;
  const valor = await buscar();
  if (guardado.size > 200) guardado.clear();
  guardado.set(chave, { ate: Date.now() + VALE_MS, valor });
  return valor;
}

export class FalhaDaCategoria extends Error {}

async function ler(caminho: string): Promise<unknown> {
  const token = await getMlAccessToken().catch(() => null);
  if (!token) throw new FalhaDaCategoria("A conta do Mercado Livre está desconectada. Conecte de novo na aba Acesso.");
  const r = await fetchML(`${API}${caminho}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" }).catch(() => null);
  if (!r?.ok) throw new FalhaDaCategoria(r?.status === 404 ? "O Mercado Livre não achou esta categoria." : "O Mercado Livre não respondeu. Tente de novo em instantes.");
  return r.json();
}

type Bruto = Record<string, unknown>;
/** As categorias que o próprio ML sugere pro nome do produto, da mais provável pra menos. */
export async function sugerirCategorias(busca: string): Promise<SugestaoDeCategoria[]> {
  const q = busca.replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.length < 3) return [];
  return lembrar(`busca:${q.toLowerCase()}`, async () => {
    const lista = (await ler(`/sites/MLB/domain_discovery/search?limit=8&q=${encodeURIComponent(q)}`)) as Bruto[];
    const vistas = new Set<string>();
    return (Array.isArray(lista) ? lista : []).map((d) => ({ id: String(d.category_id ?? ""), nome: String(d.category_name ?? ""), dominio: String(d.domain_name ?? "") }))
      .filter((c) => /^MLB\d+$/.test(c.id) && !vistas.has(c.id) && Boolean(vistas.add(c.id)));
  });
}

export type CategoriaLida = { id: string; nome: string; caminho: string; limiteTitulo: number; maxFotos: number; aceitaAnuncio: boolean; /** O tipo de produto, como o catálogo do ML chama: "MLB-DRYING_RACKS". */ dominio: string; ficha: FichaDaCategoria };

export async function lerCategoria(id: string): Promise<CategoriaLida> {
  if (!/^MLB\d{1,12}$/.test(id)) throw new FalhaDaCategoria("Este código de categoria não existe.");
  return lembrar(`categoria:${id}`, async () => {
    const [cat, atributos] = (await Promise.all([ler(`/categories/${id}`), ler(`/categories/${id}/attributes`)])) as [Bruto, unknown];
    const ajustes = (cat.settings ?? {}) as Bruto, caminho = Array.isArray(cat.path_from_root) ? (cat.path_from_root as Bruto[]).map((p) => String(p.name ?? "")) : [];
    const filhas = Array.isArray(cat.children_categories) ? cat.children_categories.length : 0;
    return {
      id, nome: String(cat.name ?? id), caminho: caminho.join(" › "), limiteTitulo: Number(ajustes.max_title_length) || LIMITE_TITULO, maxFotos: Number(ajustes.max_pictures_per_item) || 12,
      // Categoria com filhas é só um degrau: o anúncio vai numa das de baixo.
      aceitaAnuncio: filhas === 0 && ajustes.listing_allowed !== false, dominio: String(ajustes.catalog_domain ?? ""), ficha: lerFicha(atributos),
    };
  });
}

/** Só pros testes: cada um começa sem nada guardado. */
export const esquecerCategorias = () => guardado.clear();
