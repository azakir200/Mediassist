import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { registerMicrosoftOAuthRoutes } from './src/server/oauthMicrosoft.ts';
import { registerRealtimeRoutes } from './src/server/realtime.ts';
import { registerAiRoutes } from './src/server/routes/ai.ts';
import { registerAppointmentRoutes } from './src/server/routes/appointments.ts';
import { registerAuthRoutes } from './src/server/routes/auth.ts';
import { registerBillingRoutes } from './src/server/routes/billing.ts';
import { registerClinicRoutes } from './src/server/routes/clinic.ts';
import { registerClinicalRoutes } from './src/server/routes/clinical.ts';
import { registerCommunicationRoutes } from './src/server/routes/communications.ts';
import { registerPatientPortalRoutes } from './src/server/routes/patientPortal.ts';
import { registerPatientRoutes } from './src/server/routes/patients.ts';
import { registerSuperAdminRoutes } from './src/server/routes/superAdmin.ts';
import { registerWhatsappRoutes } from './src/server/routes/whatsapp.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
app.use(cookieParser());

// Health endpoint
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'MediAssist AI' });
});

// Register API & OAuth routes
registerMicrosoftOAuthRoutes(app);
registerAuthRoutes(app);
registerClinicRoutes(app);
registerPatientRoutes(app);
registerAppointmentRoutes(app);
registerClinicalRoutes(app);
registerBillingRoutes(app);
registerCommunicationRoutes(app);
registerPatientPortalRoutes(app);
registerAiRoutes(app);
registerSuperAdminRoutes(app);
registerRealtimeRoutes(app);
registerWhatsappRoutes(app);

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const httpServer = http.createServer(app);
  const disableHmr = process.env['DISABLE_HMR'] === 'true';

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: !disableHmr,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`MediAssist AI server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
