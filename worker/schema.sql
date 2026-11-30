CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  calendar_tag TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lesson_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id),
  calendar_event_id TEXT,
  lesson_date TEXT,
  note TEXT,
  score TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS student_chart_headings (
  student_group TEXT NOT NULL,
  student_name TEXT NOT NULL,
  title TEXT,
  print_name TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  PRIMARY KEY (student_group, student_name)
);

CREATE TABLE IF NOT EXISTS academic_years (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year_id INTEGER REFERENCES academic_years(id),
  label TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS curriculum_entries (
  calendar_event_id TEXT PRIMARY KEY,
  completed INTEGER DEFAULT 0,
  lesson_plan TEXT,
  confirmation_test TEXT,
  homework TEXT,
  lesson_memo TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  text TEXT NOT NULL,
  completed INTEGER DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS candidate_schools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  school_name TEXT NOT NULL,
  school_type TEXT NOT NULL,
  rank INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS goal_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  text TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS student_prefs (
  name TEXT PRIMARY KEY,
  print_name TEXT,
  memo TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  start_time TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS material_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_material_categories_unique_name
  ON material_categories(lower(trim(name)));

CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES material_categories(id),
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_materials_category_order
  ON materials(category_id, sort_order, id);

CREATE TABLE IF NOT EXISTS material_chapters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 同一教材内のチャプター名は、前後の空白と英字の大小を無視して一意にする。
-- 既存DBへの適用時はWorkerのensureCurriculumIntegrityが重複を安全に統合してから
-- 同じインデックスを作成する。
CREATE UNIQUE INDEX IF NOT EXISTS idx_material_chapters_unique_name
  ON material_chapters(material_id, lower(trim(name)));

CREATE TABLE IF NOT EXISTS student_materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  material_id INTEGER NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chapter_progress (
  name TEXT NOT NULL,
  chapter_id INTEGER NOT NULL,
  completed INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (name, chapter_id)
);

-- Googleのリフレッシュトークンを保存する単一行テーブル(単一ユーザー運用のためid=1固定)。
-- サーバー(Worker)側でこれを使ってアクセストークンを都度発行するため、
-- ブラウザ側のタブ状態やサードパーティCookie制限に左右されずログイン状態を維持できる。
CREATE TABLE IF NOT EXISTS google_auth (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  refresh_token TEXT NOT NULL,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- ChatGPT Plugin（MCP）のOAuth認可に使う登録済みクライアントと短命の認可コード。
CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
  client_id TEXT PRIMARY KEY,
  redirect_uris TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
  code TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  scope TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

-- MCPからの授業記録変更履歴。取り消し時は現在値との競合を確認する。
CREATE TABLE IF NOT EXISTS mcp_schedule_changes (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  action TEXT NOT NULL,
  changed_fields TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  undone_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mcp_schedule_changes_event
  ON mcp_schedule_changes(event_id, created_at DESC);

-- MCPからの生徒メモ・印刷用氏名の変更履歴。取り消し時は現在値との競合を確認する。
CREATE TABLE IF NOT EXISTS mcp_student_profile_changes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  action TEXT NOT NULL,
  changed_fields TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  undone_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mcp_student_profile_changes_name
  ON mcp_student_profile_changes(name, created_at DESC);

-- SS管理: 問題作成案件の進行状況。画面は閲覧専用とし、更新はMCPから行う。
CREATE TABLE IF NOT EXISTS ss_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('原稿待ち', '素材案作成中', '素材案確認待ち', '問題作成中', '完了')),
  deadline TEXT NOT NULL,
  memo TEXT,
  last_source_email_id TEXT,
  last_source_email_subject TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ss_projects_unique_name
  ON ss_projects(lower(trim(name)));
CREATE INDEX IF NOT EXISTS idx_ss_projects_deadline
  ON ss_projects(status, deadline);

-- メールを根拠にMCPから行ったSS案件の登録・更新履歴。
CREATE TABLE IF NOT EXISTS mcp_ss_project_changes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  action TEXT NOT NULL,
  changed_fields TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  source_email_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mcp_ss_project_changes_project
  ON mcp_ss_project_changes(project_id, created_at DESC);

-- 教材ライブラリのファイルとGoogleカレンダー予定の対応。
CREATE TABLE IF NOT EXISTS schedule_material_links (
  calendar_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  material_file_id TEXT NOT NULL,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (calendar_id, event_id, material_file_id)
);


-- 入試管理: 大学・方式・試験段階ごとの日程。複数日程は1日ごとに1行で保存する。
CREATE TABLE IF NOT EXISTS admission_events (
  id TEXT PRIMARY KEY,
  university TEXT NOT NULL,
  selection_type TEXT NOT NULL DEFAULT 'general',
  stage TEXT NOT NULL,
  schedule_date TEXT NOT NULL,
  end_date TEXT,
  notes TEXT,
  source_url TEXT,
  color TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_admission_events_date ON admission_events(schedule_date);
CREATE INDEX IF NOT EXISTS idx_admission_events_stage ON admission_events(stage);

CREATE TABLE IF NOT EXISTS todo_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);

-- Plans are independent of event IDs. Existing actual lesson records are unchanged.
CREATE TABLE IF NOT EXISTS term_lesson_plans (
  term_id INTEGER NOT NULL, calendar_id TEXT NOT NULL, title TEXT NOT NULL,
  ordinal INTEGER NOT NULL, value TEXT NOT NULL, revision INTEGER NOT NULL,
  PRIMARY KEY (term_id, calendar_id, title, ordinal)
);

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
