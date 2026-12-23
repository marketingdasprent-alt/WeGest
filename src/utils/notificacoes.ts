import type { Notificacao } from '@/types/notificacao';

// O mapa mantém cada tipo com um destino honesto; tipos novos usam o fallback.
export const TIPOS_NOTIFICACAO = [
  'assistencia_ticket_aberto',
  'assistencia_ticket_aberto_demasiado_tempo',
  'assistencia_ticket_resolvido',
  'cartao_frota_alterado',
  'contrato_alterado',
  'cobranca_em_atraso',
  'cobranca_gerada',
  'custo_sem_viatura',
  'contrato_renting_criado',
  'contrato_renting_fechado_com_danos',
  'contrato_renting_renovacao_proxima',
  'contrato_renting_sem_checkin',
  'escalonamento',
  'invoice_nao_enviada_ao_cliente',
  'lead_novo',
  'motorista_candidatura_parada',
  'motorista_carta_expirando',
  'motorista_documento_enviado',
  'motorista_documento_pendente',
  'motorista_ficha_incompleta',
  'motorista_km_registado',
  'motorista_licenca_tvde_expirando',
  'motorista_pendente',
  'motorista_recibo_por_validar',
  'motorista_reparacao_cobranca',
  'pedido_troca_kms',
  'plataforma_semana_em_falta',
  'recibo_anulado',
  'seguranca_login_suspeito',
  'sistema_job_falhou',
  'sistema_limite_email_atingido',
  'utilizador_criado',
  'viatura_disponivel',
  'viatura_extintor_expirando',
  'viatura_inspecao_expirando',
  'viatura_iuc_a_pagar',
  'viatura_manutencao_preventiva_expirando',
  'viatura_seguro_expirando',
] as const;

export type TipoNotificacao = (typeof TIPOS_NOTIFICACAO)[number];

interface DestinoNotificacao {
  label: string;
  rota: string;
  especificaPor?: 'viatura_id' | 'candidatura_id';
  /** A rota daqui vale mais do que o `link` gravado pelo motor. */
  ignoraLinkDoMotor?: boolean;
}

const DESTINOS: Record<TipoNotificacao, DestinoNotificacao> = {
  // ── Viaturas ────────────────────────────────────────────────────────────
  viatura_disponivel: { label: 'Ver viatura', rota: '/viaturas', especificaPor: 'viatura_id' },
  viatura_seguro_expirando: {
    label: 'Ver viatura',
    rota: '/viaturas',
    especificaPor: 'viatura_id',
  },
  viatura_inspecao_expirando: {
    label: 'Ver viatura',
    rota: '/viaturas',
    especificaPor: 'viatura_id',
  },
  viatura_extintor_expirando: {
    label: 'Ver viatura',
    rota: '/viaturas',
    especificaPor: 'viatura_id',
  },
  viatura_iuc_a_pagar: { label: 'Ver viatura', rota: '/viaturas', especificaPor: 'viatura_id' },
  viatura_manutencao_preventiva_expirando: {
    label: 'Ver viatura',
    rota: '/viaturas',
    especificaPor: 'viatura_id',
  },

  // ── Motoristas ──────────────────────────────────────────────────────────
  motorista_pendente: {
    label: 'Ver candidatura',
    rota: '/motoristas/candidaturas',
    especificaPor: 'candidatura_id',
  },
  motorista_candidatura_parada: {
    label: 'Ver candidatura',
    rota: '/motoristas/candidaturas',
    especificaPor: 'candidatura_id',
  },
  motorista_carta_expirando: { label: 'Ver motorista', rota: '/motoristas' },
  motorista_licenca_tvde_expirando: { label: 'Ver motorista', rota: '/motoristas' },
  // O trigger preenche `link` com /motoristas/<id>?tab=documentos; a rota base
  // é só rede de segurança para linhas sem link.
  motorista_documento_pendente: { label: 'Ver documentos', rota: '/motoristas' },
  // Avisos que eram e-mail para a equipa; o trigger grava sempre o link.
  motorista_documento_enviado: { label: 'Ver documentos', rota: '/motoristas' },
  motorista_km_registado: { label: 'Ver viatura', rota: '/viaturas' },
  // Notificações do motorista seguem para o portal, não para uma rota de staff.
  motorista_ficha_incompleta: { label: 'Completar ficha', rota: '/motorista/painel' },
  motorista_reparacao_cobranca: { label: 'Ver conta', rota: '/motorista/painel' },

  // ── Contratos e reservas ────────────────────────────────────────────────
  // Sem link do motor de propósito (a supressão por «aviso em aberto» esconderia
  // a 2.ª alteração atrás da 1.ª); a mensagem diz qual é o contrato.
  contrato_alterado: { label: 'Ver contratos', rota: '/contratos' },
  contrato_renting_criado: { label: 'Ver contrato', rota: '/renting/contratos' },
  contrato_renting_fechado_com_danos: { label: 'Ver contrato', rota: '/renting/contratos' },
  contrato_renting_renovacao_proxima: { label: 'Ver contrato', rota: '/renting/contratos' },
  contrato_renting_sem_checkin: { label: 'Ver contrato', rota: '/renting/contratos' },
  pedido_troca_kms: { label: 'Ver pedido', rota: '/renting/pedidos-kms' },

  // ── Financeiro ──────────────────────────────────────────────────────────
  cobranca_gerada: { label: 'Ver cobrança', rota: '/administrativo/faturacao' },
  cobranca_em_atraso: { label: 'Ver cobrança', rota: '/administrativo/faturacao' },
  motorista_recibo_por_validar: { label: 'Ver recibos', rota: '/administrativo' },
  custo_sem_viatura: { label: 'Ver importações', rota: '/administrativo' },
  // Sem link do motor de propósito (a supressão por «aviso em aberto» esconderia
  // a devolução atrás da atribuição); a mensagem diz qual é o cartão.
  cartao_frota_alterado: { label: 'Ver cartões', rota: '/administrativo/cartoes' },
  invoice_nao_enviada_ao_cliente: { label: 'Ver fatura', rota: '/administrativo/faturacao' },
  recibo_anulado: { label: 'Ver recibos', rota: '/administrativo' },

  // ── CRM ─────────────────────────────────────────────────────────────────
  // O motor preenche `link` com /crm/lead/<id>; a rota base é rede de segurança.
  lead_novo: { label: 'Ver lead', rota: '/crm' },

  // ── Assistência e calendário ────────────────────────────────────────────
  assistencia_ticket_aberto_demasiado_tempo: { label: 'Ver ticket', rota: '/assistencia' },
  assistencia_ticket_aberto: { label: 'Ver ticket', rota: '/assistencia' },
  assistencia_ticket_resolvido: { label: 'Ver ticket', rota: '/assistencia' },
  escalonamento: { label: 'Ver evento', rota: '/calendario' },

  // ── Plataformas ─────────────────────────────────────────────────────────
  plataforma_semana_em_falta: { label: 'Ver integrações', rota: '/admin/settings' },

  // ── Sistema e segurança ─────────────────────────────────────────────────
  seguranca_login_suspeito: { label: 'Ver utilizadores', rota: '/admin/settings' },
  utilizador_criado: { label: 'Ver utilizadores', rota: '/admin/settings' },
  // O motor grava só '/admin/automacao', que abre no editor; o erro está no
  // histórico da Monitorização. Vale também para as notificações já gravadas.
  sistema_job_falhou: {
    label: 'Ver falhas',
    rota: '/admin/automacao?tab=monitorizacao&estado=erro',
    ignoraLinkDoMotor: true,
  },
  sistema_limite_email_atingido: { label: 'Ver automações', rota: '/admin/automacao' },
};

