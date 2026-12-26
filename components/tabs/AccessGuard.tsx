"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { useAuth } from "@/lib/firebase/auth-context";
import {
  bootstrapAccessOwner,
  carregarEmpresaDaSessao,
  checkAccess,
  getAccessBootstrap,
  modoEmpresaAtivo,
} from "@/lib/firebase/data";
import { papelDe, podeVerAba, type AccessEntry, type Papel, type PermissionTab } from "@/lib/domain/types";
import { cadastroAbertoNaTela } from "@/lib/marca";
import { podeCapacidade } from "@/lib/domain/capacidades";
import CriarEmpresa from "@/components/CriarEmpresa";
import { FaixaVerComo } from "@/components/VerComo";
import CrieSuaSenha from "@/components/CrieSuaSenha";
import TelaDeAviso from "@/components/TelaDeAviso";
import { verificarAteResponder } from "@/lib/domain/verificacao-de-acesso";

/** "Ver como": a pessoa cuja visão o Master está olhando (components/VerComo.tsx). */
export type VisaoSimulada = { email: string; displayName: string; papel: Papel };
const CHAVE_VER_COMO = "zxpmarket:verComo";

function lerVisaoSalva(): VisaoSimulada | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(CHAVE_VER_COMO) ?? "null") as VisaoSimulada | null;
    return v && typeof v.email === "string" && typeof v.papel === "string" ? v : null;
  } catch {
    return null;
  }
}

type AccessInfo = {
  role: AccessEntry["role"];
  email: string;
  isOwner: boolean;
  /**
   * Nome de exibição vindo do registro de acesso (controleAcesso), o mesmo
   * que aparece na aba Acesso — não o `displayName` do Firebase Auth, que
   * fica vazio pra quem nunca logou com Google (ex.: login por e-mail/senha
   * criado pelo owner) e nesse caso a saudação do Dashboard caía pro e-mail
   * inteiro. Cai pro e-mail só se nem o registro de acesso tiver nome.
   */
  displayName: string;
  /** Edição de tudo-ou-nada (Acesso, Tarefas via regra própria, e qualquer tela ainda não migrada pro granular). */
  canEdit: boolean;
  /** Edição granular por aba — sempre true pro owner; pro partner, depende de permissoesEdicao. */
  canEditTab: (tab: PermissionTab) => boolean;
  /** Papel efetivo, já normalizado (registros legados viram "partner"). */
  papel: Papel;
  /**
   * Este papel alcança esta aba? `member` só vê o Dashboard — a regra mora em
   * lib/domain/types (podeVerAba), pra navegação, proteção da aba ativa e as
   * regras do Firestore não terem três cópias que divergem.
   */
  podeVer: (aba: string) => boolean;
  /**
   * De quem é a visão: o próprio e-mail, ou o da pessoa que o Master está
   * olhando ("ver como"). Use pra FILTRAR o que aparece; pra gravar autoria
   * use `email`, que é sempre de quem está logado.
   */
  emailVisto: string;
  /** O logado é o Master, mesmo vendo como outra pessoa (o seletor e a faixa dependem disso). */
  donoDeVerdade: boolean;
  visao: VisaoSimulada | null;
  verComo: (v: VisaoSimulada | null) => void;
};
const AccessCtx = createContext<AccessInfo>({
  // Default do contexto é o papel de MENOR poder: se algo renderizar fora do
  // provider, não pode ser por engano que a tela abre.
  role: "member", email: "", isOwner: false, displayName: "", canEdit: false,
  canEditTab: () => false, papel: "member", podeVer: () => false,
  emailVisto: "", donoDeVerdade: false, visao: null, verComo: () => {},
});
export function useAccess() {
  return useContext(AccessCtx);
}

type AccessResult = {
  email: string;
  granted: boolean;
  entry: AccessEntry | null;
};

type AccessCache = AccessResult & {
  checkedAt: number;
};

// sessionStorage com TTL curto: renomear o prefixo só descarta o cache, que se
// refaz na primeira checagem. Por isso este não precisa de migração — ao
// contrário das chaves de localStorage, que guardam dado do usuário
// (ver lib/storage.ts).
const ACCESS_CACHE_PREFIX = "zxpmarket:access:";
const ACCESS_CACHE_TTL_MS = 10 * 60 * 1000;

function getAccessCacheKey(email: string) {
  return `${ACCESS_CACHE_PREFIX}${email}`;
}

