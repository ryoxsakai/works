-- Fixed editions, sections, and numbered questions for Grammar II.
-- Independent of the sampled Grammar I question bank. Run before publishing the text view.
CREATE TABLE IF NOT EXISTS fixed_grammar_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_key TEXT NOT NULL,
  series_title TEXT NOT NULL,
  test_no INTEGER NOT NULL CHECK (test_no > 0),
  expected_questions INTEGER NOT NULL CHECK (expected_questions > 0),
  ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
  UNIQUE (series_key, test_no)
);

CREATE TABLE IF NOT EXISTS fixed_grammar_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id INTEGER NOT NULL REFERENCES fixed_grammar_tests(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position > 0),
  directions TEXT NOT NULL CHECK (length(trim(directions)) > 0),
  UNIQUE (test_id, position),
  UNIQUE (id, test_id)
);

CREATE TABLE IF NOT EXISTS fixed_grammar_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id INTEGER NOT NULL,
  section_id INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position > 0),
  source_no INTEGER NOT NULL CHECK (source_no > 0),
  kind TEXT NOT NULL CHECK (kind IN ('choice','order','error_choice','error_correction','fill')),
  stem TEXT NOT NULL CHECK (length(trim(stem)) > 0),
  options TEXT,
  attribution TEXT,
  answer_label INTEGER CHECK (answer_label BETWEEN 1 AND 10),
  answer_text TEXT NOT NULL CHECK (length(trim(answer_text)) > 0),
  explanation TEXT NOT NULL CHECK (length(trim(explanation)) > 0),
  FOREIGN KEY (section_id, test_id) REFERENCES fixed_grammar_sections(id, test_id) ON DELETE CASCADE,
  UNIQUE (test_id, source_no),
  UNIQUE (section_id, position)
);

CREATE INDEX IF NOT EXISTS fixed_grammar_questions_test_section ON fixed_grammar_questions(test_id, section_id, position);
