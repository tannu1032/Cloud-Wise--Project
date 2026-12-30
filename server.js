const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const START_TIME = Date.now();
const DEFAULT_ROLL_SUFFIX = Number(process.env.DEFAULT_ROLL_SUFFIX || 42);

// Base fictional "ABES Cloud" rate card (INR per month / unit-hour)
const BASE_RATE_CARD = {
  provider: "ABES Cloud (Fictional Academic Rate Card)",
  currency: "INR",
  symbol: "₹",
  billingCycle: "Monthly (730 hrs)",
  iaas: {
    vcpuPerHour: 2.2,
    ramGbPerHour: 0.75,
    storageGbPerMonth: 6.5,
    bandwidthGb: 4.5,
    loadBalancerPerMonth: 950,
    staticIpPerMonth: 250,
    opsHourlyRate: 450
  },
  paas: {
    vcpuPerHour: 3.1,
    ramGbPerHour: 1.05,
    storageGbPerMonth: 9.0,
    bandwidthGb: 4.0,
    managedDbBasePerMonth: 1400,
    autoScalingAddonPerMonth: 500,
    opsHourlyRate: 450
  },
  saas: {
    perUserPerMonth: 185,
    includedStorageGbPerUser: 5,
    extraStorageGbPerMonth: 11.0,
    enterpriseComplianceAddon: 2500,
    supportTierAddon: 1200,
    opsHourlyRate: 450
  }
};

const SCENARIOS = [
  {
    id: "exam-portal",
    name: "ABES Exam Result Portal",
    description: "Massive traffic spikes on result declaration day, low steady traffic otherwise.",
    advisor: {
      controlNeeded: "medium",
      devopsSkill: "medium",
      trafficPattern: "spiky",
      dataSensitivity: "high",
      timeToMarket: "fast",
      multiOrgSharing: false,
      customOsRequired: false
    },
    cost: { vcpus: 4, ramGb: 16, storageGb: 200, bandwidthGb: 1200, users: 80, opsHours: 24, rollSuffix: 42 },
    scaling: { profile: "exam-spike", minInstances: 2, maxInstances: 16, scaleUpCpu: 70, scaleDownCpu: 30, instanceCapacity: 180 }
  },
  {
    id: "club-website",
    name: "Tech Club Event Website",
    description: "Small student team wants zero server maintenance and fast launch before hackathon.",
    advisor: {
      controlNeeded: "low",
      devopsSkill: "low",
      trafficPattern: "bursty",
      dataSensitivity: "low",
      timeToMarket: "very-fast",
      multiOrgSharing: false,
      customOsRequired: false
    },
    cost: { vcpus: 2, ramGb: 4, storageGb: 40, bandwidthGb: 150, users: 15, opsHours: 6, rollSuffix: 42 },
    scaling: { profile: "daytime", minInstances: 1, maxInstances: 6, scaleUpCpu: 75, scaleDownCpu: 35, instanceCapacity: 150 }
  },
  {
    id: "hospital-records",
    name: "Hospital EHR & Compliance System",
    description: "Strict regulatory control over patient data, custom security agents, predictable load.",
    advisor: {
      controlNeeded: "high",
      devopsSkill: "high",
      trafficPattern: "steady",
      dataSensitivity: "critical",
      timeToMarket: "normal",
      multiOrgSharing: true,
      customOsRequired: true
    },
    cost: { vcpus: 8, ramGb: 32, storageGb: 1000, bandwidthGb: 500, users: 120, opsHours: 50, rollSuffix: 42 },
    scaling: { profile: "steady", minInstances: 4, maxInstances: 10, scaleUpCpu: 65, scaleDownCpu: 25, instanceCapacity: 220 }
  },
  {
    id: "ai-analytics",
    name: "Campus Placement Analytics API",
    description: "REST API with managed database and nightly batch scoring jobs.",
    advisor: {
      controlNeeded: "medium",
      devopsSkill: "medium",
      trafficPattern: "batch",
      dataSensitivity: "medium",
      timeToMarket: "fast",
      multiOrgSharing: true,
      customOsRequired: false
    },
    cost: { vcpus: 4, ramGb: 8, storageGb: 300, bandwidthGb: 400, users: 35, opsHours: 16, rollSuffix: 42 },
    scaling: { profile: "batch", minInstances: 1, maxInstances: 12, scaleUpCpu: 70, scaleDownCpu: 30, instanceCapacity: 160 }
  }
];

