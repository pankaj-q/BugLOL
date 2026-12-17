import { createServer } from "node:net";

const port = Number(process.argv[2]);

const server = createServer();
server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Error: listen EADDRINUSE: address already in use :::${port}`
      : error.message,
  );
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`fixture-listening-${port}`);
});
