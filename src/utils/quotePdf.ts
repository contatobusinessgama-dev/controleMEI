import { jsPDF } from 'jspdf';
import type { BusinessProfile } from '../types/database';
import {
  formatCurrencyBRL,
  formatDateBR,
  formatFullAddress,
  getCompanyDisplayName,
} from './br';

export interface QuotePdfData {
  numero: string;
  dataEmissaoISO?: string;
  cliente_nome: string;
  cliente_documento?: string | null;
  cliente_telefone?: string | null;
  cliente_email?: string | null;
  cliente_endereco?: string | null;
  descricao: string;
  valor_total: number;
  desconto: number;
  validade_dias: number;
  condicoes_pagamento?: string | null;
  prazo_execucao?: string | null;
}

async function loadImageAsDataUrl(
  url: string
): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG'; ratio: number } | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Falha ao carregar logo'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 200;
    canvas.height = img.naturalHeight || 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    const ratio = canvas.width / Math.max(1, canvas.height);
    return { dataUrl, format: 'PNG', ratio };
  } catch {
    return null;
  }
}

export async function generateQuotePdf(
  quote: QuotePdfData,
  profile: BusinessProfile | null
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 18;
    }
  };

  // Header band
  let logoOffsetX = margin;
  if (profile?.logo_url) {
    const loaded = await loadImageAsDataUrl(profile.logo_url);
    if (loaded) {
      const maxH = 18;
      const maxW = 28;
      let w = maxH * loaded.ratio;
      let h = maxH;
      if (w > maxW) {
        w = maxW;
        h = maxW / loaded.ratio;
      }
      doc.addImage(loaded.dataUrl, loaded.format, margin, y, w, h);
      logoOffsetX = margin + w + 5;
    }
  }

  const companyName = getCompanyDisplayName(profile);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(companyName, logoOffsetX, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);

  const headerLines: string[] = [];
  if (profile?.razao_social && profile.razao_social !== companyName) {
    headerLines.push(profile.razao_social);
  }
  const docLine = [
    profile?.cnpj ? `CNPJ: ${profile.cnpj}` : '',
    profile?.inscricao_municipal ? `IM: ${profile.inscricao_municipal}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (docLine) headerLines.push(docLine);

  const contactLine = [profile?.telefone, profile?.email].filter(Boolean).join('  |  ');
  if (contactLine) headerLines.push(contactLine);

  const companyAddr = profile
    ? formatFullAddress({
        rua: profile.rua,
        numero: profile.numero,
        complemento: profile.complemento,
        bairro: profile.bairro,
        cidade: profile.cidade,
        uf: profile.uf,
        cep: profile.cep,
      })
    : '';
  if (companyAddr) headerLines.push(companyAddr);

  let headerTextY = y + 10;
  for (const line of headerLines) {
    const wrapped = doc.splitTextToSize(line, pageWidth - margin - logoOffsetX - 42);
    doc.text(wrapped, logoOffsetX, headerTextY);
    headerTextY += wrapped.length * 4;
  }

  // Right quote badge
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(pageWidth - margin - 40, y, 40, 16, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('ORÇAMENTO', pageWidth - margin - 20, y + 6, { align: 'center' });
  doc.setFontSize(10);
  doc.text(quote.numero || 'RASCUNHO', pageWidth - margin - 20, y + 12, {
    align: 'center',
  });

  y = Math.max(y + 24, headerTextY + 4);

  // Divider
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Dates row
  const emissionDate = quote.dataEmissaoISO
    ? formatDateBR(quote.dataEmissaoISO.slice(0, 10))
    : formatDateBR(new Date().toISOString().slice(0, 10));

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Data de emissão: ${emissionDate}`, margin, y);
  doc.text(
    `Validade da proposta: ${quote.validade_dias} dia(s)`,
    pageWidth - margin,
    y,
    { align: 'right' }
  );
  y += 8;

  // Client Block
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);

  const clientDetails: string[] = [`Cliente: ${quote.cliente_nome}`];
  if (quote.cliente_documento) clientDetails.push(`CPF/CNPJ: ${quote.cliente_documento}`);
  if (quote.cliente_telefone) clientDetails.push(`Telefone/WhatsApp: ${quote.cliente_telefone}`);
  if (quote.cliente_email) clientDetails.push(`E-mail: ${quote.cliente_email}`);
  if (quote.cliente_endereco) clientDetails.push(`Endereço: ${quote.cliente_endereco}`);

  const wrappedClientLines: string[] = [];
  for (const row of clientDetails) {
    const parts = doc.splitTextToSize(row, contentWidth - 8);
    wrappedClientLines.push(...parts);
  }
  const clientBoxHeight = 10 + wrappedClientLines.length * 4.8;
  ensureSpace(clientBoxHeight + 6);

  doc.roundedRect(margin, y, contentWidth, clientBoxHeight, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('DADOS DO CLIENTE', margin + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(wrappedClientLines, margin + 4, y + 11.5);
  y += clientBoxHeight + 8;

  // Description Block
  ensureSpace(22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('DESCRIÇÃO DOS SERVIÇOS / PROPOSTA', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);

  const paragraphs = (quote.descricao || '').split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      y += 4;
      continue;
    }
    const lines = doc.splitTextToSize(para, contentWidth);
    for (const line of lines) {
      ensureSpace(6);
      doc.text(line, margin, y);
      y += 4.8;
    }
  }

  y += 6;

  // Commercial Conditions
  if (quote.prazo_execucao || quote.condicoes_pagamento) {
    ensureSpace(20);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('CONDIÇÕES COMERCIAIS', margin, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);

    if (quote.prazo_execucao) {
      const pLines = doc.splitTextToSize(
        `Prazo de execução: ${quote.prazo_execucao}`,
        contentWidth
      );
      doc.text(pLines, margin, y);
      y += pLines.length * 4.8;
    }
    if (quote.condicoes_pagamento) {
      const cLines = doc.splitTextToSize(
        `Condições de pagamento: ${quote.condicoes_pagamento}`,
        contentWidth
      );
      doc.text(cLines, margin, y);
      y += cLines.length * 4.8;
    }
    y += 4;
  }

  // Value Summary Box
  const subtotal = Number(quote.valor_total) || 0;
  const discount = Number(quote.desconto) || 0;
  const finalValue = Math.max(0, subtotal - discount);

  const summaryHeight = discount > 0 ? 28 : 18;
  ensureSpace(summaryHeight + 10);

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, y, contentWidth, summaryHeight, 2.5, 2.5, 'F');

  if (discount > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(203, 213, 225);
    doc.text(`Subtotal: ${formatCurrencyBRL(subtotal)}`, margin + 6, y + 7);
    doc.text(`Desconto: - ${formatCurrencyBRL(discount)}`, margin + 6, y + 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('VALOR TOTAL DO ORÇAMENTO', margin + 6, y + 22);
    doc.setFontSize(13);
    doc.setTextColor(52, 211, 153);
    doc.text(formatCurrencyBRL(finalValue), pageWidth - margin - 6, y + 22, {
      align: 'right',
    });
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(255, 255, 255);
    doc.text('VALOR TOTAL DO ORÇAMENTO', margin + 6, y + 11.5);
    doc.setFontSize(13);
    doc.setTextColor(52, 211, 153);
    doc.text(formatCurrencyBRL(finalValue), pageWidth - margin - 6, y + 11.5, {
      align: 'right',
    });
  }

  const fileSafeNum = (quote.numero || 'rascunho').replace(/[^a-zA-Z0-9_-]/g, '-');
  doc.save(`Orcamento-${fileSafeNum}.pdf`);
}
