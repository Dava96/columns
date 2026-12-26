const el = id => document.getElementById(id);
const format = n => n.toLocaleString("en-US");
const n = 100000;
const marks = new Uint8Array(n);
const counts = new Uint32Array(101);

// A fixed sample keeps the chart identical across visits and layouts.
let seed = 7919;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
for (let i = 0; i < n; i++) {
  const mark = Math.round(100 * Math.pow((random() + random() + random()) / 3, 0.68));
  marks[i] = mark;
  counts[mark]++;
}

const peak = Math.max(...counts);
const bars = Array.from(counts, count => {
  const bar = document.createElement("i");
  bar.style.height = (count / peak * 96) + "%";
  el("bars").append(bar);
  return bar;
});
const modes = [
  {
    bytes: 24 * n,
    source: "bench.blood",
    field: "",
    query: "rows.view_of().english",
    explain: "Scan every English mark. Each mark occupies eight bytes. No encoding or extra counters are needed."
  },
  {
    bytes: 17 * n,
    source: "main.blood",
    field: "    english: columns.Encoded<u8,Grade>,\n",
    query: "rows.view_of().english.values()",
    explain: "Scan one byte per student. Grade rejects values above 100 and preserves the order of marks, so the comparison works directly on bytes."
  },
  {
    bytes: 17 * n + 101 * 8,
    source: "distribution.blood",
    field: "    english: GradeDistribution,\n",
    explain: "Keep one counter for each mark. An edit moves one student between counters."
  }
];
const buttons = [...document.querySelectorAll("button[data-mode]")];
let mode = 2;
function render() {
  const threshold = el("mark").valueAsNumber;
  const layout = modes[mode];
  let total = 0;
  if (mode === 2) {
    for (let i = threshold; i <= 100; i++) total += counts[i];
  } else {
    for (const mark of marks) if (mark >= threshold) total++;
  }
  bars.forEach((bar, i) => bar.classList.toggle("pass", i >= threshold));
  el("line").style.left = threshold + "%";
  el("score").value = threshold;
  el("passed").textContent = format(total);
  el("percent").textContent = (100 * total / n).toFixed(1) + "%";
  el("failed").textContent = format(n - total);
  const bins = 101 - threshold;
  el("work").textContent = mode === 2
    ? format(bins) + (bins === 1 ? " counter" : " counters")
    : format(n) + " marks";
  el("summary").textContent = buttons[mode].textContent + " · " +
    (mode === 2 ? "Sum " : "Scan ") + el("work").textContent + " · " + format(layout.bytes) + " bytes";
  el("explain").textContent = layout.explain + (mode === 2
    ? " Read " + (threshold === 100 ? "only the counter for 100." : "the counters from " + threshold + " through 100.") : "");
  el("payload").textContent = format(layout.bytes) + " bytes";
  el("fill").style.width = (100 * layout.bytes / modes[0].bytes) + "%";
  el("saving").textContent = mode === 0 ? "Three u64 fields per student."
    : format(modes[0].bytes - layout.bytes) + " bytes saved across all rows." +
      (mode === 2 ? " Includes 808 bytes of counters." : "");
  const query = mode === 2
    ? "rows.view_of().english.passing(" + threshold + ")"
    : "let count = 0u64\nfor mark in " + layout.query + " {\n    if mark >= " + threshold + " { count += 1 }\n}";
  el("code").textContent = "@derive(columns.Layout)\nstruct Results {\n    row: Student,\n" + layout.field + "}\n\n" + query;
  el("source").href = "https://github.com/Dava96/columns/blob/main/examples/grades/src/" + layout.source;
  buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === mode)));
  document.querySelectorAll("tbody tr").forEach((row, i) => row.classList.toggle("selected", i === mode + 1));
}
buttons.forEach(button => button.addEventListener("click", () => {
  mode = Number(button.dataset.mode);
  render();
}));
el("mark").addEventListener("input", render);
render();
