/// A built-in demo bundle so the gallery has something to launch before the server
/// integration (spec → generate → download) is wired. This is the golden habit counter
/// from contract/examples; it exercises the storage outlet end-to-end.
class SeedBundle {
  const SeedBundle(this.id, this.manifestJson, this.entryName, this.entryContent);

  final String id;
  final String manifestJson;
  final String entryName;
  final String entryContent;
}

const SeedBundle habitCounterSeed = SeedBundle(
  'habit-counter',
  '''
{
  "name": "Habit Counter",
  "icon": "✅",
  "type": "A",
  "bridgeApiVersion": 1,
  "requiredOutlets": ["storage"],
  "entry": "artifact.html",
  "version": "1.0.0"
}
''',
  'artifact.html',
  '''
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Habit Counter</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0; min-height: 100vh;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 1.5rem; font-family: system-ui, sans-serif;
    }
    #count { font-size: 4rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .row { display: flex; gap: 1rem; }
    button {
      font-size: 1.25rem; padding: 0.75rem 1.5rem; border-radius: 0.75rem;
      border: 1px solid currentColor; background: transparent; cursor: pointer;
    }
    #increment { font-size: 2rem; padding: 0.5rem 2rem; }
  </style>
</head>
<body>
  <div id="count" aria-live="polite">0</div>
  <div class="row">
    <button id="increment" aria-label="Increment">+</button>
    <button id="reset">Reset</button>
  </div>
  <script>
    const STORAGE_KEY = "count";
    const countEl = document.getElementById("count");

    async function loadCount() {
      const stored = await forge.storage.get(STORAGE_KEY);
      return typeof stored === "number" ? stored : 0;
    }
    async function saveCount(value) {
      const verdict = await forge.storage.set(STORAGE_KEY, value);
      if (!verdict.ok) {
        forge.app.log("error", "failed to save count: " + JSON.stringify(verdict.errors));
      }
    }
    function render(value) { countEl.textContent = String(value); }

    let count = 0;
    async function increment() { count += 1; render(count); await saveCount(count); }
    async function reset() { count = 0; render(count); await saveCount(count); }

    document.getElementById("increment").addEventListener("click", increment);
    document.getElementById("reset").addEventListener("click", reset);

    (async function init() { count = await loadCount(); render(count); })();
  </script>
</body>
</html>
''',
);
