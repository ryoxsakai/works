-- テスト印刷のダミーデータ（単語50件・文法50題）。
-- このデータ専用の識別名を使い、既存行は一切更新・削除しない。
-- 旧スクリプトのデータを含め、実行前に同名の問題集・単元が重複していないことを確認する。

INSERT INTO word_books (name, sort_order)
SELECT 'ダミー英単語帳', 0
WHERE NOT EXISTS (SELECT 1 FROM word_books WHERE name = 'ダミー英単語帳');
INSERT INTO word_entries (book_id, no, sub_no, kind, headword, meaning, example, example_meaning) VALUES
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 1, 0, 'word', 'decide', 'を決める', 'She decided to study abroad next year.', '彼女は来年留学することに決めた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 1, 1, 'word', 'decision', '決定、決心', 'It was a difficult decision for him.', 'それは彼にとって難しい決断だった。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 2, 0, 'word', 'improve', 'を改善する、向上させる', 'Reading every day will improve your English.', '毎日読むことで英語力が向上する。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 2, 1, 'word', 'improvement', '改善、向上', 'There has been a great improvement in his grades.', '彼の成績は大きく向上した。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 3, 0, 'word', 'suggest', 'を提案する、示唆する', 'My teacher suggested that I read more books.', '先生は私にもっと本を読むよう提案した。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 3, 1, 'word', 'suggestion', '提案', 'Thank you for your helpful suggestion.', '役に立つ提案をありがとう。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 4, 0, 'word', 'consider', 'をよく考える、みなす', 'Please consider my offer carefully.', '私の申し出をよく考えてください。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 5, 0, 'word', 'prefer', 'の方を好む', 'I prefer tea to coffee.', '私はコーヒーより紅茶が好きだ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 6, 0, 'word', 'explain', 'を説明する', 'Could you explain the rule again?', 'そのルールをもう一度説明してくれますか。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 6, 1, 'word', 'explanation', '説明', 'His explanation was easy to understand.', '彼の説明はわかりやすかった。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 7, 0, 'word', 'describe', 'を描写する、説明する', 'Describe your hometown in three sentences.', 'あなたの故郷を3文で描写しなさい。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 8, 0, 'word', 'require', 'を必要とする、要求する', 'This job requires patience.', 'この仕事には忍耐が必要だ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 9, 0, 'word', 'provide', 'を提供する、与える', 'The school provides lunch for students.', 'その学校は生徒に昼食を提供している。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 10, 0, 'word', 'reduce', 'を減らす', 'We should reduce the amount of plastic waste.', 'プラスチックごみの量を減らすべきだ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 10, 1, 'word', 'reduction', '減少、削減', 'The company announced a reduction in costs.', 'その会社は経費の削減を発表した。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 11, 0, 'word', 'increase', '増える、を増やす', 'The number of visitors increased last year.', '昨年は訪問者の数が増えた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 12, 0, 'word', 'achieve', 'を達成する', 'She worked hard to achieve her goal.', '彼女は目標を達成するために懸命に努力した。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 12, 1, 'word', 'achievement', '達成、業績', 'Winning the contest was a great achievement.', 'コンテストでの優勝は大きな業績だった。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 13, 0, 'word', 'avoid', 'を避ける', 'Try to avoid making the same mistake.', '同じ間違いをしないようにしなさい。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 14, 0, 'word', 'allow', 'を許す、可能にする', 'My parents allowed me to go to the concert.', '両親は私がコンサートに行くのを許してくれた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 15, 0, 'word', 'compare', 'を比較する', 'Compare the two pictures carefully.', '2枚の絵を注意深く比べなさい。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 15, 1, 'word', 'comparison', '比較', 'A comparison of the data shows a clear trend.', 'データを比較すると明確な傾向がわかる。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 16, 0, 'word', 'depend', '頼る、次第である', 'The result depends on your effort.', '結果はあなたの努力次第だ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 17, 0, 'word', 'develop', 'を発達させる、開発する', 'The city developed rapidly after the war.', 'その都市は戦後急速に発展した。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 18, 0, 'word', 'encourage', 'を励ます、促す', 'The coach encouraged the players to try again.', 'コーチは選手たちにもう一度挑戦するよう励ました。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 19, 0, 'word', 'establish', 'を設立する、確立する', 'The school was established in 1920.', 'その学校は1920年に設立された。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 20, 0, 'word', 'expect', 'を予期する、期待する', 'I didn''t expect him to come so early.', '彼がそんなに早く来るとは思わなかった。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 21, 0, 'word', 'available', '利用できる、手に入る', 'Tickets are available online.', 'チケットはオンラインで入手できる。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 22, 0, 'word', 'necessary', '必要な', 'Is it necessary to bring a dictionary?', '辞書を持ってくる必要がありますか。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 23, 0, 'word', 'familiar', 'よく知られた、精通している', 'This song sounds familiar to me.', 'この歌は聞き覚えがある。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 24, 0, 'word', 'efficient', '効率的な', 'This is an efficient way to learn new words.', 'これは新しい単語を覚える効率的な方法だ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 25, 0, 'word', 'environment', '環境', 'We must protect the natural environment.', '私たちは自然環境を守らなければならない。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 26, 0, 'word', 'opportunity', '機会', 'This trip is a good opportunity to practice English.', 'この旅行は英語を練習する良い機会だ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 27, 0, 'word', 'influence', '影響、に影響を与える', 'Music had a strong influence on her life.', '音楽は彼女の人生に強い影響を与えた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 28, 0, 'word', 'purpose', '目的', 'What is the purpose of your visit?', '訪問の目的は何ですか。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 29, 0, 'word', 'attitude', '態度、姿勢', 'He has a positive attitude toward learning.', '彼は学ぶことに前向きな姿勢を持っている。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 30, 0, 'word', 'effort', '努力', 'Your effort will be rewarded someday.', 'あなたの努力はいつか報われるだろう。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 31, 0, 'word', 'advantage', '利点、有利', 'Speaking two languages is a big advantage.', '2か国語を話せることは大きな利点だ。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 32, 0, 'word', 'situation', '状況、立場', 'The situation is getting better.', '状況は良くなってきている。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 33, 0, 'word', 'responsible', '責任がある', 'Who is responsible for this project?', 'このプロジェクトの責任者は誰ですか。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 34, 0, 'word', 'recently', '最近', 'I have recently started jogging.', '私は最近ジョギングを始めた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 35, 0, 'idiom', 'look forward to ~ing', '~するのを楽しみに待つ', 'I''m looking forward to seeing you again.', 'またあなたに会えるのを楽しみにしています。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 36, 0, 'idiom', 'take care of ~', '~の世話をする', 'She takes care of her little brother after school.', '彼女は放課後、弟の世話をしている。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 37, 0, 'idiom', 'give up ~', '~をあきらめる、やめる', 'Don''t give up your dream.', '夢をあきらめてはいけない。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 38, 0, 'idiom', 'be able to do', '~することができる', 'He will be able to swim soon.', '彼はすぐに泳げるようになるだろう。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 39, 0, 'idiom', 'in spite of ~', '~にもかかわらず', 'They went out in spite of the rain.', '雨にもかかわらず彼らは出かけた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 40, 0, 'idiom', 'come up with ~', '~を思いつく', 'She came up with a good idea.', '彼女は良い考えを思いついた。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 41, 0, 'idiom', 'make up one''s mind', '決心する', 'I made up my mind to study medicine.', '私は医学を学ぶ決心をした。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 42, 0, 'idiom', 'as a result', 'その結果', 'He practiced hard. As a result, he won the race.', '彼は懸命に練習した。その結果、レースに勝った。'),
  ((SELECT id FROM word_books WHERE name = 'ダミー英単語帳'), 43, 0, 'idiom', 'be interested in ~', '~に興味がある', 'My brother is interested in science.', '兄は科学に興味がある。')