function getMultiplierFromRoll(rollSuffix) {
  const n = Number.isFinite(Number(rollSuffix)) ? Math.max(0, Math.min(99, Number(rollSuffix))) : DEFAULT_ROLL_SUFFIX;
  // Personal variant factor: 0.90 to 1.15 based on last two digits of roll number
  const multiplier = Number((0.9 + (n % 26) * 0.01).toFixed(2));
  return { rollSuffix: n, multiplier };
}

function getRateCard(rollSuffix) {
  const { rollSuffix: n, multiplier } = getMultiplierFromRoll(rollSuffix);
  const scaleObj = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = typeof v === "number" ? Number((v * multiplier).toFixed(2)) : v;
    }
    return out;
  };
  return {
    ...BASE_RATE_CARD,
    variant: {
      rollSuffix: n,
      priceMultiplier: multiplier,
      note: `Adjusted by roll suffix ${String(n).padStart(2, "0")} (${multiplier}x)`
    },
    iaas: scaleObj(BASE_RATE_CARD.iaas),
    paas: scaleObj(BASE_RATE_CARD.paas),
    saas: scaleObj(BASE_RATE_CARD.saas)
  };
}

function recommendModels(input = {}) {
  const scores = { IaaS: 20, PaaS: 25, SaaS: 20 };
  const reasons = { IaaS: [], PaaS: [], SaaS: [] };

  // Control needed
  if (input.controlNeeded === "high") {
    scores.IaaS += 35;
    reasons.IaaS.push("Full OS, kernel, and networking control required.");
  } else if (input.controlNeeded === "medium") {
    scores.PaaS += 30;
    reasons.PaaS.push("Balanced control over app code without managing servers.");
  } else {
    scores.SaaS += 32;
    reasons.SaaS.push("Low infrastructure control needed; turnkey software fits best.");
  }

  // DevOps skill
  if (input.devopsSkill === "high") {
    scores.IaaS += 20;
    reasons.IaaS.push("Experienced team can manage patching, scaling, and hardening.");
  } else if (input.devopsSkill === "medium") {
    scores.PaaS += 22;
    reasons.PaaS.push("PaaS lets a moderate DevOps team ship faster with fewer ops bugs.");
  } else {
    scores.SaaS += 28;
    reasons.SaaS.push("Minimal DevOps expertise favors zero-maintenance SaaS.");
  }

  // Custom OS
  if (input.customOsRequired) {
    scores.IaaS += 25;
    scores.SaaS -= 15;
    reasons.IaaS.push("Custom OS or legacy runtime strictly requires IaaS.");
  } else {
    scores.PaaS += 10;
    scores.SaaS += 8;
  }

  // Time to market
  if (input.timeToMarket === "very-fast") {
    scores.SaaS += 22;
    scores.PaaS += 14;
    reasons.SaaS.push("Fastest launch time via pre-built cloud application.");
  } else if (input.timeToMarket === "fast") {
    scores.PaaS += 18;
    reasons.PaaS.push("Automated CI/CD and managed runtimes accelerate delivery.");
  } else {
    scores.IaaS += 10;
  }

  // Traffic pattern
  if (input.trafficPattern === "spiky" || input.trafficPattern === "bursty") {
    scores.PaaS += 14;
    reasons.PaaS.push("Built-in auto-scaling handles spiky traffic smoothly.");
  } else if (input.trafficPattern === "batch") {
    scores.PaaS += 10;
    scores.IaaS += 8;
  } else {
    scores.SaaS += 10;
    scores.IaaS += 6;
  }

  // Normalize scores to percentages
  const entries = Object.entries(scores).map(([k, v]) => [k, Math.max(5, v)]);
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  const serviceBreakdown = entries
    .map(([model, val]) => ({
      model,
      score: Math.round((val / total) * 100),
      raw: val,
      reasons: reasons[model]
    }))
    .sort((a, b) => b.score - a.score);

  const recommendedService = serviceBreakdown[0].model;

  // Deployment model logic
  let deploymentModel = "Public Cloud";
  const deploymentReasons = [];
  if (input.dataSensitivity === "critical" && input.multiOrgSharing) {
    deploymentModel = "Hybrid Cloud";
    deploymentReasons.push("Sensitive/regulated data stays on-premises while burst/public workloads run in Public Cloud.");
  } else if (input.dataSensitivity === "critical") {
    deploymentModel = "Private Cloud";
    deploymentReasons.push("Critical compliance and data residency require dedicated isolated infrastructure.");
  } else if (input.multiOrgSharing && input.dataSensitivity === "high") {
    deploymentModel = "Community Cloud";
    deploymentReasons.push("Multiple affiliated organizations (e.g., colleges/hospitals) share compliance standards and cost.");
  } else if (input.dataSensitivity === "high" || input.trafficPattern === "spiky") {
    deploymentModel = "Hybrid Cloud";
    deploymentReasons.push("Core records remain protected while elastic public cloud absorbs peak traffic.");
  } else {
    deploymentModel = "Public Cloud";
    deploymentReasons.push("Lowest upfront CapEx, pay-as-you-go OpEx, and global reach on shared infrastructure.");
  }

  const characteristics = [
    { name: "On-demand self-service", fit: "High", note: "Provision resources via console/API in minutes without IT tickets." },
    { name: "Broad network access", fit: "High", note: "Accessible over HTTPS from browsers, mobile devices, and APIs." },
    { name: "Resource pooling", fit: deploymentModel === "Private Cloud" ? "Medium" : "High", note: "Multi-tenant compute/storage dynamically assigned to workloads." },
    { name: "Rapid elasticity", fit: input.trafficPattern === "spiky" || input.trafficPattern === "bursty" ? "Critical" : "Medium", note: "Automatically scales out during peaks and in during idle hours." },
    { name: "Measured service", fit: "High", note: "Pay only for vCPU-hours, GB-months, egress, or active user seats." }
  ];

  return {
    recommendedService,
    serviceBreakdown,
    deploymentModel,
    deploymentReasons,
    characteristics
  };
}

