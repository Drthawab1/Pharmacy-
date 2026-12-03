CREATE TABLE IF NOT EXISTS ronza_push_device(endpoint TEXT PRIMARY KEY,uid TEXT NOT NULL,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ronza_push_job(sale TEXT NOT NULL,endpoint TEXT NOT NULL,uid TEXT NOT NULL,no TEXT NOT NULL,cashier TEXT,total REAL,created INTEGER NOT NULL,due INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(sale,endpoint));
CREATE INDEX IF NOT EXISTS ronza_push_due ON ronza_push_job(due,created);
CREATE TRIGGER IF NOT EXISTS ronza_notify_sale AFTER INSERT ON invoice_outbox WHEN new.payload IS NOT NULL BEGIN
  INSERT OR IGNORE INTO ronza_push_job(sale,endpoint,uid,no,cashier,total,created)
  SELECT new.id,d.endpoint,d.uid,new.no,json_extract(new.payload,'$.cashier'),json_extract(new.payload,'$.total'),CAST((julianday(new.created)-2440587.5)*86400000 AS INTEGER) FROM ronza_push_device d
  WHERE d.created <= (julianday(new.created)-2440587.5)*86400000;
END;
CREATE TABLE IF NOT EXISTS ronza_native_sale(sale TEXT PRIMARY KEY,no TEXT NOT NULL,cashier TEXT,total REAL,created INTEGER NOT NULL,due INTEGER NOT NULL DEFAULT 0);
CREATE TRIGGER IF NOT EXISTS ronza_native_sale_event AFTER INSERT ON invoice_outbox WHEN new.payload IS NOT NULL BEGIN
  INSERT OR IGNORE INTO ronza_native_sale(sale,no,cashier,total,created)
  VALUES(new.id,new.no,json_extract(new.payload,'$.cashier'),json_extract(new.payload,'$.total'),CAST((julianday(new.created)-2440587.5)*86400000 AS INTEGER));
END;

CREATE TABLE IF NOT EXISTS ronza_push_personal (
  endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, digest TEXT UNIQUE NOT NULL,
  wake_after INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ronza_device_pending ON ronza_push_job(endpoint,uid,created);
CREATE TRIGGER IF NOT EXISTS ronza_personal_new_sale AFTER INSERT ON ronza_push_job BEGIN
  UPDATE ronza_push_personal SET wake_after=0 WHERE endpoint=NEW.endpoint AND uid=NEW.uid AND wake_after>=0;
END;
CREATE TRIGGER IF NOT EXISTS ronza_push_device_removed AFTER DELETE ON ronza_push_device BEGIN
  DELETE FROM ronza_push_personal WHERE endpoint=OLD.endpoint AND uid=OLD.uid;
  DELETE FROM ronza_push_job WHERE endpoint=OLD.endpoint AND uid=OLD.uid;
END;
