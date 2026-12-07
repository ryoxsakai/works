-- Optional source-defined units. Books without rows keep the legacy 100-number sections.
CREATE TABLE IF NOT EXISTS word_book_sections (
  book_id INTEGER NOT NULL REFERENCES word_books(id) ON DELETE CASCADE,
  section_no INTEGER NOT NULL CHECK (section_no BETWEEN 1 AND 9999),
  first_no INTEGER NOT NULL CHECK (first_no > 0),
  last_no INTEGER NOT NULL CHECK (last_no >= first_no),
  PRIMARY KEY (book_id, section_no),
  UNIQUE (book_id, first_no)
);