function compareCosts(input = {}) {
  const vcpus = Math.max(1, Number(input.vcpus || 4));
  const ramGb = Math.max(1, Number(input.ramGb || 16));
  const storageGb = Math.max(10, Number(input.storageGb || 200));
  const bandwidthGb = Math.max(10, Number(input.bandwidthGb || 500));
  const users = Math.max(1, Number(input.users || 50));
  const opsHours = Math.max(0, Number(input.opsHours || 20));
  const card = getRateCard(input.rollSuffix);
  const hours = 730;

  const iaasItems = [
    { label: `Compute (${vcpus} vCPU × 730h)`, cost: vcpus * card.iaas.vcpuPerHour * hours },
    { label: `Memory (${ramGb} GB RAM × 730h)`, cost: ramGb * card.iaas.ramGbPerHour * hours },
    { label: `Block Storage (${storageGb} GB)`, cost: storageGb * card.iaas.storageGbPerMonth },
    { label: `Egress Bandwidth (${bandwidthGb} GB)`, cost: bandwidthGb * card.iaas.bandwidthGb },
    { label: "Load Balancer + Static IP", cost: card.iaas.loadBalancerPerMonth + card.iaas.staticIpPerMonth },
    { label: `SysAdmin / Ops Labor (${opsHours} hrs)`, cost: opsHours * card.iaas.opsHourlyRate }
  ];

  const paasOpsHours = Math.max(2, Math.round(opsHours * 0.45));
  const paasItems = [
    { label: `Managed Runtime (${vcpus} vCPU × 730h)`, cost: vcpus * card.paas.vcpuPerHour * hours },
    { label: `Managed Memory (${ramGb} GB × 730h)`, cost: ramGb * card.paas.ramGbPerHour * hours },
    { label: `App Storage (${storageGb} GB)`, cost: storageGb * card.paas.storageGbPerMonth },
    { label: `Egress Bandwidth (${bandwidthGb} GB)`, cost: bandwidthGb * card.paas.bandwidthGb },
    { label: "Managed DB + Auto-Scaling Add-on", cost: card.paas.managedDbBasePerMonth + card.paas.autoScalingAddonPerMonth },
    { label: `Reduced Ops Labor (${paasOpsHours} hrs)`, cost: paasOpsHours * card.paas.opsHourlyRate }
  ];

  const extraStorage = Math.max(0, storageGb - users * card.saas.includedStorageGbPerUser);
  const saasOpsHours = Math.max(1, Math.round(opsHours * 0.15));
  const saasItems = [
    { label: `User Licenses (${users} seats)`, cost: users * card.saas.perUserPerMonth },
    { label: `Extra Storage (${extraStorage} GB beyond included)`, cost: extraStorage * card.saas.extraStorageGbPerMonth },
    { label: "Priority Support Tier", cost: card.saas.supportTierAddon },
    { label: "Compliance & SSO Add-on", cost: users >= 50 ? card.saas.enterpriseComplianceAddon : 0 },
    { label: `Admin Effort (${saasOpsHours} hrs)`, cost: saasOpsHours * card.saas.opsHourlyRate }
  ];

  const roundItems = (items) =>
    items.map((it) => ({ ...it, cost: Math.round(it.cost) }));

  const iaasTotal = roundItems(iaasItems).reduce((s, i) => s + i.cost, 0);
  const paasTotal = roundItems(paasItems).reduce((s, i) => s + i.cost, 0);
  const saasTotal = roundItems(saasItems).reduce((s, i) => s + i.cost, 0);

  const models = [
    { model: "IaaS", total: iaasTotal, items: roundItems(iaasItems), opsHours },
    { model: "PaaS", total: paasTotal, items: roundItems(paasItems), opsHours: paasOpsHours },
    { model: "SaaS", total: saasTotal, items: roundItems(saasItems), opsHours: saasOpsHours }
  ].sort((a, b) => a.total - b.total);

  return {
    rateCardVariant: card.variant,
    currency: card.currency,
    symbol: card.symbol,
    cheapestModel: models[0].model,
    savingsVsHighest: models[2].total - models[0].total,
    models
  };
}

