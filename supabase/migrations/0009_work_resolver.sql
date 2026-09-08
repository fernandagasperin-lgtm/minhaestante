-- Motor de resolução de obras: cruzar edições diferentes do mesmo livro
-- Adiciona identificadores canônicos para agrupar traduções e reedições.

-- =========================================================
-- WORKS — novos campos de identidade canônica
-- =========================================================

-- ID da obra na Open Library (ex: "OL12345W") — âncora principal entre edições/traduções
ALTER TABLE works ADD COLUMN IF NOT EXISTS ol_work_id TEXT UNIQUE;

-- Chave fuzzy normalizada: "titulo_sem_acento::sobrenome_autor"
-- Usada quando não há ISBN nem ol_work_id conhecido
ALTER TABLE works ADD COLUMN IF NOT EXISTS match_key TEXT UNIQUE;

-- Metadados da obra canônica (vindos da OL)
ALTER TABLE works ADD COLUMN IF NOT EXISTS ol_description TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS first_published_year INTEGER;
ALTER TABLE works ADD COLUMN IF NOT EXISTS cover_url TEXT;

CREATE INDEX IF NOT EXISTS works_ol_work_id_idx ON works (ol_work_id) WHERE ol_work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS works_match_key_idx ON works (match_key) WHERE match_key IS NOT NULL;

-- =========================================================
-- EDITIONS — novos campos por edição
-- =========================================================

-- Idioma da edição ("pt", "en", "it", "fr", "es", …)
ALTER TABLE editions ADD COLUMN IF NOT EXISTS language TEXT;

-- ID da edição na Open Library (ex: "OL123M")
ALTER TABLE editions ADD COLUMN IF NOT EXISTS ol_edition_id TEXT UNIQUE;

-- ID do volume no Google Books (ex: "zyTCAlFPjgYC")
ALTER TABLE editions ADD COLUMN IF NOT EXISTS google_books_id TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS editions_ol_edition_id_idx ON editions (ol_edition_id) WHERE ol_edition_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS editions_google_books_id_idx ON editions (google_books_id) WHERE google_books_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS editions_language_idx ON editions (language);

-- =========================================================
-- VIEW: amigos que leram a mesma OBRA (qualquer edição/idioma)
-- Usada para o cruzamento social core do app
-- =========================================================
CREATE OR REPLACE VIEW friends_shared_works AS
SELECT
  ub1.user_id   AS user_id,
  ub2.user_id   AS friend_id,
  e1.work_id    AS work_id,
  ub1.id        AS my_user_book_id,
  ub2.id        AS friend_user_book_id,
  ub1.status    AS my_status,
  ub2.status    AS friend_status,
  e1.id         AS my_edition_id,
  e2.id         AS friend_edition_id,
  e1.language   AS my_language,
  e2.language   AS friend_language
FROM user_books ub1
JOIN editions e1 ON e1.id = ub1.edition_id
JOIN user_books ub2 ON ub2.edition_id IN (
  SELECT id FROM editions WHERE work_id = e1.work_id
)
WHERE ub1.user_id <> ub2.user_id;

COMMENT ON VIEW friends_shared_works IS
  'Cruza user_books pelo work_id — permite que leitores de edições/idiomas diferentes apareçam como tendo lido o mesmo livro';
