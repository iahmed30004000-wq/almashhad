// سجل الأحداث: كل كتابة بتسجّل مين، متى، شو، على أي مفتاح. بيُضاف عليه بس (القاعدة بتمنع التعديل والمسح).
const MAX_SUMMARY = 500; // تقني: حد طول الملخص

/** db: pool أو client (جوّا معاملة الكتابة نفسها). ما بيدخل أسرار: الملخص وصف قصير بس. */
export function recordEvent(db, { actor, verb, entity, entityId = '', summary = '' }) {
  return db.query('INSERT INTO events (actor, verb, entity, entity_id, summary) VALUES ($1, $2, $3, $4, $5)', [actor, verb, entity, String(entityId), String(summary).slice(0, MAX_SUMMARY)]);
}

export async function listEvents(pool, limit) {
  return (await pool.query('SELECT id, at, actor, verb, entity, entity_id AS "entityId", summary FROM events ORDER BY id DESC LIMIT $1', [limit])).rows;
}
