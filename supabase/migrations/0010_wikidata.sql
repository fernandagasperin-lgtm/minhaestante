-- Adiciona wikidata_id às obras para cruzamento de identidades
-- Wikidata é uma segunda âncora canônica além do ol_work_id,
-- útil quando Open Library não tem o ISBN mas Wikidata tem (P212 → P648).

ALTER TABLE works
  ADD COLUMN IF NOT EXISTS wikidata_id TEXT;          -- ex: "Q480" (O Processo)

CREATE UNIQUE INDEX IF NOT EXISTS works_wikidata_id_key
  ON works (wikidata_id)
  WHERE wikidata_id IS NOT NULL;

COMMENT ON COLUMN works.wikidata_id IS 'Wikidata QID (ex: Q480). Segunda âncora canônica além do ol_work_id.';
