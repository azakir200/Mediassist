import type { Express, Response } from 'express';
import { requireAuth, type AuthRequest } from './middleware.ts';

interface RealtimeClient {
  id: string;
  userId: number;
  clinicId: number | null;
  role: string;
  doctorId: number | null;
  res: Response;
}

export interface RealtimeSyncEvent {
  type:
    | 'patient:changed'
    | 'appointment:changed'
    | 'prescription:changed'
    | 'consultation:changed'
    | 'document:changed'
    | 'billing:changed'
    | 'message:changed'
    | 'notification:new'
    | 'session:revoked';
  clinicId?: number | null;
  doctorId?: number | null;
  targetUserId?: number | null;
  title?: string;
  message?: string;
  timestamp: string;
}

const clients = new Map<string, RealtimeClient>();

export function emitRealtimeEvent(event: Omit<RealtimeSyncEvent, 'timestamp'>): void {
  const payload: RealtimeSyncEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  const serialized = `event: sync\ndata: ${JSON.stringify(payload)}\n\n`;

  for (const client of clients.values()) {
    // Session revocation targets only the specified user
    if (payload.type === 'session:revoked') {
      if (payload.targetUserId && client.userId === payload.targetUserId) {
        client.res.write(serialized);
      }
      continue;
    }

    // Super admin never receives clinic clinical events
    if (client.role === 'super_admin') continue;

    // Direct user notification / message
    if (payload.targetUserId && client.userId === payload.targetUserId) {
      client.res.write(serialized);
      continue;
    }

    // Clinic-scoped broadcast respecting doctor isolation
    if (payload.clinicId && client.clinicId === payload.clinicId) {
      if (client.role === 'patient') {
        continue;
      }
      if (
        client.role === 'doctor' &&
        payload.doctorId &&
        client.doctorId &&
        payload.doctorId !== client.doctorId
      ) {
        continue;
      }
      client.res.write(serialized);
    }
  }
}

export function registerRealtimeRoutes(app: Express): void {
  app.get('/api/events/stream', requireAuth, (req: AuthRequest, res: Response) => {
    const ctx = req.authContext!;
    const clientId = `${ctx.user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: RealtimeClient = {
      id: clientId,
      userId: ctx.user.id,
      clinicId: ctx.clinicId,
      role: ctx.role,
      doctorId: ctx.doctor?.id ?? null,
      res,
    };

    clients.set(clientId, client);
    res.write(`event: connected\ndata: ${JSON.stringify({ clientId, serverTime: new Date().toISOString() })}\n\n`);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      clients.delete(clientId);
    });
  });
}
