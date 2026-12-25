import { EventEmitter } from 'node:events';
import { eq } from 'drizzle-orm';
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

const activeTimers = new Map<string, NodeJS.Timeout[]>();

export function stopOrderSimulation(orderId: string): void {
  const timers = activeTimers.get(orderId);
  if (timers) {
    for (const timer of timers) {
      clearTimeout(timer);
    }
    activeTimers.delete(orderId);
  }
}

export function clearAllSimulators(): void {
  for (const orderId of activeTimers.keys()) {
    stopOrderSimulation(orderId);
  }
}

export function scheduleOrderSimulation(
  db: AppDatabase,
  orderId: string,
  stepMs: number = Number(process.env.ORDER_SIM_STEP_MS || 5000)
): void {
  stopOrderSimulation(orderId);
  if (stepMs <= 0) return;

  const timers: NodeJS.Timeout[] = [];

  TRANSITIONS.forEach((step, idx) => {
    const timer = setTimeout(async () => {
      try {
        const [current] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .limit(1);

        if (!current || current.status === 'CANCELLED' || current.status === 'DELIVERED') {
          stopOrderSimulation(orderId);
          return;
        }

        const now = new Date();
        await db
          .update(orders)
          .set({ status: step.status, updatedAt: now })
          .where(eq(orders.id, orderId));

        await db.insert(orderEvents).values({
          orderId,
          status: step.status,
          message: step.message,
          createdAt: now,
        });

        orderEmitter.emit(`order:${orderId}`, {
          order_id: orderId,
          status: step.status,
          message: step.message,
          timestamp: now.toISOString(),
        });

        if (step.status === 'DELIVERED') {
          stopOrderSimulation(orderId);
        }
      } catch {
        // Ignore errors if DB closed during test teardown
      }
    }, stepMs * (idx + 1));

    timer.unref?.();
    timers.push(timer);
  });

  activeTimers.set(orderId, timers);
}
