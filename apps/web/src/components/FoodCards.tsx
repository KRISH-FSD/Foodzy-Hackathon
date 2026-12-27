import { useState } from 'react';
import { Clock, Star } from 'lucide-react';
import './food-cards.css';

type Card = {
  name: string;
  shop: string;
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
  const cards = (annotation as { cards?: Card[] })?.cards;
  const [chosen, choose] = useState('');
  const [error, fail] = useState('');
  if (!cards?.length) return null;
  return (
    <>
      <div className="food-options" aria-label="Recommended dishes">
        {cards.map((card) => (
          <div className="food-option" key={card.args.dish_id}>
            <div className="between">
              <span>{card.diet}</span>
              <strong>
                <Star size={14} />
                {card.rating}
              </strong>
            </div>
            <h3>{card.name}</h3>
            <small>{card.shop}</small>
            <div className="inline">
              <Clock size={15} />
              {card.eta} min · Spice {card.spice}/5
            </div>
            <small>
              {card.allergens.length
                ? 'Contains ' + card.allergens.join(', ').replaceAll('_', ' ')
                : 'No listed allergens'}
            </small>
            <button
              className="primary"
              disabled={busy || !!chosen}
              onClick={async () => {
                fail('');
                try {
                  await add(card.args);
                  choose(card.args.dish_id);
                } catch (e) {
                  fail((e as Error).message);
                }
              }}
            >
              {chosen === card.args.dish_id
                ? 'Added'
                : 'Add ' + card.args.quantity + ' · ₹' + card.price * card.args.quantity}
            </button>
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
