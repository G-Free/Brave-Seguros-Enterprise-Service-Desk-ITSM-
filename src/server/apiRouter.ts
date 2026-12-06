/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { authenticateFirst } from './authMiddleware.ts';
import { router as authRoutes } from './routes/auth.ts';
import { router as hubRoutes } from './routes/hub.ts';
import { router as serviceDeskRoutes } from './routes/serviceDesk.ts';
import { router as itilCoreRoutes } from './routes/itilCore.ts';
import { router as serviceRequestsRoutes } from './routes/serviceRequests.ts';
import { router as slaRoutes } from './routes/sla.ts';
import { router as assetsCmdbRoutes } from './routes/assetsCmdb.ts';
import { router as knowledgeCatalogRoutes } from './routes/knowledgeCatalog.ts';
import { router as usersRbacRoutes } from './routes/usersRbac.ts';
import { router as operationsRoutes } from './routes/operations.ts';
import { router as reportsRoutes } from './routes/reports.ts';
import { router as adminRoutes } from './routes/admin.ts';
import { router as integrationsRoutes } from './routes/integrations.ts';
import { router as attachmentsRoutes } from './routes/attachments.ts';
import { router as trainingRoutes } from './routes/training.ts';
import { router as policyRoutes } from './routes/policies.ts';
import { router as ticketFlowRoutes } from './routes/ticketFlow.ts';
import { router as governanceRoutes } from './routes/governance.ts';
import { router as deliveryRoutes } from './routes/delivery.ts';
import { router as inventoryRoutes } from './routes/inventory.ts';
import { router as grcRoutes } from './routes/grc.ts';

/** Composition root: one router per ITSM module (see src/server/routes). */
export const apiRouter = Router();
apiRouter.use(authenticateFirst);
apiRouter.use(authRoutes);
apiRouter.use(hubRoutes);
apiRouter.use(serviceDeskRoutes);
apiRouter.use(itilCoreRoutes);
apiRouter.use(serviceRequestsRoutes);
apiRouter.use(slaRoutes);
apiRouter.use(assetsCmdbRoutes);
apiRouter.use(knowledgeCatalogRoutes);
apiRouter.use(usersRbacRoutes);
// Registered before operations so /financial/cost-analysis is not taken as /financial/:id.
apiRouter.use(governanceRoutes);
apiRouter.use(deliveryRoutes);
apiRouter.use(inventoryRoutes);
apiRouter.use(grcRoutes);
apiRouter.use(operationsRoutes);
apiRouter.use(reportsRoutes);
apiRouter.use(adminRoutes);
apiRouter.use(integrationsRoutes);
apiRouter.use(attachmentsRoutes);
apiRouter.use(trainingRoutes);
apiRouter.use(policyRoutes);
apiRouter.use(ticketFlowRoutes);