ON CONFLICT (book_id, no, sub_no) DO NOTHING;

INSERT INTO grammar_books (name, sort_order)
SELECT 'ダミー英文法問題集', 0
WHERE NOT EXISTS (SELECT 1 FROM grammar_books WHERE name = 'ダミー英文法問題集');
INSERT INTO grammar_units (book_id, name, sort_order)
SELECT b.id, '時制', 0 FROM grammar_books b
WHERE b.name = 'ダミー英文法問題集'
  AND NOT EXISTS (SELECT 1 FROM grammar_units u WHERE u.book_id = b.id AND u.name = '時制');
INSERT INTO grammar_units (book_id, name, sort_order)
SELECT b.id, '助動詞', 1 FROM grammar_books b
WHERE b.name = 'ダミー英文法問題集'
  AND NOT EXISTS (SELECT 1 FROM grammar_units u WHERE u.book_id = b.id AND u.name = '助動詞');
INSERT INTO grammar_units (book_id, name, sort_order)
SELECT b.id, '不定詞', 2 FROM grammar_books b
WHERE b.name = 'ダミー英文法問題集'
  AND NOT EXISTS (SELECT 1 FROM grammar_units u WHERE u.book_id = b.id AND u.name = '不定詞');
INSERT INTO grammar_units (book_id, name, sort_order)
SELECT b.id, '動名詞', 3 FROM grammar_books b
WHERE b.name = 'ダミー英文法問題集'
  AND NOT EXISTS (SELECT 1 FROM grammar_units u WHERE u.book_id = b.id AND u.name = '動名詞');
