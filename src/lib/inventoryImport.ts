/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { strFromU8, unzipSync } from 'fflate';

export type InventoryRow = { hostname: string; serialNumber?: string; name: string; version?: string; publisher?: string; installDate?: string; osName?: string };

/** Reads the first sheet of an .xlsx file into rows of text (read-only, in the browser; no formulas evaluated). */
export function readXlsx(buf: ArrayBuffer): string[][] {
  const files = unzipSync(new Uint8Array(buf));
  const text = (p: string) => (files[p] ? strFromU8(files[p]) : '');
  const dom = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
  const shared = Array.from(dom(text('xl/sharedStrings.xml')).getElementsByTagName('si')).map((si) =>
    Array.from(si.getElementsByTagName('t')).map((t) => t.textContent || '').join('')
  );
  // First sheet listed in the workbook → its file via the relationships.
  const wb = dom(text('xl/workbook.xml'));
  const firstSheet = wb.getElementsByTagName('sheet')[0];
  const rid = firstSheet?.getAttribute('r:id') || firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const rels = Array.from(dom(text('xl/_rels/workbook.xml.rels')).getElementsByTagName('Relationship'));
  const target = rels.find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') || 'worksheets/sheet1.xml';
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = dom(text(sheetPath) || text('xl/worksheets/sheet1.xml'));
  const col = (ref: string) => {
    const letters = ref.replace(/\d+/g, '');
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  return Array.from(sheet.getElementsByTagName('row')).map((row) => {
    const out: string[] = [];
    for (const c of Array.from(row.getElementsByTagName('c'))) {
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent || '';
      const value =
        t === 's' ? shared[Number(v)] || '' : t === 'inlineStr' ? Array.from(c.getElementsByTagName('t')).map((x) => x.textContent || '').join('') : v;
      out[col(c.getAttribute('r') || 'A1')] = value;
    }
    return Array.from(out, (x) => x ?? '');
  });
}

/** CSV with ; or , separators and quoted fields. */
export function readCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const first = clean.split(/\r?\n/)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEADERS: Record<keyof InventoryRow, string[]> = {
  hostname: ['hostname', 'host', 'computador', 'computer', 'computername', 'maquina', 'máquina', 'device', 'devicename', 'nome do dispositivo', 'nome da máquina'],
  serialNumber: ['serial', 'serialnumber', 'numero de serie', 'número de série', 'nº série', 'n.º série'],
  name: ['name', 'software', 'programa', 'aplicacao', 'aplicação', 'displayname', 'application', 'produto', 'nome do software'],
  version: ['version', 'versao', 'versão', 'displayversion'],
  publisher: ['publisher', 'fabricante', 'editor', 'vendor', 'fornecedor'],
  installDate: ['installdate', 'data de instalação', 'data de instalacao', 'instalado em'],
  osName: ['os', 'osname', 'sistema operativo', 'operating system'],
};

/** Maps a sheet with a header row to inventory rows; returns which column fed each field. */
export function mapInventoryRows(table: string[][]): { rows: InventoryRow[]; mapping: Partial<Record<keyof InventoryRow, string>>; missing: string[] } {
  const [header = [], ...data] = table;
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9º ]/g, '').trim();
  const idx: Partial<Record<keyof InventoryRow, number>> = {};
  const mapping: Partial<Record<keyof InventoryRow, string>> = {};
  (Object.keys(HEADERS) as Array<keyof InventoryRow>).forEach((field) => {
    const wanted = HEADERS[field].map(norm);
    const i = header.findIndex((h) => wanted.includes(norm(h)));
    if (i >= 0) {
      idx[field] = i;
      mapping[field] = header[i];
    }
  });
  const missing = (['hostname', 'name'] as const).filter((f) => idx[f] === undefined).map((f) => (f === 'hostname' ? 'máquina (hostname)' : 'software (nome)'));
  const get = (r: string[], f: keyof InventoryRow) => (idx[f] === undefined ? '' : String(r[idx[f]!] ?? '').trim());
  const rows = missing.length
    ? []
    : data
        .map((r) => ({ hostname: get(r, 'hostname'), serialNumber: get(r, 'serialNumber'), name: get(r, 'name'), version: get(r, 'version'), publisher: get(r, 'publisher'), installDate: get(r, 'installDate'), osName: get(r, 'osName') }))
        .filter((r) => r.hostname && r.name);
  return { rows, mapping, missing };
}
