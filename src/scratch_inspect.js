import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.INTERNAL_DB_URL,
});

async function main() {
  try {
    const res = await pool.query("SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_name = 'document_chunks'");
    console.log("Columns:", res.rows);
    
    // Also let's check one row if it exists
    const sample = await pool.query("SELECT id, title, category, length(embedding::text) as emb_len FROM document_chunks LIMIT 1");
    console.log("Sample:", sample.rows);
  } catch (err) {
    console.error("Error:", err);
  } finally {
    await pool.end();
  }
}

main();