INSERT INTO grammar_units (book_id, name, sort_order)
SELECT b.id, '関係詞', 4 FROM grammar_books b
WHERE b.name = 'ダミー英文法問題集'
  AND NOT EXISTS (SELECT 1 FROM grammar_units u WHERE u.book_id = b.id AND u.name = '関係詞');

-- 時制
INSERT INTO grammar_questions (unit_id, no, type, question, choices, answer, explanation) VALUES
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 1, 'choice', 'I (　　) to the library every Sunday.', '["go", "went", "am going", "have gone"]', '1', '習慣を表すときは現在形を使う。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 2, 'choice', 'She (　　) dinner when I called her last night.', '["cooks", "was cooking", "has cooked", "is cooking"]', '2', '過去のある時点で進行中の動作は過去進行形。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 3, 'choice', 'We (　　) each other since we were children.', '["know", "knew", "have known", "are knowing"]', '3', 'since ~ と共に「ずっと~している」状態は現在完了形。knowは進行形にしない。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 4, 'choice', 'By the time he arrived, the movie (　　).', '["already started", "has already started", "had already started", "already starts"]', '3', '過去のある時点より前に完了したことは過去完了形。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 5, 'choice', 'If it (　　) tomorrow, we will stay home.', '["rains", "will rain", "rained", "is raining"]', '1', '時・条件の副詞節では未来のことも現在形で表す。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 6, 'choice', 'I (　　) my homework yet.', '["didn''t finish", "haven''t finished", "don''t finish", "wasn''t finishing"]', '2', 'yet を伴う否定文は現在完了形が基本。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 7, 'order', '私は3年間ずっと英語を勉強している。
I (　　)(　　)(　　)(　　) three years.', '["have", "English", "for", "studied"]', 'I have studied English for three years.', '継続を表す現在完了。for + 期間。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 8, 'error', 'He [u]has visited[/u] Kyoto [u]last[/u] year [u]with[/u] his [u]family[/u].', NULL, '① has visited → visited', 'last year など明確な過去を表す語句は現在完了形と一緒に使えない。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 9, 'fill', '次の文の（　　）に適切な語を入れなさい。
The train (　　) at 9:00 tomorrow morning.（leave を適切な形に）', NULL, 'leaves', '時刻表など確定した未来の予定は現在形で表せる。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '時制'), 10, 'choice', 'This time next week, I (　　) on the beach in Okinawa.', '["lie", "will be lying", "have lain", "lay"]', '2', '未来のある時点で進行中の動作は未来進行形。')
ON CONFLICT (unit_id, no) DO NOTHING;

