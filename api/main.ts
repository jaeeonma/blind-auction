// npm run api — runs the API as its own process, separate from the Indexer (design.md 3번).
// The API keeps answering from the DB even while the Indexer is stopped; asOf shows how fresh it is.
import pg from "pg";
import { requireEnv } from "../db/env.js";
import { createApp } from "./app.js";

const port = Number(process.env.API_PORT || 3000);
const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_URL") });
// An idle connection dropping (e.g. PostgreSQL restarted) must not crash the process.
pool.on("error", (err) => console.error(`api: idle DB connection error: ${err.message}`));

const server = createApp(pool).listen(port, (err?: Error) => {
  // Express 5 does not throw when listen fails (e.g. another program already uses the port): it calls
  // this callback with the error. Without this check the API printed "listening" and then ended with
  // exit code 0, and the browser showed whatever program really owned the port.
  if (err) {
    const inUse = (err as NodeJS.ErrnoException).code === "EADDRINUSE";
    console.error(
      inUse
        ? `api: ${port}번 포트를 다른 프로그램이 쓰고 있어 시작하지 못했습니다.\n` +
            `할 일: 그 프로그램을 끄거나 .env의 API_PORT를 다른 번호로 바꾼 뒤 "npm run api"`
        : `api: 시작하지 못했습니다: ${err.message}`,
    );
    process.exitCode = 1;
    void pool.end();
    return;
  }
  console.log(`api: listening on http://localhost:${port}`);
});

const shutdown = () => {
  server.close(async () => {
    await pool.end();
    console.log("api: stopped");
  });
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
