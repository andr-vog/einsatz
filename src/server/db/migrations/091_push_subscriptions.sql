-- Benachrichtigungen per Web Push (Spezifikation 24, Etappe 4): freiwillig,
-- je Gerät eingeschaltet, eine Ergänzung und kein Ersatz für die Alarmierung.

-- Ein Gerät, auf dem eine Person Benachrichtigungen eingeschaltet hat: die
-- Adresse beim Push-Dienst seines Betriebssystems und die Schlüssel, mit
-- denen der Inhalt für genau dieses Gerät verschlüsselt wird.
CREATE TABLE push_subscriptions (
  id              uuid PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint        text NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%'),
  p256dh          text NOT NULL,
  auth            text NOT NULL,
  -- „iPhone“, „Android“ …: nur zum Wiedererkennen in der Übersicht.
  device_label    text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- Was noch an ein Gerät geht. Geschrieben in derselben Transaktion wie der
-- Anlass (Alarmierung, Einteilung), damit nur Festgeschriebenes gemeldet
-- wird; ein Zusteller im Server holt es ab und löscht es danach. Der Inhalt
-- ist bewusst knapp: kein Stichwort, keine Adresse, keine Patientendaten.
CREATE TABLE push_outbox (
  id              uuid PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  title           text NOT NULL,
  body            text NOT NULL,
  url             text NOT NULL CHECK (url LIKE '/%'),
  tag             text NOT NULL,
  urgent          boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_outbox_due ON push_outbox (next_attempt_at);

-- Das VAPID-Schlüsselpaar, mit dem sich der Server bei den Push-Diensten
-- ausweist. Beim ersten Bedarf erzeugt; der private Schlüssel ist mit
-- AUTH_ENCRYPTION_KEY verschlüsselt. Eine Zeile, nie mehr.
CREATE TABLE push_keys (
  id          boolean PRIMARY KEY DEFAULT true CHECK (id),
  public_key  text NOT NULL,
  private_key text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
