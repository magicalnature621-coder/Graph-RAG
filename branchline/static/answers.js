/** Render a small Markdown subset without interpreting HTML or external links. */
function add(parent, tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function inline(parent, text) {
  const style = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  for (const part of text.split(style)) {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      add(parent, "code", part.slice(1, -1));
    else if (part.startsWith("**") && part.endsWith("**") && part.length > 4)
      add(parent, "strong", part.slice(2, -2));
    else parent.append(document.createTextNode(part));
  }
}

export function formatAnswer(parent, text) {
  parent.replaceChildren();
  let list, block, paragraph;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      block = block ? null : add(parent, "pre");
      list = paragraph = null;
      continue;
    }
    if (block) {
      block.append(document.createTextNode(raw + "\n"));
      continue;
    }
    if (!line || /^-{3,}$/.test(line)) {
      paragraph = list = null;
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const bullet = line.match(/^([-*+•]|\d+[.)])\s+(.+)$/);
    if (heading) {
      list = paragraph = null;
      inline(add(parent, "h4"), heading[1]);
    } else if (bullet) {
      const type = /^\d/.test(bullet[1]) ? "ol" : "ul";
      if (list?.localName !== type) list = add(parent, type);
      inline(add(list, "li"), bullet[2]);
      paragraph = null;
    } else {
      list = null;
      if (paragraph) paragraph.append(" ");
      else paragraph = add(parent, "p");
      inline(paragraph, line);
    }
  }
}

export function showResult(parent, result) {
  parent.replaceChildren();
  if (result.warning) {
    add(parent, "p", result.warning).className = "notice";
  }
  if (result.mode === "graph") {
    const [first, ...rest] = result.facts.split("\n");
    add(parent, "small", "GRAPH EVIDENCE");
    add(parent, "p", first);
    if (rest.length) {
      const detail = add(parent, "details");
      add(detail, "summary", "View graph details");
      const list = add(detail, "ul");
      for (const line of rest.filter(Boolean)) add(list, "li", line);
    }
  } else {
    formatAnswer(parent, result.answer);
  }
}

export async function readStream(response, onDelta) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "",
    final;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (pending + value).split("\n");
      pending = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.delta !== undefined) onDelta(event.delta);
        else if (event.mode) final = event;
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (!final) throw new Error("Ollama stopped responding. Try again.");
  return final;
}
