import { readStream } from "./answers.js";

export async function request(route, body, signal, onDelta) {
  const options = body
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    : {};
  let response;
  try {
    response = await fetch("/api/" + route, { ...options, signal });
  } catch {
    throw new Error(
      "Can't reach Graph-RAG. Run Start.cmd in the project folder, keep the terminal open, then reload this page and map your repository again.",
    );
  }
  if (response.headers.get("content-type")?.includes("application/x-ndjson")) {
    return readStream(response, onDelta);
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(
      "Open the address printed by Start.cmd to connect to Graph-RAG.",
    );
  }
  if (route === "export" && response.ok) return response.blob();
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}
