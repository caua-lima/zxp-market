import { semAcento } from "./palavras";

/** Como as pessoas escrevem a unidade → a sigla que o ML usa. */
const COMO_ESCREVEM: Record<string, readonly string[]> = {
  cm: ["centimetro", "centimetros", "cms"], mm: ["milimetro", "milimetros"], m: ["metro", "metros", "mt", "mts"], km: ["quilometro", "quilometros"],
  g: ["grama", "gramas", "gr", "grs"], kg: ["quilo", "quilos", "kilo", "kilos", "quilograma", "quilogramas", "kgs"], mg: ["miligrama", "miligramas"],
  l: ["litro", "litros", "lt", "lts"], ml: ["mililitro", "mililitros", "mls"], w: ["watt", "watts"], v: ["volt", "volts"], a: ["ampere", "amperes"], mah: [],
  h: ["hora", "horas", "hs", "hr", "hrs"], min: ["minuto", "minutos", "mins"], s: ["segundo", "segundos", "seg"], dias: ["dia"], meses: ["mes"], anos: ["ano"],
  '"': ["polegada", "polegadas", "pol", "in"], "%": ["porcento", "por cento"], "°c": ["graus", "grau", "ºc"],
};

const PELA_ESCRITA = new Map(Object.entries(COMO_ESCREVEM).flatMap(([sigla, nomes]) => [[sigla, sigla] as const, ...nomes.map((n) => [n, sigla] as const)]));

/** "Centímetros" → "cm". Vazio quando a palavra não é unidade. */
export function siglaDaUnidade(escrita: unknown): string {
  return PELA_ESCRITA.get(semAcento(escrita).trim()) ?? "";
}
