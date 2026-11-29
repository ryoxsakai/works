-- Optional shared text for fixed grammar sections, e.g. a dialogue with multiple numbered blanks.
CREATE TABLE IF NOT EXISTS fixed_grammar_section_context (
  section_id INTEGER PRIMARY KEY REFERENCES fixed_grammar_sections(id) ON DELETE CASCADE,
  label TEXT,
  context TEXT NOT NULL CHECK (length(trim(context)) > 0),
  options TEXT
);
