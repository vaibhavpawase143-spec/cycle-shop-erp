async function generateSequentialFrames(client, shopId, rawPrefix, quantity, reservedFrames = []) {
  const count = Number(quantity);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('Quantity must be a positive whole number.');
  }

  const cleaned = String(rawPrefix || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const basePrefix = cleaned || 'CYC';

  await client.query(
    'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))',
    [shopId, basePrefix]
  );
  const existingRes = await client.query(
    `SELECT UPPER(frame_number) AS frame_number
     FROM cycle_units
     WHERE shop_id = $1 AND UPPER(frame_number) LIKE $2`,
    [shopId, `${basePrefix}-%`]
  );
  const existingFrames = new Set(existingRes.rows.map((row) => row.frame_number));
  for (const frame of reservedFrames) {
    existingFrames.add(String(frame || '').trim().toUpperCase());
  }
  const generated = [];
  const padWidth = Math.max(3, String(count).length);

  for (let sequence = 1; generated.length < count; sequence += 1) {
    const candidate = `${basePrefix}-${String(sequence).padStart(padWidth, '0')}`;
    if (!existingFrames.has(candidate)) {
      existingFrames.add(candidate);
      generated.push(candidate);
    }
  }

  return generated;
}

module.exports = { generateSequentialFrames };