function simulateScaling(input = {}) {
  const profile = input.profile || "exam-spike";
  const minInstances = Math.max(1, Number(input.minInstances || 2));
  const maxInstances = Math.max(minInstances, Number(input.maxInstances || 16));
  const scaleUpCpu = Math.max(40, Math.min(95, Number(input.scaleUpCpu || 70)));
  const scaleDownCpu = Math.max(10, Math.min(scaleUpCpu - 10, Number(input.scaleDownCpu || 30)));
  const instanceCapacity = Math.max(50, Number(input.instanceCapacity || 180));
  const costPerInstanceHour = Number((BASE_RATE_CARD.paas.vcpuPerHour * 2 + BASE_RATE_CARD.paas.ramGbPerHour * 4).toFixed(2));

  const curves = {
    steady: [420, 410, 400, 415, 430, 450, 470, 490, 510, 520, 515, 500, 495, 505, 510, 520, 500, 480, 460, 450, 440, 435, 430, 420],
    daytime: [120, 90, 75, 70, 80, 120, 210, 380, 620, 850, 980, 1020, 940, 990, 1060, 1010, 890, 740, 580, 450, 360, 280, 210, 150],
    "exam-spike": [90, 70, 60, 55, 65, 90, 160, 320, 740, 1650, 2450, 2280, 1850, 1420, 1180, 960, 720, 540, 420, 310, 240, 190, 140, 100],
    batch: [1200, 1550, 1680, 1420, 980, 420, 180, 150, 210, 260, 280, 270, 250, 260, 290, 310, 280, 240, 210, 190, 240, 480, 860, 1100]
  };

  const trafficSeries = curves[profile] || curves["exam-spike"];
  let currentInstances = minInstances;
  const hours = [];
  let totalInstanceHours = 0;
  let slaViolations = 0;
  let peakInstances = minInstances;

  for (let h = 0; h < 24; h++) {
    const rps = trafficSeries[h];
    let cpu = Math.min(100, Math.round((rps / (currentInstances * instanceCapacity)) * 100));
    let action = "hold";

    if (cpu > scaleUpCpu && currentInstances < maxInstances) {
      const needed = Math.ceil(rps / ((scaleUpCpu / 100) * instanceCapacity));
      const next = Math.min(maxInstances, Math.max(currentInstances + 1, needed));
      if (next > currentInstances) {
        currentInstances = next;
        action = "scale-out";
      }
    } else if (cpu < scaleDownCpu && currentInstances > minInstances) {
      const next = Math.max(minInstances, currentInstances - 1);
      if (next < currentInstances) {
        currentInstances = next;
        action = "scale-in";
      }
    }

    cpu = Math.min(100, Math.round((rps / (currentInstances * instanceCapacity)) * 100));
    const slaBreached = cpu >= 92;
    if (slaBreached) slaViolations++;
    totalInstanceHours += currentInstances;
    if (currentInstances > peakInstances) peakInstances = currentInstances;

    hours.push({
      hour: h,
      label: `${String(h).padStart(2, "0")}:00`,
      rps,
      instances: currentInstances,
      cpu,
      action,
      slaBreached,
      hourlyCost: Number((currentInstances * costPerInstanceHour).toFixed(2))
    });
  }

  const fixedPeakInstanceHours = peakInstances * 24;
  const autoScaledDailyCost = Number((totalInstanceHours * costPerInstanceHour).toFixed(2));
  const fixedDailyCost = Number((fixedPeakInstanceHours * costPerInstanceHour).toFixed(2));
  const savingsDaily = Number((fixedDailyCost - autoScaledDailyCost).toFixed(2));
  const savingsPercent = fixedDailyCost > 0 ? Math.round((savingsDaily / fixedDailyCost) * 100) : 0;

  return {
    profile,
    costPerInstanceHour,
    hours,
    summary: {
      minInstances,
      maxInstances,
      peakInstances,
      totalInstanceHours,
      fixedPeakInstanceHours,
      autoScaledDailyCost,
      fixedDailyCost,
      savingsDaily,
      savingsPercent,
      monthlyProjectedSavings: Math.round(savingsDaily * 30),
      slaViolations
    }
  };
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  });
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > 1e6) req.destroy();
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === "/" ? "/index.html" : reqPath;
  const filePath = path.join(PUBLIC_DIR, path.normalize(safePath).replace(/^(\.\.[\/\\])+/, ""));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("Not Found");
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".svg": "image/svg+xml",
      ".json": "application/json"
    }[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (req.method === "OPTIONS") {
    return sendJson(res, 200, { ok: true });
  }

    if (pathname === "/health" && req.method === "GET") {
    return sendJson(res, 200, {
      status: "ok",
      service: "CloudWise API",
      version: "1.0.0",
      roll_no: "2500320101229",
      problem: "Problem 2 - CloudWise",
      commit: process.env.RENDER_GIT_COMMIT || "local-dev",
      uptimeSeconds: Math.round((Date.now() - START_TIME) / 1000),
      timestamp: new Date().toISOString()
    });
  }

  if (pathname === "/api/rate-card" && req.method === "GET") {
    const roll = url.searchParams.get("roll");
    return sendJson(res, 200, getRateCard(roll));
  }

  if (pathname === "/api/scenarios" && req.method === "GET") {
    return sendJson(res, 200, { scenarios: SCENARIOS });
  }

  if (pathname === "/api/recommend" && req.method === "POST") {
    const body = await parseBody(req);
    return sendJson(res, 200, recommendModels(body));
  }

  if (pathname === "/api/cost-compare" && req.method === "POST") {
    const body = await parseBody(req);
    return sendJson(res, 200, compareCosts(body));
  }

  if (pathname === "/api/simulate-scaling" && req.method === "POST") {
    const body = await parseBody(req);
    return sendJson(res, 200, simulateScaling(body));
  }

  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = await parseBody(req);
    if (body.email === "evaluator@abes.ac.in" && body.password === "CloudWise@2026") {
      const token = crypto.randomBytes(16).toString("hex");
      return sendJson(res, 200, {
        ok: true,
        user: { email: body.email, role: "Evaluator", name: "ABES Faculty Evaluator" },
        token
      });
    }
    return sendJson(res, 401, { ok: false, error: "Invalid credentials. Use evaluator@abes.ac.in / CloudWise@2026" });
  }

  return serveStatic(pathname, res);
});

server.listen(PORT, () => {
  console.log(`CloudWise running at http://localhost:${PORT} (health: /health)`);
});
