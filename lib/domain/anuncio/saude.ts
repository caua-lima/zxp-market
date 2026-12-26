/**
 * Promessa de saúde no texto do anúncio.
 *
 * Dizer que previne ou trata doença é coisa de remédio registrado. Em alimento
 * a Anvisa proíbe até no anúncio (Decreto-Lei 986/1969, arts. 21 a 23, e RDC
 * 727/2022, art. 4º), e o Mercado Livre pode tirar do ar.
 *
 *   - `doenca`: promete efeito contra doença. A correção tira.
 *   - `corpo`: promete efeito no corpo. Algumas o rótulo autoriza, então quem
 *     decide é a pessoa.
 *
 * Só conta promessa: "pessoas com pressão alta devem moderar" e "não previne
 * doenças" passam. E curar cuia não é curar gente.
 *
 * Puro, sem imports.
 */
export type Promessa = { tipo: "doenca" | "corpo"; inicio: number; fim: number };

/** O que faz a frase ser promessa, e não aviso. */
const CONTRA = [
  "previn\\w*", "preven(?:ir|cao)\\w*", "combat\\w*", "cura[mr]?", "trata[mr]?(?!-se)", "tratamento", "elimin\\w*", "reduz\\w*", "alivi\\w*", "diminu\\w*", "control(?:a|am|ar|ando)", "regula\\w*",
  "evita[mr]?", "proteg\\w*", "revert\\w*", "ajud(?:a|am|ar|ando)", "auxili\\w*", "contra(?!\\s?-?\\s?indica)",
].join("|");
const DOENCA = [
  "cancer\\w*", "tumor\\w*", "doencas?", "diabet\\w*", "glicemi\\w*", "glicemico", "obesidade", "gripes?", "resfriados?", "infecc\\w*", "inflamac\\w*", "reumat\\w*", "artrit\\w*", "artros\\w*", "colesterol",
  "triglicer\\w*", "hipertens\\w*", "pressao alta", "insonia", "ansiedade", "depress\\w*", "gastrit\\w*", "osteoporos\\w*", "anemia", "trombos\\w*", "alzheimer", "micotic\\w*", "micoses?", "funcoes sexuais",
  "impotencia", "enxaqueca", "bronquit\\w*", "sinusit\\w*", "rinit\\w*", "asma",
].join("|");
/** "Anticancerígeno" já é a promessa inteira. Antibacteriano sozinho não: tábua e meia podem ser. */
const ANTI = "anti-?r?(?:cancer|tumor|diabet|obes|reumat|hipertens|depress)\\w*|hipocolesterol\\w*";

const MELHORA = "ajud(?:a|am|ar|ando)|auxili\\w*|melhor\\w*|aument\\w*|aceler\\w*|facilit\\w*|favorec\\w*|estimul\\w*|fortalec\\w*|desenvolv\\w*|regulari[sz]\\w*|ativ[ao]\\w*";
const NO_ORGANISMO = "memoria(?! (?:ram|interna|do))|circulacao(?! d[eo] ar)|ritmo cardiaco|gasto calorico|metabolismo|digest\\w+|evacuacao|miccao|faculdades? mentais|defesas do (?:corpo|organismo)|atividade (?:fisica|mental)|libido|testosterona|respiracao";
const CORPO = [
  "emagrec\\w*", "perda de peso", "perder peso", "queima\\w*(?: de| a)? gorduras?", "elimina\\w* (?:toxinas?|gorduras?)", "detox\\w*", "sistema imunologico", "imunidade", "laxante\\w*", "diuretic\\w*",
  "regeneracao celular", "radicais livres", "envelhecimento precoce", `(?:${MELHORA})(?=\\W)[^.;!?\\n]{0,40}?\\b(?:${NO_ORGANISMO})`,
  "cura[mr]?(?! (?:d?[ao]s? |de )?(?:cuia|porongo|bomba|panela|frigideira|chapa|queijo|resina|tinta|cola|uv|rapida|total|completa)\\b)",
].join("|");

