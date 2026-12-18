export const DEFAULT_MESSAGE_FORMATTING = {
  preset: "adaptive",
  strip_code_fences: true,
  enable_section_headers: true,
  section_icon: "bar",
  enable_step_cards: true,
  enable_bullet_cards: true,
  rich_links: true,
  defer_tool_cards: true,
  smooth_reveal: true,
  soft_fade_animation: true,
  dashed_section_dividers: false,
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

  const rawSections = fmt.enable_section_headers
    ? cleaned.split(/(?=^(?:#{1,3}\s+|\*\*[^*\n]{2,60}\*\*:?\s*$))/m)
    : [cleaned];
  const sections = [];

  for (const sec of rawSections) {
    const trimmed = sec.trim();
    if (!trimmed) continue;

    let title = "";
    let body = trimmed;

    if (fmt.enable_section_headers) {
      const firstNl = trimmed.indexOf("\n");
      const firstLine = (firstNl !== -1 ? trimmed.slice(0, firstNl) : trimmed).trim();
      const rest = firstNl !== -1 ? trimmed.slice(firstNl + 1).trim() : "";
      const hashMatch = firstLine.match(/^#{1,3}\s+(.+?):?\s*$/);
      const boldMatch = firstLine.match(/^\*\*([^*\n]{2,60})\*\*:?\s*$/);
      if (hashMatch) {
        title = hashMatch[1].replace(/:\s*$/, "").trim();
        body = rest;
      } else if (boldMatch) {
        title = boldMatch[1].replace(/:\s*$/, "").trim();
        body = rest;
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
      const boldStepMatch = line.match(/^(\d+)\.\s*\*\*([^*]+)\*\*:?\s*(.*)$/);
      const plainStepMatch = !boldStepMatch ? line.match(/^(\d+)\.\s+(.+)$/) : null;
      if (boldStepMatch || plainStepMatch) {
        const stepItems = [];
        while (i < lines.length) {
          const cur = lines[i].trim();
          const bm = cur.match(/^(\d+)\.\s*\*\*([^*]+)\*\*:?\s*(.*)$/);
          const pm = !bm ? cur.match(/^(\d+)\.\s+(.+)$/) : null;
          if (!bm && !pm) break;
          const num = bm ? bm[1] : pm[1];
          const itemTitle = bm ? bm[2].trim() : "";
          const descParts = bm ? (bm[3] ? [bm[3].trim()] : []) : [pm[2].trim()];
          const subBullets = [];
          i += 1;
          while (i < lines.length) {
            const sub = lines[i].trim();
            if (!sub) break;
            if (/^(\d+)\.\s+/.test(sub)) break;
            const sbm = sub.match(/^[-*•]\s+(.+)$/);
            if (sbm) {
              subBullets.push(sbm[1].trim());
              i += 1;
            } else {
              break;
            }
          }
          stepItems.push({
            number: num,
            title: itemTitle,
            description: descParts.join(" "),
            subBullets,
          });
        }
        const isAdaptive = fmt.preset === "adaptive";
        const hasWorkflowSteps =
          stepItems.length >= 2 &&
          stepItems.some((it) => Boolean(it.title) || (it.subBullets && it.subBullets.length > 0));
        const useCards =
          fmt.enable_step_cards &&
          fmt.preset !== "clean_minimal" &&
          (!isAdaptive || hasWorkflowSteps);
        blocks.push({ type: useCards ? "steps" : "ordered_list", items: stepItems });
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
        const isAdaptive = fmt.preset === "adaptive";
        const isKeyValueList =
          bullets.length >= 2 && bullets.every((b) => /^\*\*[^*]+\*\*\s*[:—-]/.test(b));
        const useCards =
          fmt.enable_bullet_cards &&
          fmt.preset !== "clean_minimal" &&
          (!isAdaptive || isKeyValueList);
        blocks.push({ type: "bullets", items: bullets, useCards });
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

