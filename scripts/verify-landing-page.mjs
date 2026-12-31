import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const repoRoot = path.resolve(import.meta.dirname, '..');
const indexPath = path.join(repoRoot, 'index.html');
const readmePath = path.join(repoRoot, 'README.md');

const html = fs.readFileSync(indexPath, 'utf8');
const readme = fs.readFileSync(readmePath, 'utf8');

// 1. Extract inline script from index.html
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, 'Expected inline <script> block in index.html');
const inlineScript = scriptMatch[1];

// 2. Static invariants
assert.equal(/\.innerHTML\b/.test(inlineScript), false, 'Inline script must not use innerHTML');
assert.equal(/getGateX\(\s*\d+\s*\)/.test(inlineScript), false, 'No hardcoded numeric gate indexes in getGateX(...)');

const forbiddenPatterns = [
  /Isolation Forest/i,
  /LLM diagnosis(?!\s+is\s+not\s+enabled)/i,
  /LLM threat/i,
  /AI firewall/i,
  /air-gapped/i,
  /HIPAA/i,
  /GDPR/i,
  /sub-5ms/i,
  /sub-50ms/i,
  /UPSTREAM_TARGET_URL/,
  /ALLOW_PRIVATE_UPSTREAMS/,
  /127\.0\.0\.1:9090/,
  /Nothing reaches your API unchecked/i,
  /Nine checks\. Same order\. Every time/i,
  /MIT License/i
];

for (const pattern of forbiddenPatterns) {
  assert.equal(pattern.test(html), false, `index.html contains forbidden stale pattern: ${pattern}`);
  assert.equal(pattern.test(readme), false, `README.md contains forbidden stale pattern: ${pattern}`);
}

assert.ok(html.includes('https://aegis-gate.vercel.app/#/dashboard'), 'Missing dashboard URL');
assert.ok(html.includes('https://github.com/RohitSirvi898/AegisGate'), 'Missing main repo GitHub URL');
assert.ok(html.includes('gateway-core') && html.includes('async-audit-worker') && html.includes('admin-dashboard'), 'Container hardening wording must name all three services');

// Extract canonical PIPELINE_STAGES via safe evaluation of just the array literal
const stagesMatch = inlineScript.match(/const PIPELINE_STAGES = (\[[\s\S]*?\n {6}\]);/);
assert.ok(stagesMatch, 'Expected canonical PIPELINE_STAGES array');
const PIPELINE_STAGES = vm.runInNewContext(`(${stagesMatch[1]})`);
assert.equal(PIPELINE_STAGES.length, 9, 'PIPELINE_STAGES must define exactly 9 stages');

const DENIAL_SCENARIOS = PIPELINE_STAGES.flatMap((stage) =>
  stage.denials.map((d) => ({
    stageId: stage.id,
    stageNumber: stage.number,
    gateIndex: stage.gateIndex,
    code: d.code,
    reason: d.reason,
    detail: d.detail
  }))
);
assert.ok(DENIAL_SCENARIOS.length >= 16, 'Expected full set of configured denial scenarios');
assert.ok(
  DENIAL_SCENARIOS.some((s) => s.stageNumber === '07' && s.code === '503' && s.reason === 'upstream_unavailable'),
  'Stage 07 must include 503 upstream_unavailable DNS rejection scenario'
);

const CANVAS_WIDTH = 1056;
const expectedGateX = (gateIndex) => 170 + gateIndex * (CANVAS_WIDTH - 340) / (PIPELINE_STAGES.length - 1);

function makeEl(tag = 'div', id = '') {
  const classes = new Set();
  let _textContent = '';
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: '',
    hidden: false,
    children: [],
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    },
    appendChild(child) {
      if (child && child._isFragment) {
        this.children.push(...child.children);
      } else {
        this.children.push(child);
      }
      return child;
    },
    getContext: null
  };
  Object.defineProperty(el, 'textContent', {
    get: () => _textContent,
    set: (val) => {
      _textContent = String(val);
      el.children.length = 0;
    },
    enumerable: true
  });
  return el;
}

