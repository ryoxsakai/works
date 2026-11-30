import { lessonRecordNeedsReview } from "../shared/lesson-attribution.js?v=3";
import { sameLessonEvent } from "../shared/lesson-plan.js?v=2";

// Use the same eligible storage as the record card. A title is never an owner ID.
export function profileSharedMemoSource(rows, preferredTarget = null) {
  const candidates = preferredTarget
    ? rows.filter(({ target }) => sameLessonEvent(target, preferredTarget))
    : rows;
  const usable = candidates.filter(({ record }) => !lessonRecordNeedsReview(record));
  const ownerRows = usable.filter(({ record }) => record.owner_memo_storage === "owner_id"
    && record.attribution_status === "confirmed" && record.owner_id);
  const owners = new Set(ownerRows.map(({ record }) => record.owner_id));
  const legacy = usable.some(({ record }) => record.owner_memo_storage !== "owner_id");
  if (owners.size > 1 || (owners.size && legacy)) return { kind: "ambiguous" };
  if (owners.size === 1) {
    const { record, target } = ownerRows.at(-1);
    return { kind: "owner", ownerId: record.owner_id, target };
  }
  // Historical cards used the name-based field, which the profile labels 授業方針.
  // Never route an unverified owner-history record through that legacy store.
  if (legacy && candidates.every(({ record }) => record.record_storage !== "d1_owner"
    || (!lessonRecordNeedsReview(record) && record.owner_memo_storage !== "owner_id"))) return { kind: "legacy" };
  return { kind: "unavailable" };
}
