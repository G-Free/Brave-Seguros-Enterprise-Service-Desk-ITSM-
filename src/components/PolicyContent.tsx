/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React from 'react';

/**
 * Renders policy text safely (no HTML): "# " / "## " headings, "- " bullets and
 * paragraphs separated by blank lines.
 */
export const PolicyContent: React.FC<{ text: string }> = ({ text }) => {
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      blocks.push(
        <p key={`p${blocks.length}`} className="text-sm leading-relaxed text-slate-800">
          {para.join(' ')}
        </p>
      );
      para = [];
    }
    if (bullets.length) {
      blocks.push(
        <ul key={`u${blocks.length}`} className="list-disc pl-5 space-y-1 text-sm text-slate-800">
          {bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      );
      bullets = [];
    }
  };
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const b = /^[-*]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (h) {
      flush();
      blocks.push(
        h[1].length === 1 ? (
          <h3 key={`h${blocks.length}`} className="text-base font-bold text-slate-900 pt-2">{h[2]}</h3>
        ) : (
          <h4 key={`h${blocks.length}`} className="text-sm font-bold text-slate-900 pt-1">{h[2]}</h4>
        )
      );
    } else if (b) {
      if (para.length) flush();
      bullets.push(b[1]);
    } else {
      if (bullets.length) flush();
      para.push(line);
    }
  }
  flush();
  return <div className="space-y-3">{blocks.length ? blocks : <p className="text-xs text-slate-400">Sem conteúdo.</p>}</div>;
};