function createHarness({
  canvasMode = 'ok', // 'ok' | 'null' | 'throw' | 'missing'
  hasIO = true,
  reducedMotion = false,
  randomValues = null
} = {}) {
  const elements = new Map();
  const ledger = makeEl('div', 'checkpointList');
  const auditLog = makeEl('div', 'auditLog');
  const passedCount = makeEl('span', 'passedCount');
  const deniedCount = makeEl('span', 'deniedCount');
  const canvasFallback = makeEl('div', 'canvasFallback');
  canvasFallback.hidden = true;

  const canvasTexts = [];
  const canvasRects = [];
  const canvas = makeEl('canvas', 'simCanvas');

  if (canvasMode === 'ok') {
    canvas.getContext = () => ({
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      globalAlpha: 1,
      fillRect(x, y, w, h) {
        canvasRects.push({ x, y, w, h, color: this.fillStyle, alpha: this.globalAlpha });
      },
      strokeRect() {},
      clearRect() {},
      setTransform() {},
      setLineDash() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fillText(text, x, y) {
        canvasTexts.push({ text: String(text), x, y, color: this.fillStyle });
      }
    });
  } else if (canvasMode === 'null') {
    canvas.getContext = () => null;
  } else if (canvasMode === 'throw') {
    canvas.getContext = () => {
      throw new Error('Canvas unavailable');
    };
  }

  for (const el of [ledger, auditLog, passedCount, deniedCount, canvasFallback]) {
    elements.set(el.id, el);
  }
  if (canvasMode !== 'missing') {
    elements.set(canvas.id, canvas);
  }

  const docListeners = new Map();
  const mqListeners = [];
  let rafCounter = 1;
  const rafQueue = new Map();

  const document = {
    hidden: false,
    getElementById: (id) => elements.get(id) || null,
    createElement: (tag) => makeEl(tag),
    createDocumentFragment: () => ({
      _isFragment: true,
      children: [],
      appendChild(c) {
        this.children.push(c);
        return c;
      }
    }),
    querySelectorAll: (sel) => (sel === '.checkpoint-row' ? ledger.children : []),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };

  let randIdx = 0;
  const mathObj = Object.create(Math);
  if (Array.isArray(randomValues) && randomValues.length > 0) {
    mathObj.random = () => {
      const val = randomValues[Math.min(randIdx, randomValues.length - 1)];
      randIdx += 1;
      return val;
    };
  }

  const mqObj = {
    matches: reducedMotion,
    addEventListener: (_type, fn) => mqListeners.push(fn)
  };
  const windowObj = {
    matchMedia: () => mqObj
  };

  const ioClass = hasIO
    ? class MockIntersectionObserver {
        constructor(cb) {
          this.cb = cb;
          this.observed = 0;
          this.unobserved = 0;
        }
        observe(target) {
          this.observed += 1;
          this.cb([{ isIntersecting: true, target }], this);
        }
        unobserve() {
          this.unobserved += 1;
        }
      }
    : undefined;

  let networkCalls = 0;
  const failNetwork = () => {
    networkCalls += 1;
    throw new Error('Simulator must not perform network requests');
  };

  const sandbox = {
    window: windowObj,
    document,
    Math: mathObj,
    Date,
    Array,
    String,
    Number,
    Boolean,
    Object,
    IntersectionObserver: ioClass,
    fetch: failNetwork,
    XMLHttpRequest: failNetwork,
    WebSocket: failNetwork,
    requestAnimationFrame(cb) {
      const id = rafCounter++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    }
  };

  vm.runInNewContext(inlineScript, sandbox, { filename: 'index.html#inline-script' });

  return {
    ledger,
    auditLog,
    passedCount,
    deniedCount,
    canvas,
    canvasFallback,
    canvasTexts,
    canvasRects,
    document,
    rafQueue,
    getNetworkCalls: () => networkCalls,
    stepFrame(timestamp) {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(timestamp);
    },
    triggerVisibility(hidden) {
      document.hidden = hidden;
      for (const fn of docListeners.get('visibilitychange') || []) fn();
    },
    triggerReducedMotion(matches) {
      mqObj.matches = matches;
      for (const fn of mqListeners) fn({ matches });
    },
    getLogLines() {
      return auditLog.children.map((line) => ({
        time: line.children[0]?.textContent || '',
        code: line.children[1]?.textContent || '',
        ip: line.children[2]?.textContent || '',
        message: line.children[3]?.textContent || ''
      }));
    }
  };
}

