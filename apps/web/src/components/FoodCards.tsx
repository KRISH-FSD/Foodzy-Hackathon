import { useLanguage } from '@/components/Language';
import { useState } from 'react';
import { Clock, Star } from 'lucide-react';
import './food-cards.css';

type Card = {
  name: string;
  shop: string;
  cuisine?: string;
  price: number;
  eta: number;
  rating: number;
  allergens: string[];
  diet: string;
  spice: number;
  args: { dish_id: string; quantity: number };
};

export function FoodCards({
  annotation,
  busy,
  add,
}: {
  annotation: unknown;
  busy: boolean;
  add: (args: Record<string, unknown>) => Promise<void>;
}) {
  const { t } = useLanguage();
  const cards = (annotation as { cards?: Card[] })?.cards;
  const [chosen, choose] = useState('');
  const [replaceId, askReplace] = useState('');
  const [error, fail] = useState('');
  if (!cards?.length) return null;
  return (
    <>
      <div className="food-options" aria-label={t("Recommended dishes")}>
        {cards.map((card) => (
          <div className="food-option" key={card.args.dish_id}>
            <div className="between">
              <span>{t(card.diet)}</span>
              <strong>
                <Star size={14} />
                {card.rating}
              </strong>
            </div>
            <h3>{t(card.name)}</h3>
            <small>
              {card.shop}
              {card.cuisine ? ` · ${t(card.cuisine)}` : ''}
            </small>
            <div className="inline">
              <Clock size={15} />
              {card.eta}  {t("min · Spice")} {card.spice}/5
            </div>
            <small>
              {card.allergens.length
                ? t('Contains')+' ' + card.allergens.map(t).join(', ')
                : t('No listed allergens')}
            </small>
            {replaceId === card.args.dish_id && (
              <small>{t('Replace the cart from another restaurant?')}</small>
            )}
            <button
              className="primary"
              disabled={busy || !!chosen}
              onClick={async () => {
                fail('');
                try {
                  const args =
                    replaceId === card.args.dish_id
                      ? { ...card.args, replace_cart: true }
                      : card.args;
                  await add(args);
                  askReplace('');
                  choose(card.args.dish_id);
                } catch (e) {
                  const msg = (e as Error).message;
                  if (msg.includes('replace_cart')) askReplace(card.args.dish_id);
                  else fail(msg);
                }
              }}
            >
              {chosen === card.args.dish_id
                ? t('Added')
                : replaceId === card.args.dish_id
                  ? t('Replace & add') + ' · ₹' + card.price * card.args.quantity
                  : t('Add') + ' ' + card.args.quantity + ' · ₹' + card.price * card.args.quantity}
            </button>
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