-- 助動詞
INSERT INTO grammar_questions (unit_id, no, type, question, choices, answer, explanation) VALUES
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 11, 'choice', 'You (　　) be tired after such a long walk.', '["must", "should not", "need not", "cannot"]', '1', '「~に違いない」という確信は must。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 12, 'choice', 'He (　　) have seen me, because he was not there.', '["must", "cannot", "should", "will"]', '2', 'cannot have + 過去分詞で「~したはずがない」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 13, 'choice', 'You (　　) go to school tomorrow. It''s a holiday.', '["must", "don''t have to", "have to", "should"]', '2', 'don''t have to は「~する必要はない」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 14, 'choice', 'I (　　) rather stay home than go out tonight.', '["would", "should", "could", "might"]', '1', 'would rather A than B で「BするよりむしろAしたい」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 15, 'choice', 'You (　　) have told me earlier. I could have helped you.', '["should", "must", "may", "will"]', '1', 'should have + 過去分詞で「~すべきだったのに(しなかった)」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 16, 'choice', 'When I was a child, I (　　) often play in this park.', '["would", "should", "must", "shall"]', '1', '過去の習慣的動作を表す would。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 17, 'order', '彼はその知らせを聞いて驚いたかもしれない。
He (　　)(　　)(　　) surprised at the news.', '["been", "may", "have"]', 'He may have been surprised at the news.', 'may have + 過去分詞で「~したかもしれない」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 18, 'error', 'You [u]had better[/u] [u]not to[/u] eat [u]too much[/u] [u]before[/u] bed.', NULL, '② not to → not', 'had better の否定は had better not + 動詞の原形。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 19, 'fill', '次の文の（　　）に適切な語を入れなさい。
(　　) I open the window? ― Sure, go ahead.', NULL, 'Shall（May も可）', 'Shall I ~? で「~しましょうか」と申し出る表現。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '助動詞'), 20, 'choice', 'There (　　) to be a big tree in front of the station.', '["used", "was used", "use", "is used"]', '1', 'used to do で「以前は~だった(今は違う)」。')
ON CONFLICT (unit_id, no) DO NOTHING;

-- 不定詞
INSERT INTO grammar_questions (unit_id, no, type, question, choices, answer, explanation) VALUES
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 21, 'choice', 'It is important (　　) every day.', '["practice", "to practice", "practiced", "practicing"]', '2', '形式主語 it ... to do の構文。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 22, 'choice', 'I have no friends (　　) with.', '["to play", "to play them", "playing", "play"]', '1', '形容詞的用法。play with friends の関係で前置詞 with が残る。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 23, 'choice', 'She was kind enough (　　) me the way.', '["show", "showing", "to show", "shown"]', '3', '形容詞 + enough to do で「~するほど…」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 24, 'choice', 'The box was too heavy for me (　　).', '["to carry", "to carry it", "carrying", "carry"]', '1', 'too ... to do の構文。主語と目的語が同じなので it は不要。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 25, 'choice', 'My mother told me (　　) late.', '["not be", "to not being", "not to be", "don''t be"]', '3', 'tell + 人 + not to do で「~しないように言う」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 26, 'choice', 'He seems (　　) ill last week.', '["to be", "to have been", "being", "been"]', '2', '述語動詞より前のことは完了不定詞 to have + 過去分詞。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 27, 'order', '私は彼にその本を読むように頼んだ。
I (　　)(　　)(　　)(　　) the book.', '["read", "asked", "to", "him"]', 'I asked him to read the book.', 'ask + 人 + to do で「人に~するよう頼む」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 28, 'error', 'I [u]went[/u] to the station [u]for[/u] [u]meet[/u] my uncle [u]yesterday[/u].', NULL, '② for → to', '目的を表すのは副詞的用法の to 不定詞。for + 動詞の原形は不可。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 29, 'fill', '次の文の（　　）に適切な語を入れなさい。
I don''t know what (　　) do next.', NULL, 'to', '疑問詞 + to do で「何を~すべきか」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '不定詞'), 30, 'choice', 'Let me (　　) you with your bag.', '["help", "to help", "helping", "helped"]', '1', '使役動詞 let + 目的語 + 原形不定詞。')
ON CONFLICT (unit_id, no) DO NOTHING;