function readCachedAccess(email: string): AccessResult | null {
  if (typeof window === "undefined" || !email) return null;

  try {
    const raw = window.sessionStorage.getItem(getAccessCacheKey(email));
    if (!raw) return null;

    const cached = JSON.parse(raw) as AccessCache;
    if (cached.email !== email) return null;
    // Só o "liberado" adianta a tela. Um "negado" guardado é conferido de novo
    // antes de aparecer: o cadastro pode ter sido criado há um minuto.
    if (!cached.granted) return null;
    if (Date.now() - cached.checkedAt > ACCESS_CACHE_TTL_MS) return null;

    return {
      email: cached.email,
      granted: cached.granted,
      entry: cached.entry,
    };
  } catch {
    return null;
  }
}

function writeCachedAccess(result: AccessResult) {
  if (typeof window === "undefined" || !result.email) return;

  try {
    const cached: AccessCache = {
      ...result,
      checkedAt: Date.now(),
    };
    window.sessionStorage.setItem(
      getAccessCacheKey(result.email),
      JSON.stringify(cached),
    );
  } catch {
    // ignore cache write failures
  }
}

/**
 * Wraps the app — only renders children when the signed-in user
 * has an entry in the accessControl collection.
 *
 * Security note: Firestore rules must also restrict reads/writes to
 * authenticated users whose email exists in /accessControl/{email}.
 * This component is a UX guard only; real security is in Firestore rules.
 */
