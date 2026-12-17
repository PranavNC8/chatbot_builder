export const DEFAULT_MESSAGE_FORMATTING = {
  preset: "structured_cards",
  strip_code_fences: true,
  enable_section_headers: true,
  section_icon: "none",
  enable_step_cards: true,
  enable_bullet_cards: true,
  rich_links: true,
  defer_tool_cards: true,
  smooth_reveal: true,
  soft_fade_animation: true,
  dashed_section_dividers: true,
  accent_badge_color: "",
};

export function mergeMessageFormatting(raw) {
  return { ...DEFAULT_MESSAGE_FORMATTING, ...(raw && typeof raw === "object" ? raw : {}) };
}

export function safeHttpUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
  } catch {}
  return null;
}

export function nextWordBoundaryIndex(targetText, currentLen) {
  const total = targetText.length;
  if (currentLen >= total) return total;
  const remaining = total - currentLen;
  const wordsPerTick = remaining > 160 ? 4 : remaining > 70 ? 2 : 1;
  let idx = currentLen;
  for (let w = 0; w < wordsPerTick && idx < total; w += 1) {
    while (idx < total && /\s/.test(targetText[idx])) idx += 1;
    while (idx < total && !/\s/.test(targetText[idx])) idx += 1;
  }
  return Math.min(total, idx);
}

export function stripMarkdownCodeFences(text) {
  if (!text) return "";
  return text.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, "$1").trim();
}

function parseTableBlock(lines, startIdx) {
  const headerLine = lines[startIdx]?.trim() || "";
  const sepLine = lines[startIdx + 1]?.trim() || "";
  if (!headerLine.startsWith("|") || !/^\|[\s:|-]+\|?$/.test(sepLine)) {
    return null;
  }
  const splitRow = (rowStr) =>
    rowStr
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const headers = splitRow(headerLine);
  const rows = [];
  let idx = startIdx + 2;
  while (idx < lines.length && lines[idx].trim().startsWith("|")) {
    rows.push(splitRow(lines[idx].trim()));
    idx += 1;
  }
  return { block: { type: "table", headers, rows }, nextIdx: idx };
}

export function parseFormattedSections(rawText, formatting) {
  const fmt = mergeMessageFormatting(formatting);
  const cleaned = fmt.strip_code_fences ? stripMarkdownCodeFences(rawText) : String(rawText || "");
  if (!cleaned.trim()) return [];

  const rawSections = fmt.enable_section_headers ? cleaned.split(/(?=^###\s+)/m) : [cleaned];
  const sections = [];

  for (const sec of rawSections) {
    const trimmed = sec.trim();
    if (!trimmed) continue;

    let title = "";
    let body = trimmed;

    if (fmt.enable_section_headers && trimmed.startsWith("###")) {
      const nl = trimmed.indexOf("\n");
      if (nl !== -1) {
        title = trimmed.slice(0, nl).replace(/^###\s*/, "").replace(/:\s*$/, "").trim();
        body = trimmed.slice(nl + 1).trim();
      } else {
        title = trimmed.replace(/^###\s*/, "").replace(/:\s*$/, "").trim();
        body = "";
      }
    }

    const lines = body.split("\n");
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line) {
        i += 1;
        continue;
      }

      // Preserve raw markdown tables intact
      if (line.startsWith("|") && i + 1 < lines.length) {
        const tbl = parseTableBlock(lines, i);
        if (tbl) {
          blocks.push(tbl.block);
          i = tbl.nextIdx;
          continue;
        }
      }

      // Step cards: 1. **Title**: description (with optional nested - sub-bullets)
      const stepMatch = line.match(/^(\d+)\.\s*\*\*([^*]+)\*\*:?\s*(.*)$/);
      if (stepMatch && fmt.enable_step_cards && fmt.preset !== "clean_minimal") {
        const stepItems = [];
        while (i < lines.length) {
          const cur = lines[i].trim();
          const m = cur.match(/^(\d+)\.\s*\*\*([^*]+)\*\*:?\s*(.*)$/);
          if (!m) break;
          const descParts = m[3] ? [m[3].trim()] : [];
          const subBullets = [];
          i += 1;
          while (i < lines.length) {
            const sub = lines[i].trim();
            if (!sub) break;
            if (/^(\d+)\.\s*\*\*/.test(sub)) break;
            const bm = sub.match(/^[-*•]\s+(.+)$/);
            if (bm) {
              subBullets.push(bm[1].trim());
              i += 1;
            } else {
              break;
            }
          }
          stepItems.push({
            number: m[1],
            title: m[2].trim(),
            description: descParts.join(" "),
            subBullets,
          });
        }
        blocks.push({ type: "steps", items: stepItems });
        continue;
      }

      // Bullet items
      const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        const bullets = [];
        while (i < lines.length) {
          const cur = lines[i].trim();
          const bm = cur.match(/^[-*•]\s+(.+)$/);
          if (!bm) break;
          bullets.push(bm[1].trim());
          i += 1;
        }
        blocks.push({ type: "bullets", items: bullets });
        continue;
      }

      // Heading fallback (# or ##)
      const hMatch = line.match(/^#{1,3}\s+(.+)$/);
      if (hMatch) {
        blocks.push({ type: "heading", text: hMatch[1].trim() });
        i += 1;
        continue;
      }

      blocks.push({ type: "p", text: line });
      i += 1;
    }

    sections.push({ title, blocks });
  }

  return sections;
}
