import { EventEmitter } from 'node:events';
import { and, eq, inArray } from 'drizzle-orm';
import type { OrderStatus } from '@twiggy/shared';
import type { AppDatabase } from '../db/index.js';
import { orderEvents, orders } from '../db/schema.js';

export const orderEmitter = new EventEmitter();
orderEmitter.setMaxListeners(200);

const TRANSITIONS: Array<{ status: OrderStatus; message: string }> = [
  { status: 'ACCEPTED', message: 'Restaurant accepted your order and assigned a kitchen station.' },
  { status: 'PREPARING', message: 'Chef is freshly preparing your dishes.' },
  { status: 'OUT_FOR_DELIVERY', message: 'Delivery partner picked up your order and is on the way.' },
  { status: 'DELIVERED', message: 'Order delivered! Enjoy your meal.' },
];

const activeTimers = new Map<string, NodeJS.Timeout>();
const prior = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'];

export function stopOrderSimulation(orderId: string): void {
  clearTimeout(activeTimers.get(orderId));
  activeTimers.delete(orderId);
}

export function clearAllSimulators(): void {
  for (const id of activeTimers.keys()) stopOrderSimulation(id);
}

export async function resumeSimulations(db: AppDatabase) {
  // Internal worker discovery only. All subsequent transitions include the owner.
  const active = await db.select().from(orders).where(inArray(orders.status, prior));
  for (const row of active) scheduleOrderSimulation(db, row.id, row.userId, row.status);
}

export function scheduleOrderSimulation(
  db: AppDatabase,
  orderId: string,
  userId: string,
  status = 'PLACED',
): void {
  stopOrderSimulation(orderId);
  const stepMs = Number(process.env.ORDER_SIM_STEP_MS || 5000);
  const step = TRANSITIONS[prior.indexOf(status)];
  if (!step || !(stepMs > 0)) return;

  const timer = setTimeout(async () => {
    activeTimers.delete(orderId);
    try {
      const now = new Date();
      const changed = await db.transaction(async (tx) => {
        const rows = await tx
          .update(orders)
          .set({ status: step.status, updatedAt: now })
          .where(and(eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.status, status)))
          .returning();
        if (!rows.length) return false;
        await tx.insert(orderEvents).values({ orderId, ...step, createdAt: now });
        return true;
      });
      if (changed) {
        orderEmitter.emit(`order:${orderId}`, {
          order_id: orderId,
          ...step,
          timestamp: now.toISOString(),
        });
        scheduleOrderSimulation(db, orderId, userId, step.status);
      }
    } catch {
      console.error('Order simulation interrupted. Restart the API to resume pending deliveries.');
    }
  }, stepMs);
  timer.unref();
  activeTimers.set(orderId, timer);
}
