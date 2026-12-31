import { NextResponse } from "next/server";
import { mudancaDaDecisao } from "@/lib/domain/ads-mudar";
import { podeCapacidade } from "@/lib/domain/capacidades";
import { comHistorico } from "@/lib/domain/robo/historico-ficha";
import { analisarAds, momentoDe } from "@/lib/domain/robo/regras-ads";
import { resumoDaAnalise } from "@/lib/domain/robo/responder";
import { comRecados } from "@/lib/domain/robo/saber";
import { CABECALHO_EMPRESA } from "@/lib/empresas";
import { getAdminDb } from "@/lib/firebase/admin";
import { comTenant } from "@/lib/firebase/contexto-tenant";
import { lerAdsDoRobo } from "@/lib/robo/ads";
import { historicoDoRobo } from "@/lib/robo/historico";
import { lerTudoQueSabe } from "@/lib/robo/saber";
import { acessoDoWidget } from "@/lib/widget-acesso";

/**
 * O que o robô manda fazer em cada campanha, para a extensão do Chrome mostrar na tela
 * "Campanhas" do Mercado Livre (extensao-vigia-full/campanhas-ads.js). É a mesma decisão do
 * robô no Dash: mesma leitura de 5 dias, mesmas regras, mesmos recados do dono. Só leitura.
 *
 * Entra pelo código secreto da vigia, e só se ele for de um Master: aqui tem margem e lucro.
 * As rotas de dentro são chamadas com o segredo do servidor, porque a extensão não tem sessão.
 */
export const maxDuration = 60;
const resposta = (corpo: object, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, dono = await acessoDoWidget(q.get("t"));
  if (!dono) return resposta({ error: "nao_autorizado" }, 401);
  if (!podeCapacidade(dono.papel, undefined, "administrar")) return resposta({ error: "so_master" }, 403);
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return resposta({ error: "sem_segredo" }, 503);

  const ler = async () => {
    const interno = new Request(req.url, { headers: { authorization: `Bearer ${segredo}`, ...(dono.tenantId ? { [CABECALHO_EMPRESA]: dono.tenantId } : {}) } });
    const [r, t] = await Promise.all([lerAdsDoRobo(interno, dono.tenantId, { forcar: q.has("forcar") }), lerTudoQueSabe(getAdminDb())]);
    if (!r.ok) return null;
    const { ads } = r, campanhas = comRecados(ads.campanhas, t.saber, ads.hoje);
    // Sem o histórico, o motivo sai do mesmo jeito, só sem essas linhas.
    const h = await historicoDoRobo(getAdminDb(), { hoje: ads.hoje }).then((x) => x.h).catch(() => null);
    const analise = comHistorico(analisarAds(campanhas, momentoDe(ads.hoje, ads.hora, ads.regras), ads.regras), campanhas, h, ads.regras);
    const sugestoes = Object.fromEntries(analise.decisoes.map((d) => {
      const m = mudancaDaDecisao(d);
      return [d.id, { grupo: d.grupo, titulo: d.titulo, porque: d.porque, regra: d.regra, avisos: d.avisos, ...(d.historico ? { historico: d.historico } : {}), ...(m ? { campo: m.campo, de: m.de, para: m.para } : {}) }];
    }));
    return { em: ads.lidoEm, dias: ads.regras.dias, resumo: resumoDaAnalise(analise), treino: t.treino, campanhas: sugestoes };
  };
  const corpo = await (dono.tenantId ? comTenant(dono.tenantId, ler) : ler()).catch(() => null);
  return corpo ? resposta(corpo) : resposta({ error: "sem_leitura" }, 502);
}