const re = (corpo: string) => new RegExp(`\\b(?:${corpo})(?!\\w)`, "g");
const CONTRA_DOENCA = re(`${ANTI}|(?:${CONTRA})(?=\\W)[^.;!?\\n]{0,60}?\\b(?:${DOENCA})`);
const NO_CORPO = re(CORPO);
/** "Não previne", "não deve ser usado para tratar". "Não contém açúcar e previne…" continua sendo promessa. */
const NEGADO = /\bnao(?!\s+(?:contem|tem|possui|leva|ha)\b)(?:\s+[\w-]+){0,5}\s*$|\btempo de\s*$/;
const FIM_DE_FRASE = [".", ";", "!", "?", "\n"];

/** Sem acento e minúsculo, letra por letra: a posição de cada uma continua a do texto original. */
const plano = (t: string) => t.split("").map((c) => c.normalize("NFD").charAt(0).toLowerCase() || c).join("");
const comecoDaFrase = (t: string, i: number) => (i <= 0 ? 0 : Math.max(...FIM_DE_FRASE.map((s) => t.lastIndexOf(s, i - 1))) + 1);

export function promessasDeSaude(texto: string): Promessa[] {
  const t = plano(texto), achadas: Promessa[] = [];
  for (const [r, tipo] of [[CONTRA_DOENCA, "doenca"], [NO_CORPO, "corpo"]] as const) {
    for (const m of t.matchAll(r)) {
      const inicio = m.index, fim = inicio + m[0].length;
      if (NEGADO.test(t.slice(comecoDaFrase(t, inicio), inicio)) || achadas.some((a) => inicio < a.fim && fim > a.inicio)) continue;
      achadas.push({ tipo, inicio, fim });
    }
  }
  return achadas.sort((a, b) => a.inicio - b.inicio);
}

/** A frase onde a promessa está. Se for comprida, só o pedaço em volta. */
function trecho(texto: string, p: Promessa): string {
  const antes = comecoDaFrase(texto, p.inicio), depois = texto.slice(p.fim).search(/[.;!?\n]/), ate = depois < 0 ? texto.length : p.fim + depois;
  if (ate - antes <= 100) return texto.slice(antes, ate).replace(/^[\s\-•*]+/, "").trim();
  const de = Math.max(antes, texto.lastIndexOf(" ", Math.max(antes, p.inicio - 24)) + 1), limite = Math.max(p.fim, de + 85);
  const corte = ate <= limite + 15 ? ate : Math.max(p.fim, texto.lastIndexOf(" ", limite));
  return `${de > antes ? "…" : ""}${texto.slice(de, corte).trim()}${corte < ate ? "…" : ""}`;
}

/** Pra texto curto (título, campo Modelo, imagem): a promessa mais grave e o recado, ou `null`. */
export function avisoDeSaude(texto: string): { trecho: string; recado: string } | null {
  const achadas = promessasDeSaude(texto), p = achadas.find((a) => a.tipo === "doenca") ?? achadas[0];
  if (!p) return null;
  const trecho = texto.slice(p.inicio, p.fim);
  return { trecho, recado: p.tipo === "doenca" ? `"${trecho}" promete efeito contra doença. A Anvisa proíbe em alimento, e o anúncio pode sair do ar.` : `"${trecho}" promete efeito no corpo. Só deixe se estiver no rótulo.` };
}

/** As frases de um tipo, sem repetir: a mesma linha pode prometer duas vezes. */
export function trechosDeSaude(texto: string, tipo: Promessa["tipo"]): string[] {
  const vistos: string[] = [];
  for (const p of promessasDeSaude(texto)) { if (p.tipo !== tipo) continue; const f = trecho(texto, p); if (!vistos.some((v) => v.includes(f.replace(/…/g, "")))) vistos.push(f); }
  return vistos;
}
