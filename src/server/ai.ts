/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { GoogleGenAI, Type } from '@google/genai';
import { Router } from 'express';
import { validate } from './validation.ts';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  incidents,
  knowledgeArticles,
  problems,
  risks,
  tickets,
} from '../db/schema.ts';
import { AuthRequest, requireAuth, requirePermission } from './authMiddleware.ts';
import { recordAuditLog } from './security.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Chave GEMINI_API_KEY não configurada no servidor (Settings > Secrets).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'brave-seguros-itsm',
      },
    },
  });
}

export const aiRouter = Router();

aiRouter.post('/triage', validate('POST /triage'), requireAuth, requirePermission('ai-assistant', 'create'), async (req: AuthRequest, res) => {
  try {
    const { title, description } = req.body as { title?: string; description?: string };
    if (!title && !description) {
      return res.status(400).json({ error: 'Indique título ou descrição para análise inteligente.' });
    }

    const ai = getAiClient();
    const u = req.authUser!;
    const existingTickets = (await db.select().from(tickets).orderBy(desc(tickets.createdAt)).limit(40))
      .filter((t) => u.dataScope === 'all' || t.requesterId === u.id || t.assigneeId === u.id ||
        (u.dataScope === 'department' && t.departmentId === u.departmentId))
      .slice(0, 15);
    const kbList = await db
      .select()
      .from(knowledgeArticles)
      .where(eq(knowledgeArticles.editorialStatus, 'Publicado'))
      .limit(15);

    const prompt = `Analisa esta solicitação de Service Desk da BRAVE (em Português):
Título: ${title || ''}
Descrição: ${description || ''}

Tickets recentes (para detectar duplicados):
${existingTickets.map((t) => `${t.ticketNumber}: ${t.title} [${t.status}]`).join('\n')}

Artigos da Base de Conhecimento disponíveis:
${kbList.map((k) => `${k.articleCode}: ${k.title} (tags: ${k.tags})`).join('\n')}

Devolve uma recomendação estruturada de triagem ITIL 4. Lembra-te: nunca executes alterações nem encerres registos; apenas recomenda ao operador humano.`;

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'És o Assistente ITIL 4 da BRAVE. Respondes em Português corporativo (AO/PT), de forma objectiva e precisa.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestedCategory: { type: Type.STRING },
            suggestedSubcategory: { type: Type.STRING },
            suggestedImpact: { type: Type.STRING },
            suggestedUrgency: { type: Type.STRING },
            suggestedPriority: { type: Type.STRING },
            suggestedSupportGroup: { type: Type.STRING },
            possibleDuplicateTicketNumber: { type: Type.STRING },
            recommendedKbCodes: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedSolutionDraft: { type: Type.STRING },
            rationale: { type: Type.STRING },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());

    await recordAuditLog({
      actorId: req.authUser?.id,
      actorEmail: req.authUser?.email || 'sistema',
      actorRole: req.authUser?.roleName || 'Sistema',
      operation: 'AI_TRIAGE',
      entityType: 'TicketAssist',
      entityId: title?.slice(0, 40) || 'Nova Triagem',
      newValue: { suggestion: parsed.suggestedPriority, category: parsed.suggestedCategory },
    });

    res.json({ suggestion: parsed });
  } catch (error: any) {
    console.error('AI Triage failed:', error);
    res.status(502).json({
      error: error?.message || 'Não foi possível contactar o serviço de Inteligência Artificial.',
    });
  }
});

aiRouter.post('/rca', validate('POST /rca'), requireAuth, requirePermission('ai-assistant', 'create'), async (req: AuthRequest, res) => {
  try {
    const { title, description, context } = req.body as {
      title?: string;
      description?: string;
      context?: string;
    };
    const ai = getAiClient();

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      contents: `Ajuda na análise de causa-raiz (5 Porquês e plano de remediação) para o seguinte problema/incidente da BRAVE:\nTítulo: ${title}\nDescrição: ${description}\nContexto adicional: ${context || 'N/A'}`,
      config: {
        systemInstruction: 'Responde em Português com rigor técnico ITIL 4.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            fiveWhys: { type: Type.ARRAY, items: { type: Type.STRING } },
            rootCauseHypothesis: { type: Type.STRING },
            workaroundSuggestion: { type: Type.STRING },
            remediationPlanSuggestion: { type: Type.STRING },
          },
        },
      },
    });

    res.json({ rca: JSON.parse((response.text ?? '{}').trim()) });
  } catch (error: any) {
    console.error('AI RCA failed:', error);
    res.status(502).json({ error: error?.message || 'Falha ao gerar análise de causa-raiz.' });
  }
});