// Tipos não mapeados seguem para a lista, o único destino sempre válido.
const DESTINO_DESCONHECIDO: DestinoNotificacao = {
  label: 'Ver detalhe',
  rota: '/notificacoes',
};

function destinoDe(n: Notificacao): DestinoNotificacao {
  return DESTINOS[n.tipo as TipoNotificacao] ?? DESTINO_DESCONHECIDO;
}

export const notificacaoLink = (n: Notificacao): string => {
  const destino = destinoDe(n);

  if (destino.ignoraLinkDoMotor) return destino.rota;
  if (n.link) return n.link;

  if (destino.especificaPor === 'viatura_id' && n.viatura_id) {
    return `${destino.rota}/${n.viatura_id}`;
  }
  if (destino.especificaPor === 'candidatura_id' && n.candidatura_id) {
    return `${destino.rota}?candidatura=${n.candidatura_id}`;
  }

  return destino.rota;
};

export const notificacaoLabel = (n: Notificacao): string => destinoDe(n).label;

// Payloads parciais de realtime podem não trazer título utilizável.
export const notificacaoTitulo = (n: Notificacao): string => n.titulo?.trim() || 'Aviso do sistema';

function entidadeDe(n: Notificacao): string {
  const label = destinoDe(n).label;
  if (!label.startsWith('Ver ')) return 'Registo';
  const nome = label.slice(4);
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

function referenciaCurta(link: string): string | null {
  const ultimo = link.split(/[/?#]/).filter(Boolean).pop();
  if (!ultimo) return null;
  // Não encurte segmentos legíveis de rota.
  const pareceId = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ultimo);
  return pareceId ? ultimo.slice(0, 8) : null;
}

// O fallback nunca expõe URLs; tipo e UUID curto mantêm o registo pesquisável.
export const notificacaoItemTexto = (
  n: Notificacao,
  item: { mensagem?: string; link?: string },
  indice: number
): string => {
  if (item.mensagem) return item.mensagem;

  const entidade = entidadeDe(n);
  const referencia = item.link ? referenciaCurta(item.link) : null;

  return referencia ? `${entidade} #${referencia}` : `${entidade} ${indice + 1}`;
};
