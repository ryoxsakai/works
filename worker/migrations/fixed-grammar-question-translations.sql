-- Workbooks retain the existing answer and explanation independently of the translation.
CREATE TABLE IF NOT EXISTS fixed_grammar_question_translations (
  question_id INTEGER PRIMARY KEY REFERENCES fixed_grammar_questions(id) ON DELETE CASCADE,
  translation TEXT NOT NULL CHECK (length(trim(translation)) > 0)
);
