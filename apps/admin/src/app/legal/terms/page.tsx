import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Terms and conditions' };

export default function TermsPage() {
  return (
    <article className="stack">
      <h1>Oyoo Food terms and conditions</h1>
      <p className="muted">
        Last updated: [date]. Operated by [company legal name], [address], Pakistan.
      </p>

      <h2>1. The service</h2>
      <p>
        Oyoo Food connects customers with independent restaurants and shops and with riders who
        deliver orders. Restaurants and shops prepare the food and goods and are responsible for
        them; riders deliver them.
      </p>

      <h2>2. Your account</h2>
      <p>
        You need an account to order. Keep your password safe; you are responsible for orders placed
        from your account. Rider and restaurant accounts are checked by our team before they can
        work.
      </p>

      <h2>3. Orders and prices</h2>
      <ul>
        <li>
          Restaurants set their menu prices. The delivery fee, service fee, tax, any discount and
          tip are shown before you place the order.
        </li>
        <li>
          An order is confirmed when the restaurant accepts it. If the restaurant does not answer
          within the time shown in the app, the order is cancelled and you are not charged.
        </li>
        <li>Delivery times are estimates.</li>
      </ul>

      <h2>4. Payment</h2>
      <p>
        You can pay cash on delivery or, where available, online through our payment provider. Cash
        orders are paid to the rider in full, including any tip.
      </p>

      <h2>5. Cancellations and refunds</h2>
      <ul>
        <li>You can cancel an order before the restaurant accepts it.</li>
        <li>
          If something is wrong with a delivered order, report it in the app within 48 hours. We
          review each report and may refund some or all of the order.
        </li>
        <li>Refunds of online payments go back to the original payment method.</li>
      </ul>

      <h2>6. Deals, promo codes and tips</h2>
      <ul>
        <li>
          Restaurant deals and promo codes have conditions shown in the app; only one discount
          applies to an order.
        </li>
        <li>Tips are optional and go to the rider in full.</li>
      </ul>

      <h2>7. Acceptable use</h2>
      <p>
        Do not misuse the apps: no false orders, abuse of riders or restaurant staff, or attempts to
        get around fees, limits or security. We may suspend accounts that do.
      </p>

      <h2>8. Liability</h2>
      <p>
        [To be completed with legal advice: limits of liability for restaurant products and
        delivery.]
      </p>

      <h2>9. Changes</h2>
      <p>We may update these terms; the app will show the latest version.</p>

      <h2>10. Law and contact</h2>
      <p>
        These terms are governed by the laws of Pakistan. Contact us at [support email] or [company
        legal name], [address].
      </p>
    </article>
  );
}