-- 動名詞
INSERT INTO grammar_questions (unit_id, no, type, question, choices, answer, explanation) VALUES
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 31, 'choice', 'He finished (　　) the report before noon.', '["write", "to write", "writing", "written"]', '3', 'finish は目的語に動名詞をとる。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 32, 'choice', 'Would you mind (　　) the door?', '["close", "to close", "closing", "closed"]', '3', 'mind は目的語に動名詞をとる。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 33, 'choice', 'I''m used to (　　) up early.', '["get", "getting", "got", "be getting"]', '2', 'be used to ~ing で「~するのに慣れている」。to は前置詞。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 34, 'choice', 'Remember (　　) this letter tomorrow.', '["to post", "posting", "post", "posted"]', '1', 'remember to do は「(これから)忘れずに~する」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 35, 'choice', 'I remember (　　) him at the party last year.', '["to meet", "meeting", "meet", "met"]', '2', 'remember ~ing は「(過去に)~したことを覚えている」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 36, 'choice', 'She is proud of her son (　　) a doctor.', '["being", "to be", "be", "is"]', '1', '意味上の主語 her son + 動名詞 being。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 37, 'order', 'この映画は何度も見る価値がある。
This movie (　　)(　　)(　　)(　　) times.', '["is", "many", "worth", "watching"]', 'This movie is worth watching many times.', 'be worth ~ing で「~する価値がある」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 38, 'error', '[u]Thank[/u] you [u]for[/u] [u]invite[/u] me to [u]your[/u] party.', NULL, '③ invite → inviting', '前置詞の後ろは動名詞。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 39, 'fill', '次の文の（　　）に適切な語を入れなさい。
It is no use (　　) over spilt milk.（cry を適切な形に）', NULL, 'crying', 'It is no use ~ing で「~しても無駄だ」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '動名詞'), 40, 'choice', 'How about (　　) out for dinner tonight?', '["go", "to go", "going", "went"]', '3', 'How about ~ing? で「~するのはどうですか」。')
ON CONFLICT (unit_id, no) DO NOTHING;

-- 関係詞
INSERT INTO grammar_questions (unit_id, no, type, question, choices, answer, explanation) VALUES
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 41, 'choice', 'This is the book (　　) I bought yesterday.', '["who", "which", "whose", "what"]', '2', '先行詞が物で目的格の関係代名詞は which (that)。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 42, 'choice', 'I have a friend (　　) father is a pilot.', '["who", "which", "whose", "whom"]', '3', '所有格の関係代名詞 whose。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 43, 'choice', '(　　) he said surprised everyone.', '["That", "Which", "What", "Who"]', '3', '先行詞を含む関係代名詞 what「~すること・もの」。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 44, 'choice', 'This is the town (　　) I was born.', '["which", "where", "what", "who"]', '2', '場所を表す先行詞 + 関係副詞 where。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 45, 'choice', 'I''ll never forget the day (　　) we first met.', '["when", "where", "which", "what"]', '1', '時を表す先行詞 + 関係副詞 when。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 46, 'choice', 'He said he was ill, (　　) was a lie.', '["that", "what", "which", "who"]', '3', '前の文全体を先行詞とする非制限用法の which。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 47, 'order', 'これが私が探していた鍵です。
This is the key (　　)(　　)(　　)(　　) for.', '["was", "I", "looking", "that"]', 'This is the key that I was looking for.', '目的格の関係代名詞 that。look for の for が残る。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 48, 'error', 'The woman [u]which[/u] lives [u]next door[/u] [u]is[/u] a [u]famous[/u] singer.', NULL, '① which → who', '先行詞が人で主格の関係代名詞は who (that)。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 49, 'fill', '次の文の（　　）に適切な語を入れなさい。
This is the reason (　　) I was late.', NULL, 'why', '理由を表す先行詞 reason + 関係副詞 why。'),
  ((SELECT u.id FROM grammar_units u JOIN grammar_books b ON b.id = u.book_id WHERE b.name = 'ダミー英文法問題集' AND u.name = '関係詞'), 50, 'choice', 'You can invite (　　) wants to come.', '["whoever", "whatever", "whichever", "however"]', '1', '複合関係代名詞 whoever「~する人は誰でも」。')
ON CONFLICT (unit_id, no) DO NOTHING;