// Helper: advance single packet from spawn (t=1000) until completion (stopping further spawns by keeping dt small)
function runSinglePacket(randomValues, maxMs = 9000) {
  const h = createHarness({ randomValues });
  h.canvasTexts.length = 0;
  h.canvasRects.length = 0;

  let t = 1000;
  // First frame sets lastFrameTime=1000 and spawns 1 packet because 1000 - 0 > 680
  h.stepFrame(t);
  // Pause additional spawns? We simply stop loop as soon as passed+denied === 1 or check maxMs
  // Actually SPAWN_INTERVAL_MS=680 so keep step=40ms and capture first completion
  let maxPacketX = 0;
  let deniedTextX = null;

  while (t < 1000 + maxMs) {
    // Only allow the first packet by shifting spawn checks? No: track first completion immediately
    h.canvasTexts.length = 0;
    h.canvasRects.length = 0;
    t += 40;
    h.stepFrame(t);

    for (const r of h.canvasRects) {
      if (r.w === 8 && r.h === 8 && r.x > maxPacketX) {
        maxPacketX = r.x;
      }
    }
    const deniedLabel = h.canvasTexts.find((item) => /^(400|401|403|413|415|429|503|504)$/.test(item.text));
    if (deniedLabel && deniedTextX === null) {
      deniedTextX = deniedLabel.x;
    }

    const p = Number(h.passedCount.textContent || '0');
    const d = Number(h.deniedCount.textContent || '0');
    if (p + d > 0) {
      return {
        passed: p,
        denied: d,
        logs: h.getLogLines(),
        maxPacketX,
        deniedTextX,
        networkCalls: h.getNetworkCalls()
      };
    }
  }

  return {
    passed: Number(h.passedCount.textContent || '0'),
    denied: Number(h.deniedCount.textContent || '0'),
    logs: h.getLogLines(),
    maxPacketX,
    deniedTextX,
    networkCalls: h.getNetworkCalls()
  };
}

// Test 1: Every configured denial scenario stops at the exact gate with exact code, reason, stage, and count=1
for (let i = 0; i < DENIAL_SCENARIOS.length; i += 1) {
  const scenario = DENIAL_SCENARIOS[i];
  const scenarioRoll = (i + 0.01) / DENIAL_SCENARIOS.length;
  // random order in spawnPacket: laneY, ipSubnet, ipHost, randomRoll (0.9 -> denied), denialIdx
  const result = runSinglePacket([0.1, 0.2, 0.3, 0.9, scenarioRoll]);

  assert.equal(result.networkCalls, 0, 'Simulator must make zero network calls');
  assert.equal(result.passed, 0, `Denied scenario S${scenario.stageNumber} (${scenario.reason}) must never pass`);
  assert.equal(result.denied, 1, `Denied scenario S${scenario.stageNumber} (${scenario.reason}) must increment denied exactly once`);
  assert.equal(result.logs.length, 1, `Denied scenario S${scenario.stageNumber} must record 1 log entry`);
  assert.equal(result.logs[0].code, scenario.code, `Wrong code for S${scenario.stageNumber}`);
  assert.ok(result.logs[0].message.includes(scenario.reason), `Log missing reason "${scenario.reason}": ${result.logs[0].message}`);
  assert.ok(result.logs[0].message.includes(`[S${scenario.stageNumber}`), `Log missing stage "[S${scenario.stageNumber}]": ${result.logs[0].message}`);

  const expectedStopX = expectedGateX(scenario.gateIndex) - 14;
  assert.ok(
    result.deniedTextX !== null && Math.abs(result.deniedTextX - expectedStopX) <= 2,
    `Denied packet for S${scenario.stageNumber} stopped at x=${result.deniedTextX}, expected ~${expectedStopX}`
  );
  assert.ok(
    result.maxPacketX < CANVAS_WIDTH - 50,
    `Denied packet for S${scenario.stageNumber} must never reach upstream`
  );
}

// Test 2: Cache HIT terminates at Stage 07 and increments passed exactly once
{
  const result = runSinglePacket([0.1, 0.4, 0.5, 0.5]);
  assert.equal(result.networkCalls, 0);
  assert.equal(result.passed, 1, 'Cache HIT must increment passed exactly once');
  assert.equal(result.denied, 0, 'Cache HIT must not increment denied');
  assert.equal(result.logs[0].code, '200');
  assert.ok(result.logs[0].message.includes('cache_hit [S07]'), `Expected cache_hit [S07], got: ${result.logs[0].message}`);
  const cacheStopX = expectedGateX(6) - 14;
  assert.ok(result.maxPacketX <= cacheStopX, `Cache HIT must not travel past Stage 07 (${cacheStopX}), got x=${result.maxPacketX}`);
}

