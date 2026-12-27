import { beforeEach, describe, expect, it } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";
import { esquecerFretes, fretesPorPreco } from "./fretes-por-preco";

/** Números inventados. */
const pedido = (dia: string, preco: number, frete: number | null, i: number) => [`${dia}-${i}`, { status: "paid", shipping_id: `${dia}-${i}`, shipping_cost: frete, date_created: `${dia}T10:00:00.000-03:00`, items: [{ item_id: "MLB1", quantity: 1, unit_price: preco }] }] as const;
const AGORA = Date.parse("2026-03-20T15:00:00Z");
beforeEach(() => esquecerFretes());

describe("frete por preço", () => {
  it("lê os dias fechados uma vez, guarda, e no dia seguinte só lê o dia novo", async () => {
    const banco = bancoDeMemoria({ ml_orders: Object.fromEntries([pedido("2026-03-10", 19, 6, 1), pedido("2026-03-10", 19, 6, 2), pedido("2026-03-17", 15, 5, 3), pedido("2026-03-19", 19, 9, 4), pedido("2026-01-05", 19, 1, 5)]) });
    // O de 19/03 ainda pode mudar e o de janeiro é velho: ficam fora.
    expect(await fretesPorPreco(banco.db, "x", "2026-03-20", AGORA)).toEqual({ MLB1: [[19, 6, 2, "2026-03-10"], [15, 5, 1, "2026-03-17"]] });
    const antes = banco.leituras();
    await fretesPorPreco(banco.db, "x", "2026-03-20", AGORA + 1000);
    expect(banco.leituras()).toBe(antes);

    esquecerFretes();
    expect((await fretesPorPreco(banco.db, "x", "2026-03-21", AGORA + 86_400_000)).MLB1).toContainEqual([19, 9, 1, "2026-03-19"]);
    // O resumo guardado e o único pedido do dia novo.
    expect(banco.leituras() - antes).toBe(2);
  });
  it("o que foi guardado com a régua antiga é lido de novo", async () => {
    const banco = bancoDeMemoria({ robo_config: { fretes: { dias: JSON.stringify({ "2026-03-10": { MLB1: [[19, 99, 5]] } }) } }, ml_orders: Object.fromEntries([pedido("2026-03-10", 19, 6, 1)]) });
    expect(await fretesPorPreco(banco.db, "x", "2026-03-20", AGORA)).toEqual({ MLB1: [[19, 6, 1, "2026-03-10"]] });
  });
});
