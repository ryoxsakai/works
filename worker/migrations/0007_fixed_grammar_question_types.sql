-- Additive metadata for source-printed question type boxes. No question text is changed.
CREATE TABLE IF NOT EXISTS fixed_grammar_question_types (
  question_id INTEGER PRIMARY KEY REFERENCES fixed_grammar_questions(id) ON DELETE CASCADE,
  question_type TEXT NOT NULL CHECK (question_type IN ('A', 'B', 'C', 'D', 'E'))
);