aiRouter.post('/executive-brief', validate('POST /executive-brief'), requireAuth, requirePermission('ai-assistant', 'view'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const ai = getAiClient();

    // Respect RBAC data scope
    const allTickets = await db.select().from(tickets).orderBy(desc(tickets.createdAt)).limit(30);
    const scopedTickets =
      user.dataScope === 'own'
        ? allTickets.filter((t) => t.requesterId === user.id || t.assigneeId === user.id)
        : user.dataScope === 'department'
        ? allTickets.filter((t) => t.departmentId === user.departmentId)
        : allTickets;

    const allIncidents = user.dataScope === 'own' ? [] : await db.select().from(incidents).limit(10);
    const allProblems = user.dataScope === 'own' ? [] : await db.select().from(problems).limit(10);
    const allRisks =
      user.dataScope === 'all' ? await db.select().from(risks).limit(10) : [];

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      contents: `Gera um resumo executivo operacional e recomendações de melhoria contínua (ITIL 4) exclusivamente com base nos dados autorizados para ${user.fullName} (${user.roleName}, âmbito: ${user.dataScope}):

Tickets (${scopedTickets.length}):
${scopedTickets.slice(0, 12).map((t) => `- ${t.ticketNumber} | ${t.priority} | ${t.status} | ${t.title}`).join('\n')}

Incidentes (${allIncidents.length}):
${allIncidents.map((i) => `- ${i.incidentCode} | ${i.severity} | ${i.status} | ${i.title}`).join('\n')}

Problemas (${allProblems.length}):
${allProblems.map((p) => `- ${p.problemCode} | ${p.status} | ${p.title}`).join('\n')}

Riscos (${allRisks.length}):
${allRisks.map((r) => `- ${r.riskCode} | ${r.exposureLevel} | ${r.title}`).join('\n')}`,
      config: {
        systemInstruction:
          'Produz um resumo executivo estruturado em Português corporativo com: 1) Situação Operacional, 2) Tendências & Recorrências, 3) Acções Recomendadas para Validação Humana. Nunca inventes números que não constem nos dados fornecidos.',
      },
    });

    res.json({ brief: response.text || 'Sem resumo disponível.' });
  } catch (error: any) {
    console.error('AI Executive Brief failed:', error);
    res.status(502).json({ error: error?.message || 'Falha ao gerar resumo executivo com IA.' });
  }
});

aiRouter.post('/chat', validate('POST /chat'), requireAuth, requirePermission('ai-assistant', 'create'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const { message, history } = req.body as {
      message?: string;
      history?: Array<{ role: 'user' | 'model'; text: string }>;
    };
    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Mensagem vazia.' });
    }

    const ai = getAiClient();

    // Load only authorized knowledge & ticket context
    const kb = await db
      .select()
      .from(knowledgeArticles)
      .where(eq(knowledgeArticles.editorialStatus, 'Publicado'))
      .limit(12);
    const allTickets = await db.select().from(tickets).orderBy(desc(tickets.createdAt)).limit(20);
    const visibleTickets =
      user.dataScope === 'own'
        ? allTickets.filter((t) => t.requesterId === user.id || t.assigneeId === user.id)
        : user.dataScope === 'department'
        ? allTickets.filter((t) => t.departmentId === user.departmentId)
        : allTickets;

    const systemContext = `És o Assistente Inteligente do BRAVE Enterprise Service Desk (ITSM), plataforma ITSM da BRAVE.
Utilizador autenticado: ${user.fullName} (${user.roleName}, Departamento: ${user.departmentName}, Âmbito RBAC: ${user.dataScope}).

REGRAS ESTRITAS DE SEGURANÇA E GOVERNANÇA:
1. Só podes referenciar os registos listados abaixo (autorizados para este perfil).
2. NUNCA executes nem simules encerramento de tickets, aprovação de mudanças, alteração de permissões ou acções destrutivas — indica sempre que a execução requer acção explícita do utilizador autorizado na interface.
3. Responde em Português claro, corporativo e útil.

Base de Conhecimento Publicada:
${kb.map((a) => `- [${a.articleCode}] ${a.title}: ${a.summary}`).join('\n')}

Tickets Visíveis ao Utilizador:
${visibleTickets.slice(0, 10).map((t) => `- ${t.ticketNumber} (${t.status}, ${t.priority}): ${t.title}`).join('\n')}`;

    const chat = ai.chats.create({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      config: { systemInstruction: systemContext },
      history: (Array.isArray(history) ? history : []).slice(-8).map((h) => ({
        role: h?.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(h?.text || '').slice(0, 4000) }],
      })),
    });

    const response = await chat.sendMessage({ message: String(message).slice(0, 4000) });

    res.json({
      reply: response.text || 'Sem resposta gerada.',
      guardrailNotice: 'Assistente em modo consultivo: decisões e aprovações requerem confirmação humana.',
    });
  } catch (error: any) {
    console.error('AI Chat failed:', error);
    res.status(502).json({ error: error?.message || 'Erro ao comunicar com o assistente de IA.' });
  }
});
