const el = id => document.getElementById(id);
const format = n => n.toLocaleString("en-US");
const start = Date.UTC(2026, 0, 1);
const dayMs = 86400000;
const names = ["United Kingdom", "France", "Portugal", "Germany", "Japan", "Canada", "Australia", "Ireland"];
const sample = [
  ["David", "United Kingdom", 0, 4200],
  ["Sarah", "United Kingdom", 1500, 1850],
  ["James", "Australia", 3000, 9400]
];
const buttons = [...document.querySelectorAll("[data-mode]")];
const bars = Array.from({length: 31}, () => el("bars").appendChild(document.createElement("i")));
function drawBytes(container, bytes) {
  for (let i = 0; i < bytes; i++) container.append(document.createElement("i"));
}
drawBytes(el("stringSlots"), 24);

const elapsed = sample[1][2];
const unix = start + elapsed;
const iso = new Date(unix).toISOString();
const representations = [
  ["ISO text (UTF-8)", iso, new TextEncoder().encode(iso).length],
  ["Unix ms (u64)", unix, 8],
  ["ms into January (u32)", elapsed, 4]
];
for (const [label, value, bytes] of representations) {
  const row = document.createElement("div");
  row.className = "timeRow";
  const heading = document.createElement("div");
  heading.className = "timeHeading";
  const count = document.createElement("span");
  count.textContent = bytes + " bytes";
  heading.append(label, count);
  const code = document.createElement("code");
  code.textContent = value;
  const scale = document.createElement("div");
  scale.className = "timeBytes";
  scale.setAttribute("aria-hidden", "true");
  drawBytes(scale, bytes);
  row.append(heading, code, scale);
  el("timeRows").append(row);
}
let mode = 3;
let countries, timestamps, dictionary;

function showLayout() {
  const ids = mode & 1;
  const offsets = mode & 2;
  buttons.forEach((btn, i) => btn.setAttribute("aria-pressed", String(i === mode)));
  el("countryHead").textContent = ids ? "Country ID" : "Country";
  el("timeHead").textContent = offsets ? "ms into January" : "Unix time (ms)";
  el("preview").replaceChildren();
  el("displayRows").replaceChildren();
  const labels = [...new Set(sample.map(row => row[1]))];
  const target = ids ? labels.indexOf("United Kingdom") : "United Kingdom";
  const cutoff = (offsets ? 0 : start) + 7 * dayMs;
  for (const [name, country, delta, cents] of sample) {
    const row = el("preview").insertRow();
    const values = [name, ids ? labels.indexOf(country) : country, offsets ? delta : start + delta, cents];
    values.forEach((v, i) => {
      const cell = row.insertCell();
      cell.textContent = v;
      if ((i === 1 && ids) || (i === 2 && offsets)) cell.className = "encoded";
    });
    // Only the filter needs to know which representation it scans.
    const [customer, storedCountry, storedTime, amount] = values;
    if (storedCountry !== target || storedTime >= cutoff) continue;
    const originalCountry = ids ? labels[storedCountry] : storedCountry;
    const originalTime = offsets ? start + storedTime : storedTime;
    const date = new Date(originalTime).toISOString().slice(0, 23).replace("T", " ");
    const display = el("displayRows").insertRow();
    for (const value of [customer, originalCountry, date, amount]) {
      display.insertCell().textContent = value;
    }
  }
  el("key").textContent = ids
    ? "The dictionary stores each country name once. David and Sarah both ship to the UK, so both orders store ID 0."
    : "Each country occupies a 24-byte string slot, even when the name repeats.";
  el("idGuide").hidden = !ids;
  el("binaryRows").replaceChildren();
  labels.forEach((name, id) => {
    const row = el("binaryRows").insertRow();
    row.insertCell().textContent = name;
    row.insertCell().textContent = id;
    const binary = row.insertCell();
    binary.className = "encoded";
    binary.textContent = id.toString(2).padStart(8, "0");
  });
  const n = Number(el("orders").value);
  el("countrySaving").textContent = "For " + format(n) + " orders, the country vector shrinks from " +
    format(24 * n) + " bytes to " + format(n) + " bytes, saving " + format(23 * n) + " bytes.";
  el("origin").textContent = offsets
    ? "Midnight on 1 January UTC is zero. Sarah’s 1500 means 1.5 seconds into January, at 00:00:01.500. Each order needs just 4 bytes for the time."
    : "Sarah’s 1767225601500 counts milliseconds since 1 January 1970 UTC. Each timestamp takes 8 bytes. Switch on time offsets to count from the start of this month.";
  document.querySelectorAll(".timeRow").forEach((row, i) => {
    row.classList.toggle("active", i === (offsets ? 2 : 1));
  });
  el("timeSaving").textContent = "For " + format(n) + " orders, offsets save " +
    format((representations[0][2] - 4) * n) + " bytes compared with ISO text or " +
    format(4 * n) + " bytes compared with u64 timestamps.";
  el("monthRange").hidden = !offsets;
  el("monthFill").style.width = (31 * dayMs / 2 ** 32 * 100) + "%";
  const width = 64 - (ids ? 23 : 0) - (offsets ? 4 : 0);
  el("fill").style.width = (width / 64 * 100) + "%";
  el("rowBytes").textContent = width + " B";
  el("saving").textContent = format((64 - width) * Number(el("orders").value)) +
    " fewer bytes across " + format(Number(el("orders").value)) + " orders.";
  const fields = ["    row: Order,"];
  if (ids) fields.push("    country: CountryDictionary,");
  if (offsets) fields.push("    placed_ms: MonthOffset,");
  el("code").textContent = "struct Order {\n    customer: str,\n    country: str,\n    placed_ms: u64,\n    cents: u64,\n}\n\n" +
    "@derive(columns.Layout)\nstruct MonthlyOrders {\n" + fields.join("\n") + "\n}";
  el("explain").textContent = [
    "The default layout uses a vector for every field.",
    "The dictionary assigns IDs in insertion order. It can accept up to 256 distinct country labels before it needs clearing.",
    "January spans 2,678,400,000 milliseconds, which fits in a u32. The provider rejects dates outside the month.",
    "The report checks each country ID and time offset directly. Reading a full order still returns a country name and a Unix timestamp."
  ][mode];
  document.querySelectorAll(".bench tbody tr").forEach((row, i) => row.classList.toggle("selected", i === mode + 1));
}

