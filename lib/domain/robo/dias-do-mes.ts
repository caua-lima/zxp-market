/** Quantos dias tem o mês de um dia AAAA-MM-DD. */
export const diasNoMesDe = (dia: string) => new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), 0)).getUTCDate();