// Test 3: Cache MISS continues past Stage 07 to upstream and increments passed once
{
  const result = runSinglePacket([0.1, 0.4, 0.5, 0.1]);
  assert.equal(result.passed, 1);
  assert.equal(result.denied, 0);
  assert.equal(result.logs[0].code, '200');
  assert.ok(result.logs[0].message.includes('cache_miss->forwarded'), `Expected cache_miss->forwarded, got: ${result.logs[0].message}`);
}

// Test 4: Cache BYPASS continues past Stage 07 to upstream and increments passed once
{
  const result = runSinglePacket([0.1, 0.4, 0.5, 0.3]);
  assert.equal(result.passed, 1);
  assert.equal(result.denied, 0);
  assert.equal(result.logs[0].code, '200');
  assert.ok(result.logs[0].message.includes('cache_bypass->forwarded'), `Expected cache_bypass->forwarded, got: ${result.logs[0].message}`);
}

// Test 5: Max active packets cap (<= 40) and max log history cap (<= 5)
{
  const h = createHarness();
  let t = 1000;
  for (let i = 0; i < 120; i += 1) {
    h.canvasRects.length = 0;
    h.stepFrame(t);
    t += 700; // triggers spawn every frame; delta clamped to 0.05s
  }
  const activeSquares = h.canvasRects.filter((r) => r.w === 8 && r.h === 8 && r.alpha === 1);
  assert.ok(activeSquares.length <= 40, `Expected <= 40 active packets, got ${activeSquares.length}`);
  assert.ok(h.auditLog.children.length <= 5, `Expected <= 5 log lines, got ${h.auditLog.children.length}`);
}

// Test 6: Canvas fallback modes (null, throw, missing) keep ledger intact
for (const mode of ['null', 'throw', 'missing']) {
  const h = createHarness({ canvasMode: mode });
  assert.equal(h.ledger.children.length, 9, `Ledger must render 9 stages when canvasMode=${mode}`);
  assert.equal(h.canvasFallback.hidden, false, `Fallback must be visible when canvasMode=${mode}`);
  if (mode !== 'missing') {
    assert.equal(h.canvas.hidden, true, `Canvas must be hidden when canvasMode=${mode}`);
  }
  assert.equal(h.rafQueue.size, 0, `No rAF loop should start when canvasMode=${mode}`);
}

// Test 7: IntersectionObserver missing reveals all 9 rows immediately
{
  const h = createHarness({ hasIO: false });
  assert.equal(h.ledger.children.length, 9);
  assert.equal(h.ledger.children.every((r) => r.classList.contains('in-view')), true);
}

// Test 8: Reduced motion init and dynamic toggle
{
  const h = createHarness({ reducedMotion: true });
  assert.equal(h.rafQueue.size, 0, 'Reduced motion init must not run continuous rAF');
  assert.equal(h.auditLog.children.length, 3, 'Static preview should populate 3 log entries');
  assert.equal(h.passedCount.textContent, '2');
  assert.equal(h.deniedCount.textContent, '1');

  h.triggerReducedMotion(false);
  assert.equal(h.rafQueue.size, 1, 'Disabling reduced motion should start exactly 1 rAF loop');
  h.triggerReducedMotion(true);
  assert.equal(h.rafQueue.size, 0, 'Re-enabling reduced motion should stop rAF loop');
}

// Test 9: visibilitychange pause and resume without duplicate loops
{
  const h = createHarness();
  assert.equal(h.rafQueue.size, 1);
  h.triggerVisibility(true);
  assert.equal(h.rafQueue.size, 0, 'Hidden tab must cancel rAF');
  h.triggerVisibility(false);
  assert.equal(h.rafQueue.size, 1, 'Visible tab must resume single rAF');
  h.triggerVisibility(false);
  assert.equal(h.rafQueue.size, 1, 'Repeated visible events must not duplicate rAF');
}

console.log(`ALL ${DENIAL_SCENARIOS.length} DENIAL SCENARIOS + CACHE/BOUND/FALLBACK/MOTION/VISIBILITY CHECKS PASSED.`);