export function AccessGuard({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const [access, setAccess] = useState<AccessResult | null>(null);
  /** A conferência falhou (sem conexão), o que é diferente de ter sido negada. */
  const [falha, setFalha] = useState<{ email: string; vezes: number; tentando: boolean } | null>(null);
  const tentarAgora = useRef<() => void>(() => {});
  // "Ver como" do Master — lido da aba do navegador; só vale pra quem é Master de verdade.
  const [visaoSalva, setVisaoSalva] = useState<VisaoSimulada | null>(() => (typeof window === "undefined" ? null : lerVisaoSalva()));
  const verComo = (v: VisaoSimulada | null) => {
    try {
      if (v) window.sessionStorage.setItem(CHAVE_VER_COMO, JSON.stringify(v));
      else window.sessionStorage.removeItem(CHAVE_VER_COMO);
    } catch { /* sem storage: vale só até recarregar */ }
    setVisaoSalva(v);
  };

  useEffect(() => {
    if (!user) return;

    const email = user.email?.toLowerCase() ?? "";
    let cancelled = false;

    async function check(u: User, cached: AccessResult | null) {
      if (!email) {
        if (!cancelled) {
          setAccess((prev) =>
            prev && prev.email === "" ? prev : { email: "", granted: false, entry: null },
          );
        }
        return;
      }

      /**
       * Modo empresa (segundo cliente): primeiro descobre a EMPRESA de quem
       * logou (o servidor sabe; o navegador não lê memberships). Sem empresa,
       * sem acesso. O "bootstrap" do primeiro dono é do modelo de empresa
       * única — empresa nova nasce pelo script de criação, com dono.
       */
      const modoEmpresa = modoEmpresaAtivo();
      if (modoEmpresa) {
        const empresa = await carregarEmpresaDaSessao();
        if (cancelled) return;
        if (!empresa) {
          setAccess((prev) =>
            prev && prev.email === email && prev.granted === false ? prev : { email, granted: false, entry: null },
          );
          return;
        }
      }

      const bootstrap = modoEmpresa ? { ownerEmail: "" } : await getAccessBootstrap();
      if (cancelled) return;

      if (!bootstrap) {
        /**
         * O navegador PEDE o bootstrap; quem decide e o servidor.
         *
         * Este bloco gravava `role: "owner"` direto, e as regras do Firestore
         * permitiam isso a qualquer autenticado enquanto o config nao
         * existisse. Quem abrisse o app logado virava dono do painel.
         *
         * Recusa nao vira acesso: cai no fluxo normal de "sem permissao".
         */
        const erro = await bootstrapAccessOwner();
        if (cancelled) return;
        if (!erro) {
          const newEntry: AccessEntry = {
            email,
            role: "owner",
            displayName: u.displayName ?? undefined,
            photoURL: u.photoURL ?? undefined,
          };
          const nextAccess = { email, granted: true, entry: newEntry };
          writeCachedAccess(nextAccess);
          setAccess((prev) =>
            prev && prev.email === email && prev.granted === true ? prev : nextAccess,
          );
          return;
        }
        setAccess((prev) =>
          prev && prev.email === email && prev.granted === false
            ? prev
            : { email, granted: false, entry: null },
        );
        return;
      }

      // Sincroniza o nome de exibição do Google — mas NÃO a foto: o usuário
      // pode ter subido uma foto customizada (comprimida, guardada no
      // Firestore), e sincronizar a do Google aqui sobrescreveria ela toda
      // vez que a sessão recarregasse.
      if (cached?.granted) {
        if (u.displayName) {
          import("@/lib/firebase/data").then(({ updateAccessEntry }) =>
            updateAccessEntry(email, { displayName: u.displayName ?? undefined }),
          );
        }
      }

      const found = await checkAccess(email);
      if (cancelled) return;

      if (!cancelled) {
        if (found) {
          if (u.displayName) {
            import("@/lib/firebase/data").then(({ updateAccessEntry }) =>
              updateAccessEntry(email, { displayName: u.displayName ?? undefined }),
            );
          }
          const nextAccess = { email, granted: true, entry: found };
          writeCachedAccess(nextAccess);
          setAccess((prev) =>
            prev && prev.email === email && prev.granted === true && prev.entry === found
              ? prev
              : nextAccess,
          );
        } else {
          const nextAccess = { email, granted: false, entry: null };
          writeCachedAccess(nextAccess);
          setAccess((prev) =>
            prev && prev.email === email && prev.granted === false ? prev : nextAccess,
          );
        }
      }
    }

    function negar() {
      if (cancelled) return;
      const nextAccess = { email, granted: false, entry: null };
      writeCachedAccess(nextAccess);
      setAccess(nextAccess);
    }

    function hydrateAndCheck(u: User) {
      /**
       * Modo empresa: o acesso em cache NÃO libera a tela. Ele não diz de qual
       * empresa é (nem de qual modo — um "liberado" da operação antiga ficava
       * no sessionStorage), e a tela abriria antes de o navegador saber a
       * empresa: o primeiro componente que lê o banco quebrava (achado na
       * verificação do cadastro, S24). A conferência roda sempre; custa o
       * "Verificando acesso…" por um instante.
       */
      const cached = modoEmpresaAtivo() ? null : readCachedAccess(email);

      if (!cancelled) {
        setAccess(cached ?? null);
        setFalha(null);
      }

      /**
       * Falha não é recusa (lib/domain/verificacao-de-acesso.ts): quem já estava
       * com a tela aberta pelo cache continua nela, e quem não estava vê o
       * aviso de conexão enquanto a conferência se repete.
       */
      return verificarAteResponder({
        conferir: () => check(u, cached),
        aoRecusar: negar,
        aoFalhar: (vezes) => setFalha({ email, vezes, tentando: false }),
        aoTentar: () => setFalha((f) => (f ? { ...f, tentando: true } : f)),
      });
    }

    const verificacao = hydrateAndCheck(user);
    tentarAgora.current = verificacao.agora;
    window.addEventListener("online", verificacao.agora);

    return () => {
      cancelled = true;
      verificacao.parar();
      window.removeEventListener("online", verificacao.agora);
    };
  }, [user]);

  if (!user) return null; // LoginCard handles unauthenticated state

  const currentEmail = user.email?.toLowerCase() ?? "";
  const isPending = !access || access.email !== currentEmail;

  if (isPending && falha?.email === currentEmail) {
    return <SemConexaoScreen vezes={falha.vezes} tentando={falha.tentando} onTentar={() => tentarAgora.current()} onLogout={signOut} />;
  }
  if (isPending) return <LoadingScreen />;
  if (!access.granted) {
    // S24: com o cadastro aberto, quem ainda não tem empresa cria a sua.
    if (cadastroAbertoNaTela() && currentEmail) return <CriarEmpresa user={user} onSair={signOut} />;
    return <DeniedScreen onLogout={signOut} userEmail={user.email ?? ""} />;
  }

  // Senha provisória (Sócio no primeiro login): antes de tudo, a pessoa cria a dela.
  // Só pra quem entrou com e-mail/senha — quem usa Google não tem senha pra trocar.
  const entrouComSenha = user.providerData.some((p) => p.providerId === "password");
  if (access.entry?.trocarSenha === true && entrouComSenha) {
    return (
      <CrieSuaSenha
        nome={access.entry.displayName || currentEmail}
        onSair={signOut}
        onPronto={() => {
          try { window.sessionStorage.removeItem(getAccessCacheKey(currentEmail)); } catch { /* sem storage */ }
          window.location.reload();
        }}
      />
    );
  }

  const role = access.entry?.role ?? "colaborador";
  const papelReal = papelDe(role);
  const donoDeVerdade = papelReal === "owner";
  // "Ver como": só o Master simula; pra qualquer outro, uma visão salva é ignorada.
  // Pessoa: o e-mail dela. Só o perfil: o próprio e-mail com outro papel.
  const visao = donoDeVerdade && visaoSalva && (visaoSalva.email !== currentEmail || visaoSalva.papel !== "owner") ? visaoSalva : null;
  const papel = visao ? visao.papel : papelReal;
  const isOwner = papel === "owner"; // só o owner edita tudo; os demais são leitura por padrão
  const permissoes = visao ? [] : access.entry?.permissoesEdicao ?? [];
  /**
   * Member nunca edita, mesmo que um `permissoesEdicao` tenha sobrado de
   * quando a conta era colaborador. O papel manda sobre a lista.
   */
  const canEditTab = (tab: PermissionTab) =>
    isOwner || (papel === "partner" && permissoes.includes(tab));
  // Etiquetas não é aba de papel: Colaborador usa (pelo /tarefas) e o Sócio só se o owner liberar.
  const podeVer = (aba: string) =>
    aba === "etiquetas" ? podeCapacidade(papel, permissoes, "usar_etiquetas")
      // Atendimento: todo o time (atender_clientes) — a mesma capacidade que a API exige.
      : aba === "atendimento" ? podeCapacidade(papel, permissoes, "atender_clientes")
      // Criar anúncio: a equipe monta (em /anuncios), o Sócio também; publicar é só do dono.
      : aba === "criar-anuncio" ? podeCapacidade(papel, permissoes, "criar_anuncio")
      : podeVerAba(papel, aba);
  const displayName = visao ? visao.displayName : access.entry?.displayName || user.displayName || currentEmail;
  return (
    <AccessCtx.Provider value={{
      role: visao ? visao.papel : role, email: currentEmail, isOwner, displayName, canEdit: isOwner, canEditTab, papel, podeVer,
      emailVisto: visao ? visao.email : currentEmail, donoDeVerdade, visao, verComo,
    }}>
      {visao && <FaixaVerComo visao={visao} onVoltar={() => { verComo(null); if (visao.papel === "equipe") window.location.assign("/"); }} />}
      {children}
    </AccessCtx.Provider>
  );
}

function LoadingScreen() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        flexDirection: "column",
        gap: 16,
        color: "var(--muted)",
      }}
    >
      <div style={{ fontSize: "2rem", animation: "spin 1s linear infinite" }}>
        
      </div>
      <p style={{ fontSize: ".9rem" }}>Verificando acesso…</p>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

