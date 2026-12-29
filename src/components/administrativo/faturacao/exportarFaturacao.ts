// Exportação da Faturação para Excel e para impressão, a partir das linhas já filtradas.
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { formatCurrency, formatDateTime } from '@/utils/formatters';
import { DOC_TIPO_LABEL } from '../faturacao';
import type { LinhaFaturacao } from './documentosFiscais';

const escHtml = (t: string) =>
  t.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c
  );

const numeroOuId = (r: LinhaFaturacao) =>
  r.numeroDoc !== '—' ? r.numeroDoc : r.id.slice(0, 8).toUpperCase();
const relacaoEmTexto = (r: LinhaFaturacao) =>
  r.relacao ? `${r.relacao.rotulo} ${r.relacao.texto}` : '';

export function linhasParaExcel(linhas: LinhaFaturacao[]) {
  return linhas.map((r) => ({
    ID: numeroOuId(r),
    Contrato: r.contratoLabel,
    Cliente: r.clienteNome,
    Crédito: r.credito ?? 0,
    Débito: r.debito ?? 0,
    Descritivo: r.descritivo,
    'Método Pagamento': r.metodoLabel,
    Estação: r.estacaoNome,
    Utilizador: r.utilizador,
    Data: formatDateTime(r.createdAt),
    Documento: DOC_TIPO_LABEL[r.docTipo],
    Estado: r.anulado ? 'Anulado' : '',
    'Relacionado com': relacaoEmTexto(r),
    Motivo: r.motivo ?? '',
  }));
}

export function exportarExcel(linhas: LinhaFaturacao[]): void {
  const ws = XLSX.utils.json_to_sheet(linhasParaExcel(linhas));
  ws['!cols'] = [12, 10, 26, 12, 12, 34, 20, 16, 18, 18, 28, 10, 34, 40].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Faturação');
  XLSX.writeFile(wb, `faturacao_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`);
}

export interface CabecalhoImpressao {
  estacao: string;
  periodo: string;
  pesquisa: string;
  /** Tipo de documento ou separador escolhido; vazio quando se imprime tudo. */
  tipo: string;
  utilizador: string;
}

function linhaHtml(r: LinhaFaturacao): string {
  const valor = (v: number | null) => (v != null ? formatCurrency(v) : '—');
  const riscado = r.anulado ? ' class="anulado"' : '';
  const celulas = [
    `<td${riscado}>${escHtml(numeroOuId(r))}</td>`,
    `<td>${escHtml(DOC_TIPO_LABEL[r.docTipo])}</td>`,
    `<td>${escHtml(r.contratoLabel)}</td>`,
    `<td>${escHtml(r.clienteNome)}</td>`,
    `<td>${escHtml(r.descritivo)}</td>`,
    `<td>${escHtml(relacaoEmTexto(r) || '—')}</td>`,
    `<td style="text-align:right">${valor(r.credito)}</td>`,
    `<td style="text-align:right">${valor(r.debito)}</td>`,
    `<td>${escHtml(r.metodoLabel)}</td>`,
    `<td>${escHtml(r.estacaoNome)}</td>`,
    `<td>${escHtml(r.utilizador)}</td>`,
    `<td>${escHtml(formatDateTime(r.createdAt))}</td>`,
  ];
  return `<tr>${celulas.join('')}</tr>`;
}

export function htmlParaImprimir(linhas: LinhaFaturacao[], c: CabecalhoImpressao): string {
  const credito = linhas.reduce((s, r) => s + (r.credito ?? 0), 0);
  const debito = linhas.reduce((s, r) => s + (r.debito ?? 0), 0);
  const meta = [
    `Estação: ${c.estacao}`,
    `Período: ${c.periodo}`,
    c.pesquisa && `Pesquisa: ${c.pesquisa}`,
    c.tipo && `Tipo: ${c.tipo}`,
    c.utilizador && `Utilizador: ${c.utilizador}`,
    `${linhas.length} ${linhas.length === 1 ? 'documento' : 'documentos'}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return `<!DOCTYPE html><html lang="pt"><head><meta charset="utf-8"><title>Faturação WeGest</title>
      <style>*{margin:0;padding:0;box-sizing:border-box}
        body{font-family:'Segoe UI',Arial,sans-serif;font-size:11px;color:#1a1a1a;padding:24px}
        h1{font-size:18px;margin-bottom:4px}.meta{font-size:10px;color:#6b7280;margin-bottom:12px}
        .stats{display:flex;gap:16px;margin-bottom:16px;font-size:12px}.stats b{display:block;font-size:15px}
        table{width:100%;border-collapse:collapse}.anulado{text-decoration:line-through;color:#6b7280}
        th{background:#f9fafb;border-bottom:2px solid #d1d5db;padding:6px 8px;text-align:left;font-size:9.5px;color:#374151}
        td{border-bottom:1px solid #f3f4f6;padding:6px 8px}
        tbody tr:nth-child(even){background:#f9fafb}
        @media print{body{padding:8px}@page{margin:10mm;size:landscape}}
      </style></head><body onload="window.print()">
      <h1>Faturação</h1>
      <div class="meta">${escHtml(meta)}</div>
      <div class="stats"><span>Crédito total<b style="color:#059669">${formatCurrency(credito)}</b></span><span>Débito total<b>${formatCurrency(debito)}</b></span></div>
      <table><thead><tr><th>Nº</th><th>Documento</th><th>Contrato</th><th>Cliente</th><th>Descritivo</th><th>Relacionado com</th>
      <th style="text-align:right">Crédito</th><th style="text-align:right">Débito</th><th>Método</th><th>Estação</th>
      <th>Utilizador</th><th>Data</th></tr></thead><tbody>${linhas.map(linhaHtml).join('')}</tbody></table></body></html>`;
}

/** Abre a janela de impressão. Devolve false quando o browser bloqueou o pop-up. */
export function imprimirFaturacao(linhas: LinhaFaturacao[], c: CabecalhoImpressao): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(htmlParaImprimir(linhas, c));
  w.document.close();
  return true;
}
