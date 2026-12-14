// Decide se a importação automática da Via Verde ainda está por fazer.
//
// Antes usava-se `plataformas_configuracao.ultimo_sync`, mas esse campo avança
// logo que o robô ARRANCA (robot-execute) e outra vez em qualquer resposta do
// robô, mesmo de falha (robot-webhook). A 14/12/2026 o robô falhou às 04:00 e
// nunca mais foi repetido: para o sistema, a semana já estava sincronizada.
// Aqui só conta uma execução da fila que terminou bem ("completed").

export interface TentativaViaVerde {
  status: string;
  created_at: string;
}

// Até 4 tentativas por agendamento, com 2 h entre elas (ex.: 04h, 06h, 08h,
// 10h de segunda), para recuperar antes do envio dos resumos sem pagar
// execuções sem fim se o site da Via Verde mudar de vez.
export const MAX_TENTATIVAS_POR_AGENDAMENTO = 4;
export const HORAS_ENTRE_TENTATIVAS = 2;

export function viaVerdeDevida(
  momentoAgendadoMs: number,
  tentativas: TentativaViaVerde[],
  agoraMs: number,
): boolean {
  const desdeAgendamento = tentativas.filter(
    (t) => new Date(t.created_at).getTime() >= momentoAgendadoMs,
  );
  if (desdeAgendamento.some((t) => t.status === "completed")) return false;
  if (desdeAgendamento.length >= MAX_TENTATIVAS_POR_AGENDAMENTO) return false;

  const limiteRecente = agoraMs - HORAS_ENTRE_TENTATIVAS * 3_600_000;
  // Inclui as pendentes/em curso e as de antes do agendamento: uma tentativa
  // recente chega para esta passagem.
  return !tentativas.some((t) => new Date(t.created_at).getTime() > limiteRecente);
}
