'use client';

import { useLanguage } from '@/components/Language';
import { AlertTriangle, Check, Clock, MapPin, ShieldAlert, Store } from 'lucide-react';
import type { PaymentMethod } from '@twiggy/shared';
import type { CartState } from '@/lib/types';

export type PreviewTicket = {
  second?: boolean;
  total_amount: number;
  payment_method?: PaymentMethod;
};

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  hint: string;
  logo: string;
}> = [
  { id: 'upi', label: 'UPI', hint: 'GPay, PhonePe, Paytm', logo: '/payments/upi.webp' },
  { id: 'bank', label: 'Bank', hint: 'NetBanking', logo: '/payments/bank.webp' },
  { id: 'card', label: 'Card', hint: 'Credit or Debit', logo: '/payments/card.webp' },
  { id: 'cod', label: 'Cash on Delivery', hint: 'Pay at doorstep', logo: '/payments/cod.webp' },
];

export function OrderPreviewCard({
  preview,
  address,
  ticket,
  busy,
  paymentMethod,
  onSelectPayment,
  onConfirm,
  onCancel,
  onCompare,
}: {
  preview?: Partial<CartState> | null;
  address: string;
  ticket?: PreviewTicket;
  busy: boolean;
  paymentMethod: PaymentMethod | '';
  onSelectPayment: (method: PaymentMethod) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onCompare?: (dishName: string) => void;
}) {
  const { t } = useLanguage();
  const chosen = paymentMethod || ticket?.payment_method || '';

  const paymentPicker = (
    <div className="payment-section" role="radiogroup" aria-label={t('Payment method')}>
      <div className="payment-head">
        <span>{t('Payment method')}</span>
        {!chosen && <small className="payment-required">{t('Choose one to continue')}</small>}
      </div>
      <div className="payment-methods">
        {PAYMENT_OPTIONS.map((option) => {
          const active = chosen === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={'payment-option' + (active ? ' selected' : '')}
              disabled={busy}
              onClick={() => onSelectPayment(option.id)}
            >
              <span className="payment-logo-wrap">
                <img src={option.logo} alt={option.label} width={32} height={32} decoding="async" />
              </span>
              <span className="payment-meta">
                <strong>{t(option.label)}</strong>
                <small>{t(option.hint)}</small>
              </span>
              <span className={'payment-check' + (active ? ' checked' : '')} aria-hidden="true">
                {active && <Check size={12} strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  if (ticket?.second && !preview?.items?.length) {
    return (
      <div className="preview-card high-value">
        <div className="preview-head">
          <div className="preview-title">
            <ShieldAlert size={18} />
            <strong>{t('Confirm again')}</strong>
          </div>
          <span className="preview-badge warn">&gt; ₹2,000</span>
        </div>
        <p className="preview-note">
          ₹{ticket.total_amount} {t('is above ₹2,000. Please confirm again before placing this order.')}
        </p>
        {paymentPicker}
        <div className="preview-actions">
          <button
            type="button"
            className="primary"
            disabled={busy || !chosen}
            onClick={onConfirm}
          >
            {t('Confirm again')} · ₹{ticket.total_amount}
          </button>
          <button type="button" className="outline" disabled={busy} onClick={onCancel}>
            {t('No thanks')}
          </button>
        </div>
      </div>
    );
  }

  if (!preview?.items?.length || !preview.restaurant) return null;

  const overBudget =
    preview.budget_warning &&
    typeof preview.total_amount === 'number' &&
    typeof preview.budget_limit === 'number'
      ? preview.total_amount - preview.budget_limit
      : 0;

  return (
    <div className="preview-card">
      <div className="preview-head">
        <div className="preview-title">
          <Store size={17} />
          <span>
            <strong>{preview.restaurant.name}</strong>
            {preview.restaurant.cuisine ? (
              <small className="preview-cuisine">{t(preview.restaurant.cuisine)}</small>
            ) : null}
          </span>
        </div>
        {preview.eta_minutes ? (
          <span className="preview-badge">
            <Clock size={13} />
            {preview.eta_minutes} {t('min')}
          </span>
        ) : null}
      </div>

      <ul className="preview-items">
        {preview.items.map((item) => (
          <li key={item.dish_id}>
            <span>
              <b>{item.quantity}×</b> {t(item.name)}
            </span>
            <span>₹{item.line_total}</span>
          </li>
        ))}
      </ul>

      <div className="preview-totals">
        <div>
          <span>{t('Subtotal')}</span>
          <span>₹{preview.subtotal}</span>
        </div>
        <div>
          <span>{t('Delivery')}</span>
          <span className="preview-free">
            {preview.delivery_fee ? `₹${preview.delivery_fee}` : t('Free')}
          </span>
        </div>
        <div className="preview-grand">
          <span>{t('Total')}</span>
          <span>₹{preview.total_amount}</span>
        </div>
      </div>

      {address && (
        <div className="preview-address">
          <MapPin size={14} />
          <span>{address}</span>
        </div>
      )}

      {overBudget > 0 && (
        <div className="preview-alert budget">
          <AlertTriangle size={15} />
          <span>
            ₹{overBudget} {t('above your budget')} (₹{preview.budget_limit})
          </span>
        </div>
      )}

      {preview.requires_high_value_confirm && (
        <div className="preview-alert security">
          <ShieldAlert size={15} />
          <span>{t('Above ₹2,000, I’ll ask twice.')}</span>
        </div>
      )}

      {ticket && paymentPicker}

      {ticket && (
        <div className="preview-actions">
          <button
            type="button"
            className="primary"
            disabled={busy || !chosen}
            onClick={onConfirm}
          >
            {t(ticket.second ? 'Confirm again' : 'Confirm order')} · ₹{ticket.total_amount}
          </button>
          <button type="button" className="outline" disabled={busy} onClick={onCancel}>
            {t('No thanks')}
          </button>
          {onCompare && preview.items.length === 1 && !ticket.second && (
            <button
              type="button"
              className="outline"
              disabled={busy}
              onClick={() =>
                onCompare(preview.items![0].name.replace(/\s*\([^)]+\)$/, ''))
              }
            >
              {t('Other options')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