// The default controls reproduce the Blood benchmark generator. The smaller
// settings change the population, keeping the same month and filter semantics.
function build() {
  const n = Number(el("orders").value);
  const markets = Number(el("markets").value);
  const selected = el("country").value;
  el("country").replaceChildren(...names.slice(0, markets).map(name => new Option(name, name)));
  if (names.slice(0, markets).includes(selected)) el("country").value = selected;
  dictionary = new Map();
  countries = mode & 1 ? new Uint8Array(n) : new Array(n);
  timestamps = mode & 2 ? new Uint32Array(n) : new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const name = names[Math.floor(((i * 7919 + 31) % n) * markets / n)];
    const delta = Math.floor(((i * 104729 + 7) % n) * (31 * dayMs) / n);
    if (mode & 1) {
      if (!dictionary.has(name)) dictionary.set(name, dictionary.size);
      countries[i] = dictionary.get(name);
    } else countries[i] = name;
    timestamps[i] = mode & 2 ? delta : start + delta;
  }
  showLayout();
  query();
}

function query() {
  const name = el("country").value;
  const target = mode & 1 ? dictionary.get(name) : name;
  const day = el("day").valueAsNumber;
  const base = mode & 2 ? 0 : start;
  const cutoff = base + day * dayMs;
  const daily = new Uint32Array(31);
  let total = 0;
  for (let i = 0; i < countries.length; i++) {
    if (countries[i] !== target) continue;
    const time = timestamps[i];
    daily[Math.floor((time - base) / dayMs)]++;
    if (time < cutoff) total++;
  }
  const peak = Math.max(...daily);
  bars.forEach((bar, i) => {
    bar.style.height = (daily[i] / peak * 96) + "%";
    bar.classList.toggle("pass", i < day);
  });
  el("line").style.left = day / 31 * 100 + "%";
  el("period").value = day === 1 ? "1 Jan" : "1–" + day + " Jan";
  el("day").setAttribute("aria-valuetext", "Through " + day + " January");
  el("matches").textContent = format(total);
  el("percent").textContent = (100 * total / countries.length).toFixed(2) + "%";
  el("summary").textContent = "Match " + (mode & 1 ? "country ID " + target + " (" + name + ")" : name) +
    " and " + (mode & 2 ? "offset" : "Unix time") + " below " + format(cutoff) + " ms.";
}
buttons.forEach(btn => btn.addEventListener("click", () => {
  mode = Number(btn.dataset.mode);
  build();
}));
el("day").addEventListener("input", query);
el("country").addEventListener("change", query);
el("orders").addEventListener("change", build);
el("markets").addEventListener("change", build);
el("reset").addEventListener("click", () => {
  el("orders").value = "1000000";
  el("markets").value = "8";
  el("country").value = names[0];
  el("day").value = "7";
  build();
});
build();
