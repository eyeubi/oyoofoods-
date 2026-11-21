import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function PrivacyPage() {
  return (
    <article className="stack">
      <h1>Oyoo Food privacy policy</h1>
      <p className="muted">
        Last updated: [date]. Operated by [company legal name], [address], Pakistan.
      </p>

      <h2>What this covers</h2>
      <p>
        This policy explains what personal information the Oyoo Food customer app, the Oyoo Merchant
        restaurant app, the Oyoo Rider app and the Oyoo Food dashboard collect, why, and what you
        can do about it.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Account details:</strong> your name, email address, optional phone number and the
          language you use the app in.
        </li>
        <li>
          <strong>Delivery addresses:</strong> the addresses you save, with their map location, and
          delivery instructions you add.
        </li>
        <li>
          <strong>Orders:</strong> what you order, from which restaurant, prices, discounts, tips,
          payment method and status, and the order&apos;s progress.
        </li>
        <li>
          <strong>Payments:</strong> online payments are handled by our payment provider; we receive
          the payment result and a reference, never your card number.
        </li>
        <li>
          <strong>Location:</strong> customers can share their location to find nearby restaurants.
          Riders share their location while online and during deliveries (also in the background
          during a delivery) so orders can be offered and customers can see how far away their rider
          is.
        </li>
        <li>
          <strong>Rider and restaurant documents:</strong> identity and business documents uploaded
          for approval, kept in private storage that only Oyoo Food staff can see.
        </li>
        <li>
          <strong>Messages:</strong> chat between a customer and their rider about an order, support
          requests and problem reports, and reviews.
        </li>
        <li>
          <strong>Device information:</strong> a push notification token for your device and error
          reports when the app crashes.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To take, prepare and deliver your orders and to show their progress.</li>
        <li>
          To send notifications about your orders, deliveries, support requests and announcements.
        </li>
        <li>
          To prevent fraud and abuse (for example, limits on how often actions can be repeated).
        </li>
        <li>To pay restaurants and riders, handle refunds and keep accounting records.</li>
        <li>To fix problems and improve the apps.</li>
      </ul>

      <h2>Who we share it with</h2>
      <ul>
        <li>
          <strong>The restaurant</strong> sees your name, order and delivery notes;{' '}
          <strong>the rider</strong> delivering your order sees your name, delivery address and
          phone number for that delivery. Phone numbers are not shared through in-app chat.
        </li>
        <li>
          <strong>Service providers</strong> who run parts of the service for us: database and file
          hosting (Supabase), online payments (Safepay), push notifications (Expo, Google Firebase
          and Apple), maps (Google Maps) and crash reporting.
        </li>
        <li>Authorities, when the law requires it.</li>
      </ul>
      <p>We do not sell your personal information.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Order chat messages are deleted after 30 days.</li>
        <li>Error reports are deleted after 30 days.</li>
        <li>
          Order and payment records are kept as long as accounting and tax law requires, without
          your name, phone number or address once your account is deleted.
        </li>
      </ul>

      <h2>Your choices and rights</h2>
      <ul>
        <li>You can view and change your details and saved addresses in the app.</li>
        <li>
          You can switch off location sharing and notifications in your phone&apos;s settings.
        </li>
        <li>
          You can delete your account in the app (Account → Delete account). This removes your name,
          phone number, email, saved addresses and device registrations and signs you out for good.
        </li>
        <li>You can ask us for a copy of your information or ask a question by contacting us.</li>
      </ul>

      <h2>Children</h2>
      <p>
        The apps are not meant for children under 13, and we do not knowingly collect their data.
      </p>

      <h2>Contact</h2>
      <p>Email [support email] or write to [company legal name], [address].</p>
    </article>
  );
}
