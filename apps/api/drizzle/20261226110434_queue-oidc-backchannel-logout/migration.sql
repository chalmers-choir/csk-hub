CREATE TABLE "oauth_claim_snapshot" (
	"client_id" text,
	"user_id" text,
	"fingerprint" text NOT NULL,
	CONSTRAINT "oauth_claim_snapshot_pkey" PRIMARY KEY("client_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "oauth_login_binding" (
	"client_id" text,
	"user_id" text,
	"session_id" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_login_binding_pkey" PRIMARY KEY("client_id","user_id","session_id")
);
--> statement-breakpoint
CREATE TABLE "oauth_logout_delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"client_id" text NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text,
	"event_at" timestamp with time zone DEFAULT now() NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"failed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "oauth_login_binding_user_idx" ON "oauth_login_binding" ("user_id");--> statement-breakpoint
CREATE INDEX "oauth_login_binding_session_idx" ON "oauth_login_binding" ("session_id");--> statement-breakpoint
CREATE INDEX "oauth_logout_delivery_due_idx" ON "oauth_logout_delivery" ("failed_at","next_attempt_at");--> statement-breakpoint
-- OAuth access tokens can expire before the application's 12-hour session.
-- A separate bounded binding also survives deletion of the Hub session and user.
CREATE FUNCTION csk_remember_oauth_login() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND NEW.session_id IS NOT NULL AND 'openid' = ANY(NEW.scopes) THEN
    INSERT INTO oauth_login_binding(client_id, user_id, session_id, seen_at)
    VALUES (NEW.client_id, NEW.user_id, NEW.session_id, COALESCE(NEW.created_at, clock_timestamp()))
    ON CONFLICT (client_id, user_id, session_id) DO UPDATE
      SET seen_at = greatest(oauth_login_binding.seen_at, excluded.seen_at);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER oauth_access_login_binding AFTER INSERT ON oauth_access_token
FOR EACH ROW EXECUTE FUNCTION csk_remember_oauth_login();
--> statement-breakpoint
CREATE TRIGGER oauth_refresh_login_binding AFTER INSERT ON oauth_refresh_token
FOR EACH ROW EXECUTE FUNCTION csk_remember_oauth_login();
--> statement-breakpoint
INSERT INTO oauth_login_binding(client_id,user_id,session_id,seen_at)
SELECT client_id,user_id,session_id,max(created_at)
FROM (
  SELECT client_id,user_id,session_id,created_at,scopes FROM oauth_access_token
  UNION ALL
  SELECT client_id,user_id,session_id,created_at,scopes FROM oauth_refresh_token
) tokens
WHERE user_id IS NOT NULL AND session_id IS NOT NULL AND 'openid' = ANY(scopes)
  AND created_at > now() - interval '24 hours'
GROUP BY client_id,user_id,session_id
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- The event and its notification rows commit or roll back together. No query
-- after a session deletion can reliably recover its foreign-key references.
CREATE FUNCTION csk_queue_oauth_logout(target_user text, target_session text DEFAULT NULL, target_client text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO oauth_logout_delivery(client_id,user_id,session_id,event_at,next_attempt_at)
  SELECT DISTINCT b.client_id, b.user_id,
    CASE WHEN target_session IS NOT NULL OR c.backchannel_logout_session_required IS TRUE
         THEN b.session_id ELSE NULL END,
    statement_timestamp(), statement_timestamp()
  FROM oauth_login_binding b
  JOIN oauth_client c ON c.client_id = b.client_id
  WHERE b.user_id = target_user AND b.seen_at > now() - interval '24 hours'
    AND (target_session IS NULL OR b.session_id = target_session)
    AND (target_client IS NULL OR b.client_id = target_client)
    AND c.backchannel_logout_uri IS NOT NULL
    AND COALESCE(c.subject_type, 'public') = 'public'
    AND 'authorization_code' = ANY(c.grant_types);
$$;
--> statement-breakpoint
CREATE FUNCTION csk_session_logout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM csk_queue_oauth_logout(OLD.user_id, OLD.id);
  UPDATE oauth_access_token SET revoked = now() WHERE session_id = OLD.id AND revoked IS NULL;
  UPDATE oauth_refresh_token SET revoked = now() WHERE session_id = OLD.id AND revoked IS NULL
    AND NOT ('offline_access' = ANY(scopes));
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER session_queue_oauth_logout BEFORE DELETE ON "session"
FOR EACH ROW EXECUTE FUNCTION csk_session_logout();
--> statement-breakpoint
CREATE FUNCTION csk_user_authorization_logout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM csk_queue_oauth_logout(OLD.id);
    RETURN OLD;
  END IF;
  IF OLD.role IS DISTINCT FROM NEW.role OR OLD.banned IS DISTINCT FROM NEW.banned THEN
    PERFORM csk_queue_oauth_logout(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER user_queue_oauth_logout BEFORE UPDATE OF role,banned OR DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION csk_user_authorization_logout();
--> statement-breakpoint
CREATE FUNCTION csk_membership_authorization_logout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM csk_queue_oauth_logout(OLD.user_id);
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
    PERFORM csk_queue_oauth_logout(OLD.user_id);
  END IF;
  PERFORM csk_queue_oauth_logout(NEW.user_id);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER membership_queue_oauth_logout AFTER INSERT OR UPDATE OF user_id,group_id,start_date,end_date OR DELETE ON direct_membership
FOR EACH ROW EXECUTE FUNCTION csk_membership_authorization_logout();
--> statement-breakpoint
CREATE TRIGGER appointment_queue_oauth_logout AFTER INSERT OR UPDATE OF user_id,position_code,context_group_id,organisation_year,start_date,end_date OR DELETE ON position_appointment
FOR EACH ROW EXECUTE FUNCTION csk_membership_authorization_logout();
--> statement-breakpoint
CREATE FUNCTION csk_group_authorization_logout() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE member_id text;
BEGIN
  IF OLD.type IS DISTINCT FROM NEW.type OR OLD.organisation_year IS DISTINCT FROM NEW.organisation_year THEN
    FOR member_id IN SELECT DISTINCT user_id FROM direct_membership WHERE group_id = NEW.id LOOP
      PERFORM csk_queue_oauth_logout(member_id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER group_queue_oauth_logout AFTER UPDATE OF type,organisation_year ON "group"
FOR EACH ROW EXECUTE FUNCTION csk_group_authorization_logout();
--> statement-breakpoint
CREATE FUNCTION csk_client_authorization_logout() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE member_id text;
BEGIN
  IF OLD.metadata IS DISTINCT FROM NEW.metadata OR OLD.disabled IS DISTINCT FROM NEW.disabled THEN
    FOR member_id IN SELECT DISTINCT user_id FROM oauth_login_binding WHERE client_id = NEW.client_id LOOP
      PERFORM csk_queue_oauth_logout(member_id, NULL, NEW.client_id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER client_queue_oauth_logout AFTER UPDATE OF metadata,disabled ON oauth_client
FOR EACH ROW EXECUTE FUNCTION csk_client_authorization_logout();