/** A conferência do acesso não teve resposta. Repete sozinha; os botões são pra quem não quer esperar. */
function SemConexaoScreen({ vezes, tentando, onTentar, onLogout }: { vezes: number; tentando: boolean; onTentar: () => void; onLogout: () => void }) {
  return (
    <TelaDeAviso
      codigo="Sem conexão"
      titulo="Não consegui confirmar seu acesso"
      texto={`O banco de dados não respondeu. É falha de conexão, não falta de permissão. Estou tentando de novo, e o app abre assim que voltar.${vezes >= 3 ? " Se o app estiver aberto em outra aba, feche a outra." : ""}`}
      acoes={
        <>
          <button type="button" className="btn btn-primary" onClick={onTentar} disabled={tentando}>{tentando ? "Tentando…" : "Tentar agora"}</button>
          <button type="button" className="btn btn-ghost" onClick={onLogout}>Trocar conta / Sair</button>
        </>
      }
    />
  );
}

function DeniedScreen({
  onLogout,
  userEmail,
}: {
  onLogout: () => void;
  userEmail: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        padding: "0 16px",
      }}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          padding: "40px 32px",
          maxWidth: 400,
          width: "100%",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: "3rem", marginBottom: 16 }}></div>
        <h2
          style={{
            fontSize: "1.2rem",
            fontWeight: 700,
            marginBottom: 8,
            color: "var(--text)",
          }}
        >
          Acesso não autorizado
        </h2>
        <p
          style={{
            fontSize: ".88rem",
            color: "var(--muted)",
            lineHeight: 1.6,
            marginBottom: 8,
          }}
        >
          A conta <strong style={{ color: "var(--text)" }}>{userEmail}</strong>{" "}
          não possui permissão para acessar este sistema.
        </p>
        <p
          style={{
            fontSize: ".82rem",
            color: "var(--muted)",
            marginBottom: 24,
          }}
        >
          Entre em contato com o administrador para solicitar acesso.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onLogout}
          style={{ width: "100%", justifyContent: "center" }}
        >
          Trocar conta / Sair
        </button>
      </div>
    </div>
  );
}