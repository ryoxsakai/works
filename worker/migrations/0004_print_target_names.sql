-- Keep book IDs, imported entries and saved print settings unchanged.
-- Rename only a unique matching book with the expected numbered headword set.
WITH targets(new_name, old_name, alias, total) AS (
  VALUES ('英単語Target 1900', 'Target 1900', 'Target 1900', 1900),
         ('英単語Target 1400', 'Target 1400', 'Target 1400', 1400),
         ('英熟語Target 1000', 'Target 1000', 'Target 1000（熟語）', 1000)
)
UPDATE word_books AS b
   SET name = (
     SELECT t.new_name FROM targets t WHERE b.name IN (t.old_name, t.alias)
   )
 WHERE EXISTS (
   SELECT 1 FROM targets t WHERE b.name IN (t.old_name, t.alias)
     AND (SELECT COUNT(*) FROM word_books other WHERE other.name IN (t.old_name, t.alias, t.new_name)) = 1
     AND (SELECT COUNT(*) FROM word_entries e WHERE e.book_id = b.id AND e.sub_no = 0 AND e.no BETWEEN 1 AND t.total) = t.total
     AND NOT EXISTS (SELECT 1 FROM word_entries e WHERE e.book_id = b.id AND (e.no < 1 OR e.no > t.total))
 );
