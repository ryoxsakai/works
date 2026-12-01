-- Separate from existing Word II and Word I tables; seed privately.
CREATE TABLE IF NOT EXISTS fixed_target_finish_tests (
  range_no INTEGER NOT NULL PRIMARY KEY CHECK(range_no BETWEEN 1 AND 20),
  payload TEXT NOT NULL CHECK(json_valid(payload))
    CHECK(json_extract(payload, '$.book') IS 'target-finish')
    CHECK(json_extract(payload, '$.range') IS printf('%02d', range_no))
    CHECK(json_array_length(payload, '$.wordNumbers') IS 20),
  source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64 AND source_sha256 NOT GLOB '*[^0-9a-f]*'),
  ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1))
);
