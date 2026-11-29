CREATE TABLE IF NOT EXISTS fixed_word2_tests (
  book_key TEXT NOT NULL CHECK(book_key IN ('target-head', 'target-derived', 'teppeki')),
  range_no INTEGER NOT NULL CHECK(range_no BETWEEN 1 AND 19 AND (book_key <> 'teppeki' OR range_no <= 10)),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
  PRIMARY KEY (book_key, range_no)
);
