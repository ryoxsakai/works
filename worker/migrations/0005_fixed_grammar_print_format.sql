-- Source labels for books whose printed numbering resets within a unit.
-- Existing fixed test rows and their API shape remain unchanged.
CREATE TABLE IF NOT EXISTS fixed_grammar_question_format (
  question_id INTEGER PRIMARY KEY REFERENCES fixed_grammar_questions(id) ON DELETE CASCADE,
  source_label TEXT NOT NULL CHECK (length(trim(source_label)) BETWEEN 1 AND 32),
  option_labels TEXT,
  answer_labels TEXT
);
CREATE TABLE IF NOT EXISTS fixed_grammar_section_format (
  section_id INTEGER PRIMARY KEY REFERENCES fixed_grammar_sections(id) ON DELETE CASCADE,
  source_heading TEXT,
  shared_options TEXT,
  shared_option_labels TEXT,
  shared_placement TEXT CHECK (shared_placement IN ('before','after'))
);
