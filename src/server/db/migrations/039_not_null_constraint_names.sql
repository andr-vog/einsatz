-- Nachtrag zur Umbenennung in Rahmeneinsatz (036): Seit Postgres 18 sind
-- NOT-NULL-Constraints benannte Einträge in pg_constraint (contype 'n'), etwa
-- operations_name_not_null. Wird eine Tabelle oder Spalte umbenannt, behalten
-- sie ihren alten Namen; 036 hat sie nicht umbenannt. Hier bekommen sie den
-- Namen, den eine frisch angelegte Tabelle trüge: <tabelle>_<spalte>_not_null.
--
-- Vor Postgres 18 gibt es diese Einträge nicht; die Schleife findet dann
-- nichts. Ebenso bei einem erneuten Lauf.
DO $$
DECLARE
  leftover record;
BEGIN
  FOR leftover IN
    SELECT t.relname AS table_name,
           c.conname AS old_name,
           format('%s_%s_not_null', t.relname, a.attname) AS new_name
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'n'
       AND c.connamespace = 'public'::regnamespace
       AND c.conname ~ 'operation'
       AND c.conname !~ 'frame_operation'
     ORDER BY t.relname, a.attname
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I RENAME CONSTRAINT %I TO %I',
      leftover.table_name, leftover.old_name, leftover.new_name
    );
  END LOOP;
END;
$$;
