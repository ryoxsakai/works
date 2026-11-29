-- ===== テスト印刷（/print/） =====
-- 本番データの投入手順・列の書式は worker/seed/README.md を参照。

-- 単語帳
CREATE TABLE IF NOT EXISTS word_books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 単語帳の各項目。派生語は見出し語と同じnoで sub_no=1,2,... の別行にする(表示は「120-1」)。
-- 見出し語は sub_no=0。kindは 'word'(単語) / 'idiom'(熟語)。
CREATE TABLE IF NOT EXISTS word_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES word_books(id),
  no INTEGER NOT NULL,
  sub_no INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'word' CHECK (kind IN ('word', 'idiom')),
  headword TEXT NOT NULL,
  meaning TEXT NOT NULL,
  example TEXT,
  example_meaning TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (book_id, no, sub_no)
);

CREATE INDEX IF NOT EXISTS idx_word_entries_book_no ON word_entries (book_id, no, sub_no);

-- 文法問題集
CREATE TABLE IF NOT EXISTS grammar_books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 文法問題集の単元
CREATE TABLE IF NOT EXISTS grammar_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES grammar_books(id),
  name TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 文法問題。typeは 'choice'(4択) / 'order'(整序) / 'error'(正誤) / 'fill'(空所補充・記述)。
-- choicesはJSON配列の文字列(4択の選択肢、整序の語群)。それ以外はNULL。
-- answerは choice のとき正解の選択肢番号(1始まり)、それ以外は解答の文字列。
CREATE TABLE IF NOT EXISTS grammar_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL REFERENCES grammar_units(id),
  no INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'choice' CHECK (type IN ('choice', 'order', 'error', 'fill')),
  question TEXT NOT NULL,
  choices TEXT,
  answer TEXT NOT NULL,
  explanation TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (unit_id, no)
);

CREATE INDEX IF NOT EXISTS idx_grammar_questions_unit_no ON grammar_questions (unit_id, no);
